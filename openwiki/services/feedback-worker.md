---
type: servicio de integración
title: Worker de feedback e incidencias verificables
description: Worker opcional de Cloudflare que recibe feedback confirmado, aplica validación, privacidad, límites de abuso e idempotencia, y crea incidencias de GitHub verificables. La aplicación local-first sigue funcionando si el canal no está configurado o falla.
tags: [feedback, cloudflare, github, privacy, security]
sources:
  - id: openwiki-source-ecc8cf626716f1ed125add59
    resource: repo://apps/feedback-worker/package.json
  - id: openwiki-source-45602fc0f28e2e3187ce8790
    resource: repo://apps/feedback-worker/README.md
  - id: openwiki-source-2f2b35de05051a97e2e7987a
    resource: repo://apps/feedback-worker/src/contract.ts
  - id: openwiki-source-5b2c2cada235b50d65fd1b41
    resource: repo://apps/feedback-worker/src/github.ts
  - id: openwiki-source-00f3917787dfe248860adc3b
    resource: repo://apps/feedback-worker/src/index.ts
  - id: openwiki-source-1135601d102dcf4c81d89cd6
    resource: repo://apps/feedback-worker/src/sanitize.ts
  - id: openwiki-source-90f9c6e8aac4277c48587a94
    resource: repo://apps/feedback-worker/src/schema.ts
  - id: openwiki-source-519bdc8c718693b11dfef037
    resource: repo://apps/feedback-worker/src/storage.ts
  - id: openwiki-source-6d7564f0e0aa6f62af1483c2
    resource: repo://apps/feedback-worker/test/fuzz.test.ts
  - id: openwiki-source-3cfa88bf1d888145532ec324
    resource: repo://apps/feedback-worker/test/handler.test.ts
  - id: openwiki-source-ffc9cf731e37d04be26cd997
    resource: repo://apps/feedback-worker/test/schema.test.ts
  - id: openwiki-source-08bfc20c1f23c70bb8990d47
    resource: repo://apps/feedback-worker/wrangler.jsonc
  - id: openwiki-source-63ea713a3ab2912dc3367626
    resource: repo://apps/mobile/agent/feedbackClient.test.ts
  - id: openwiki-source-742e2ba85404d0ff40adc087
    resource: repo://apps/mobile/agent/feedbackClient.ts
  - id: openwiki-source-5ed1d38c42fa38df6506b8b3
    resource: repo://apps/mobile/agent/feedbackContract.contract.test.ts
  - id: openwiki-source-8105d33ba3952fea055f8d50
    resource: repo://apps/mobile/agent/feedbackIssues.ts
  - id: openwiki-source-7c7e6958947eb5cdbed74d47
    resource: repo://apps/mobile/agent/feedbackPipeline.test.ts
  - id: openwiki-source-6334b10ddf3403df3f250cb0
    resource: repo://apps/mobile/agent/feedbackProposals.test.ts
  - id: openwiki-source-22e60e7c3fc6cfa255e86222
    resource: repo://apps/mobile/agent/feedbackProposals.ts
  - id: openwiki-source-a6ba9053969a3e00cd971742
    resource: repo://apps/mobile/app.config.ts
  - id: openwiki-source-929e8e1df23628a3f3848ff8
    resource: repo://apps/mobile/App.tsx
  - id: openwiki-source-8516e91de5d9c6c503e3a291
    resource: repo://apps/mobile/FeedbackProposalBanner.tsx
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Worker de feedback e incidencias verificables

`apps/feedback-worker` es el receptor remoto, deliberadamente acotado, para propuestas confirmadas de funcionalidad, alimentos y ejercicios, y para denuncias de respuestas de IA. Es la frontera que mantiene la credencial de escritura de GitHub fuera de la app: no posee cuentas, conversaciones, entrenamientos ni estado local.

El Worker es **opcional** y sus fallos no deben interrumpir el chat. Sin endpoint o sin una creación verificable, el cliente devuelve un resultado no exitoso. Si una operación sufre un fallo de transporte, timeout o una respuesta ambigua, la consulta de estado puede recuperar una creación ya registrada. Solo se comunica una incidencia registrada cuando se recibe una referencia verificable: número entero positivo y URL que empieza por `https://github.com/`. Véanse [Entorno del agente](../agent/runtime.md) y [Arquitectura](../architecture/overview.md) para el límite entre esta integración y el producto local-first.

## Contrato y límites de autoridad

El receptor expone `POST /feedback/issues`, `GET /feedback/issues/status?idempotency_key=…` y `GET /health`, que responde `{ "ok": true }`. `OPTIONS` responde `204`; las cabeceras CORS de permiso solo se incluyen si `Origin` figura en `ALLOWED_ORIGINS`. Todas las respuestas incluyen `cache-control: no-store` y `vary: Origin`. Las rutas distintas devuelven `404` y los métodos no admitidos, `405`.

El `POST` admite un esquema cerrado, versión 1, con exactamente cinco claves:

```jsonc
{
  "schema_version": 1,
  "kind": "feature" | "food" | "exercise" | "report",
  "title": "string, 1..120",
  "summary": "string, 1..4000 (1..16000 para report)",
  "idempotency_key": "v1:<kind>:<16 o 64 hex>"
}
```

El Worker rechaza claves extra, versión o tipo inválidos, una clave cuya clase no coincide con `kind`, y texto vacío tras normalizar. Rechaza como `too_long` una entrada de más de cuatro veces el límite; el exceso menor se sanea y trunca. `apps/feedback-worker/src/contract.ts` es la fuente de verdad y `apps/mobile/agent/feedbackIssues.ts` replica los valores. `feedbackContract.contract.test.ts` ancla versión, rutas, tipos, límites y las cinco claves; ampliar el contrato exige modificar ambos extremos y esa prueba, nunca aceptar campos desconocidos silenciosamente.

Las claves de 16 hexadecimales identifican borradores derivados de su contenido. Las tools usan una identidad de operación de 64 hexadecimales; solo esa forma larga se acepta en la consulta de estado. El cliente no elige repositorio, etiquetas, ruta ni método: el Worker toma `GITHUB_REPO`, asigna prefijo y etiquetas con `ISSUE_PRESENTATION`, y el adaptador construye el único `POST` permitido a GitHub.

## Recorrido de creación y reconciliación

```mermaid
flowchart TD
    App["Aplicación móvil"] --> Store["Propuesta local en memoria"]
    Store --> Consent{"¿Usuario pulsa Enviar?"}
    Consent -->|"No"| LocalEnd["Descarta o expira sin red"]
    Consent -->|"Sí"| Draft["Sanea borrador y deriva clave"]
    Draft --> Operation{"¿Clave de operación?"}
    Operation -->|"Sí"| Status["GET de estado"]
    Operation -->|"No"| Post["POST con cinco claves"]
    Status -->|"created"| Existing["Devuelve referencia existente"]
    Status -->|"pending o indeterminado"| Stop["No repite automáticamente"]
    Status -->|"absent"| Post
    Post --> Gate{"¿Habilitado y autorizado?"}
    Gate -->|"No"| Unavailable["Resultado no exitoso"]
    Gate -->|"Sí"| Limit["HMAC de IP y límite D1"]
    Limit -->|"Excedido"| Limited["429 con reintento"]
    Limit -->|"Permitido"| Validate["Valida y sanea"]
    Validate -->|"Inválido"| Rejected["400 o 413"]
    Validate -->|"Válido"| Reserve["Reserva clave y hash en D1"]
    Reserve -->|"created"| Duplicate["200 deduplicated"]
    Reserve -->|"pending"| Pending["429 con reintento"]
    Reserve -->|"Nueva"| GitHub["Crea issue en destino fijo"]
    GitHub -->|"Fallo"| Release["Libera reserva y devuelve 502"]
    GitHub -->|"Referencia válida"| Complete["Marca created en D1"]
    Complete --> Created["201 con referencia"]
```

*Flujo de propuesta local y entrega: para alimento y ejercicio, la escritura privilegiada solo puede empezar tras la interacción explícita de la UI, y después de la validación y reserva durable del Worker.*

### Propuesta local, consentimiento y entrega

Para alimentos y ejercicios, `createFeedbackProposalStore` primero sanea el borrador y lo mantiene solo en memoria como `pending`; crear una propuesta no llama a la red. Deduplica el mismo contenido por su clave derivada, conserva como máximo tres propuestas pendientes y elimina las pendientes con más de 30 minutos. No persiste esos borradores. `GymnasiaApp` se suscribe al store: la pulsación de **Enviar** cambia la propuesta a `submitting`, llama a `submitFeedbackIssue` con el borrador y la deja `settled` con el resultado; **Ahora no** la elimina. `FeedbackProposalBanner` no se muestra para `feature` ni `report`: las mejoras se confirman en el chat y las denuncias usan su propio diálogo de previsualización. Así, una propuesta local, el consentimiento de UI y la entrega externa son etapas distintas; cancelar, expirar o fallar no implica que se haya enviado feedback.

La app normaliza y redacta el borrador antes de enviarlo; el Worker vuelve a hacerlo y calcula el hash de contenido saneado. D1 reserva la clave antes de llamar a GitHub. Una repetición de una reserva completada devuelve la misma referencia sin crear otra issue; una repetición mientras está pendiente recibe `429`. Ante un fallo upstream, el Worker elimina la reserva pendiente para que un reintento explícito sea posible. También devuelve una creación existente cuando encuentra el mismo hash de contenido creado durante las últimas 24 horas, aunque la clave sea diferente.

La persistencia de `issues` conserva la clave, el tipo, el hash, el estado `pending` o `created`, la referencia y fechas; no conserva título ni resumen. La respuesta de GitHub debe traer número positivo y URL no vacía: un `2xx` malformado se trata como fallo upstream, se libera la reserva y se responde `502` sin filtrar el estado ni el detalle de GitHub.

Para una clave larga, la consulta de estado devuelve `404 absent`, `202 pending` o `200 created` con la referencia. Está protegida por el mismo secreto opcional y CORS, pero no consume límite de tasa ni crea una reserva. Tras un POST con `operationId`, el cliente consulta ese estado si hay error de transporte o timeout, o si el resultado es `error` o `rate_limited`. Esto incluye un `2xx` malformado: inicialmente se clasifica como `malformed_response`, pero una consulta posterior con referencia verificable puede recuperar `created` con `deduplicated: true`. Una reserva en vuelo produce `operation_pending`; si el estado es ausente o indeterminado, se conserva el fallo original. Sin `operationId` no se realiza esa reconciliación.

## Resultados y degradación controlada

| HTTP del Worker | Resultado observable |
| --- | --- |
| `201` | `created` nuevo con `number`, `url` y `deduplicated: false`. |
| `200` | `created` deduplicado con referencia previamente almacenada. |
| `400` | `rejected` por esquema, campos extra o contenido vacío. |
| `403` | Rechazo si `APP_SHARED_SECRET` está configurado y `x-gymnasia-app` falta o no coincide. |
| `413` | `rejected` por entrada desmesurada. |
| `429` | `rejected` por límite de tasa o reserva en curso; incluye `retry-after`. |
| `502` | `error` con `upstream_failed`, sin detalles de GitHub. |
| `503` | `unavailable` porque el interruptor está apagado o falta la sal de rate limit. |

`createFeedbackIssueClient` usa un timeout de 15 segundos y distingue `timeout` de `transport`. Sus mapeadores convierten respuestas HTTP, cuerpos no JSON y referencias inválidas en uniones discriminadas; la presentación para modelo y usuario solo afirma que se registró una issue en la rama `created`. Por ello el canal no puede abortar un turno de chat ni transformar una confirmación HTTP ambigua en una confirmación de producto.

## Privacidad, secreto y abuso

El endpoint es anónimo. `APP_SHARED_SECRET` es una comprobación opcional del encabezado `x-gymnasia-app`, pero un secreto distribuido en el APK puede extraerse: es ofuscación y no autenticación fuerte, de usuario ni prueba de origen.

Para elevar el coste de abuso, el Worker toma `cf-connecting-ip`, calcula un HMAC SHA-256 con `RATE_LIMIT_SALT` y solo persiste el identificador hexadecimal derivado. D1 aplica cinco solicitudes por minuto y treinta por día. Si no hay sal, falla cerrado con `503` en vez de persistir una IP en claro. El cron horario y la limpieza oportunista eliminan contadores desde las 47 horas, de modo que su vida efectiva no supere 48 horas. El límite mide coste de abuso, no identidad.

Cliente y Worker normalizan Unicode NFC, eliminan controles, recortan espacios y bloques, truncan sin dividir pares suplentes y redactan patrones conocidos de tokens de GitHub, proveedores de IA, JWT y encabezados Bearer. Es defensa en profundidad para patrones reconocibles, no una garantía de detectar cualquier secreto.

Las propuestas ordinarias solo contienen campos visibles del formulario. Una denuncia `report` se forma con la vista previa confirmada: motivo, detalles opcionales, pregunta anterior, respuesta denunciada y contexto técnico limitado. El formateador no acepta el hilo completo ni consulta credenciales; solo permite denunciar respuestas finales visibles, no mensajes de identidad, errores técnicos, streaming ni mensajes vacíos.

La retención se aplica exclusivamente a `report`. En cada ejecución horaria, el cron selecciona por antigüedad hasta 40 denuncias creadas hace al menos 30 días, sustituye el cuerpo remoto por una nota neutral mediante `PATCH` y solo entonces escribe `redacted_at` en D1. Si el `PATCH` falla, deja el registro sin marcar para reintentarlo. Se conservan título, número y URL para trazabilidad, no el texto denunciado.

## Configuración, despliegue y pruebas

`wrangler.jsonc` declara la entrada `src/index.ts`, el binding D1 `DB`, un cron horario, observabilidad y las variables no secretas `GITHUB_REPO`, `ALLOWED_ORIGINS` y `FEEDBACK_ENABLED`. `FEEDBACK_ENABLED:false` apaga la escritura sin publicar la app. `GITHUB_TOKEN`, `RATE_LIMIT_SALT` y, si se usa, `APP_SHARED_SECRET` se cargan como secretos de Wrangler y no deben entrar en el repositorio ni en el bundle. La credencial de GitHub debe ser de una cuenta técnica con el mínimo privilegio para el único repositorio receptor.

Expo no configura endpoint para development; staging y production usan el mismo receptor. `FEEDBACK_API_BASE_URL` tiene prioridad como override, incluido el uso de `wrangler dev`. Por tanto, cambiar URL o contrato distribuido debe seguir el proceso de release, y el override local no debe apuntar accidentalmente al receptor real.

Antes de desplegar un cambio de persistencia o retención, aplique la migración remota:

```bash
npm --workspace apps/feedback-worker run migrate:remote
npm --workspace apps/feedback-worker run deploy
```

Despliegue primero el Worker y compruebe `/health` antes de distribuir una app que consulte `/feedback/issues/status`. El Worker sigue aceptando claves cortas de clientes antiguos; una app nueva que no encuentra el endpoint de estado falla cerrado y no duplica una issue.

La suite Vitest no usa red ni credenciales: emplea un doble de D1 y `fetch` simulado. Cubre handler, rutas y CORS, esquema cerrado, saneamiento, propiedades fuzz con `fast-check`, secreto opcional, HMAC y límites, idempotencia, deduplicación, reconciliación de estados, fallos upstream y redacción con reintento. Ejecute:

```bash
npm --workspace apps/feedback-worker run test
```

Al modificar la frontera móvil, ejecute también `feedbackContract.contract.test.ts`, `feedbackClient.test.ts`, `feedbackIssues.test.ts`, `feedbackProposals.test.ts` y `feedbackPipeline.test.ts`. En particular, la última recorre un SSE de proveedor falso hasta el ejecutor y el cliente HTTP: comprueba que el cuerpo tiene únicamente las cinco claves del contrato, que solo una referencia verificable confirma la creación y que un transporte fallido no aborta el turno del chat.
