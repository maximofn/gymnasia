---
type: servicio de diagnóstico local
title: Proxy Anthropic y frontera de transporte
description: Proxy FastAPI local y opcional para depurar en web la API Messages de Anthropic. Delimita el reenvío de credenciales y SSE frente al runtime publicado, que no lo usa.
tags: [service, anthropic, proxy, cors, development, security]
sources:
  - id: openwiki-source-338e77d1d6cb373155f08ceb
    resource: repo://.github/workflows/agent-tests.yml
  - id: openwiki-source-c2d1a0c89805fc4fc01238e2
    resource: repo://apps/anthropic_proxy/cors-proxy.py
  - id: openwiki-source-dbb2f22f3ac148227d7ee8c2
    resource: repo://apps/anthropic_proxy/package.json
  - id: openwiki-source-88e87a6a49f8c4bba044cff2
    resource: repo://apps/anthropic_proxy/README.md
  - id: openwiki-source-d550f6066db7bafec880982f
    resource: repo://apps/anthropic_proxy/tests/conftest.py
  - id: openwiki-source-2ec770d1bf0123c0ed14b89f
    resource: repo://apps/anthropic_proxy/tests/test_baseline.py
  - id: openwiki-source-cc3500188ff1e96d8bb3a4fb
    resource: repo://apps/anthropic_proxy/tests/test_e2e.py
  - id: openwiki-source-7e2687ef5aca0d7ddf272847
    resource: repo://apps/anthropic_proxy/tests/test_fuzz.py
  - id: openwiki-source-143307bfba92496ec5494b00
    resource: repo://apps/anthropic_proxy/tests/test_models_pagination.py
  - id: openwiki-source-0d999163b381c1343be1b867
    resource: repo://apps/anthropic_proxy/tests/test_request_validation.py
  - id: openwiki-source-7952921fe6ca11b6a7519a92
    resource: repo://apps/anthropic_proxy/tests/test_solo_local.py
  - id: openwiki-source-9c6e87571a7c653f5a41e882
    resource: repo://apps/anthropic_proxy/tests/test_streaming.py
  - id: openwiki-source-d99f0015cb0c37d04b2984ce
    resource: repo://apps/anthropic_proxy/tests/test_upstream_errors.py
  - id: openwiki-source-c65a19b98fa314cba98ace44
    resource: repo://apps/mobile/agent/providerPipeline.test.ts
  - id: openwiki-source-6b9b666faa646a8fd83706ea
    resource: repo://apps/mobile/agent/providerStreamParsers.ts
  - id: openwiki-source-479fc45ac32d23cfffe17d8e
    resource: repo://apps/mobile/agent/providerStreamTransport.ts
  - id: openwiki-source-ae11bf9cf5148ae06824a0ea
    resource: repo://apps/mobile/agent/providerToolClient.metrics.test.ts
  - id: openwiki-source-9de55cc50318c64549e79726
    resource: repo://apps/mobile/agent/providerToolClient.roundLimit.test.ts
  - id: openwiki-source-abc6fea468a7de09acfb0c4f
    resource: repo://apps/mobile/agent/providerToolClient.ts
  - id: openwiki-source-b14a4ecd65e83b5561f88e2a
    resource: repo://apps/mobile/agent/providerToolLoop.ts
  - id: openwiki-source-cc29928f3ae5e1998f27d57a
    resource: repo://apps/mobile/agent/providerTransport.ts
  - id: openwiki-source-97bc7dbbc5ffa999736b654f
    resource: repo://apps/mobile/agent/toolLoopMetrics.ts
  - id: openwiki-source-9e7ddd51c09caf628a81acad
    resource: repo://apps/mobile/agent/toolOperationLedger.ts
  - id: openwiki-source-929e8e1df23628a3f3848ff8
    resource: repo://apps/mobile/App.tsx
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-5dff300c7f3281f7bf652b01
    resource: repo://scripts/anthropic-proxy/check.mjs
  - id: openwiki-source-06bd7c851908a218f4ac8a15
    resource: repo://scripts/anthropic-proxy/check.test.mjs
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Proxy Anthropic y frontera de transporte

## Propósito y frontera de seguridad

`apps/anthropic_proxy/cors-proxy.py` es una utilidad local de diagnóstico para probar desde la web una pasarela compatible con Anthropic. No mantiene sesiones, identidad de aplicación, persistencia ni almacén de credenciales. No es un backend de la aplicación móvil, ni debe convertirse en uno: una pasarela compartida recibiría claves BYOK de otras personas y ampliaría innecesariamente la superficie que puede exponerlas.

La aplicación no necesita este proceso para hablar con Anthropic. Cuando `EXPO_PUBLIC_API_BASE_URL` está vacío —su valor predeterminado—, en web llama directamente a Anthropic e incluye `anthropic-dangerous-direct-browser-access`, que habilita la lectura CORS de la respuesta; en nativo no se envía esa cabecera. Configurar una base no vacía es una decisión explícita y solo en web: entonces conversación, verificación y descubrimiento de modelos usan las rutas locales del proxy. La base se recorta y se eliminan sus barras finales; al publicar una web estática, el valor vacío evita que intente conectar al `localhost` de quien la abra.

```mermaid
sequenceDiagram
    participant Browser as Cliente web Expo
    participant App as Cliente de proveedor
    participant Proxy as Proxy local opcional
    participant Anthropic as API Anthropic
    alt Base local no configurada
        Browser->>App: Solicitud del proveedor
        App->>Anthropic: Solicitud directa con cabecera web
        Anthropic-->>Browser: JSON o SSE
    else Base local configurada
        Browser->>Proxy: Ruta local y credenciales BYOK
        Proxy->>Anthropic: Credenciales como cabeceras
        Anthropic-->>Proxy: JSON o SSE
        Proxy-->>Browser: JSON o SSE
    end
```

*La ruta normal de Anthropic en web es directa; el proxy solo existe en la rama local configurada a propósito.*

## Límite de red y CORS

El proceso arranca por defecto en `127.0.0.1:8000`. `ANTHROPIC_PROXY_HOST` y `ANTHROPIC_PROXY_PORT` permiten modificar host y puerto. Antes de arrancar, el mismo comprobador de loopback rechaza con código 2 una **IP literal** que pueda demostrar no local. El middleware lo aplica además por solicitud: una IP de cliente demostrablemente remota recibe `403` antes de validación o de contactar el upstream. Así, lanzar Uvicorn con una interfaz más amplia, desde un contenedor o detrás de un túnel no autoriza tráfico remoto.

Un host ausente o que no se puede interpretar como IP se acepta para no romper `TestClient` ni sockets Unix; por esa misma razón, esa comprobación previa no rechaza un nombre de host antes de que Uvicorn intente resolverlo o enlazarlo. No es una autorización para publicar el servicio. CORS permite cualquier origen, método y cabecera para que un navegador local pueda realizar el preflight, pero ese permiso de origen no invalida el cerrojo de cliente loopback. Por tanto, **no se debe exponer el puerto ni usarlo como puente de credenciales entre máquinas**.

El guard rail `npm run check:anthropic-proxy` busca y rechaza infraestructura de despliegue dentro del directorio del proxy, workflows que lo arranquen o publiquen y un destino fijo del proxy en el inventario de red. Una necesidad real de backend compartido requiere una excepción explícita y un diseño de autenticación, aislamiento de secretos y operación propios; no debe reutilizarse este archivo local como atajo.

## Arranque deliberado

Instale el entorno Python del proyecto y ejecútelo como lo hace el runbook:

```bash
uv sync --project apps/anthropic_proxy --extra dev
apps/anthropic_proxy/.venv/bin/python apps/mobile/cors-proxy.py
curl -sS http://127.0.0.1:8000/health
```

`apps/mobile/cors-proxy.py` es el enlace a la implementación canónica. Esta se conserva deliberadamente en un único archivo: al invocarla mediante ese enlace, `sys.path[0]` es `apps/mobile`, por lo que un módulo hermano del directorio del proxy fallaría en el arranque documentado aunque las pruebas que cargan la ruta canónica pasaran.

Para activar la rama local al compilar o arrancar la web, establezca `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8000`. Si está configurada pero el proceso no responde, el cliente indica que se compruebe el proxy o se elimine la variable para regresar a la ruta directa. `ANTHROPIC_PROXY_UPSTREAM_BASE_URL` reemplaza `https://api.anthropic.com` exclusivamente para pruebas contra un upstream local falso; el proceso avisa cuando se usa. No introduzca una clave en documentación, scripts compartidos, registros o respuestas de ejemplo.

## Contrato y flujo de credenciales

| Ruta local | Responsabilidad | Upstream |
|---|---|---|
| `GET /health` | Comprueba que el proceso responde; no contacta Anthropic. | Ninguno |
| `POST /chat/providers/anthropic/verify` | Verifica una clave con una solicitud mínima. | `POST /v1/messages` |
| `POST /chat/providers/anthropic/models` | Agrega el catálogo paginado de modelos. | `GET /v1/models` |
| `POST /chat/providers/anthropic/messages` | Reenvía una solicitud Messages normal o SSE. | `POST /v1/messages` |

Las tres rutas autenticadas reciben temporalmente `api_key` y, de forma opcional, `workspace_id` en el cuerpo local. El proxy los transforma en `x-api-key` y `anthropic-workspace-id`, respectivamente, y el constructor común excluye ambos del cuerpo que sale hacia Anthropic. También fija `anthropic-version` a `2023-06-01`; para streaming solicita `text/event-stream`. Esta separación es un invariante de seguridad, no una mera convención de las rutas.

`/verify` y `/models` tienen contratos propios y rechazan campos desconocidos. `/messages` exige los campos básicos conocidos —modelo, límite de salida, mensajes válidos y `stream`—, pero admite y reenvía extensiones de Messages, incluidas herramientas y configuración de razonamiento. Así el proxy no bloquea un parámetro futuro de Anthropic por haber validado una lista cerrada. La entrada limita la clave a 400 caracteres, el identificador de modelo a 200, los mensajes a 500 y el límite de salida a 200.000 tokens.

Antes de procesar el contenido, el middleware rechaza un `content-length` inválido con `400` y uno declarado por encima de 4 MiB con `413`. Los JSON inválidos, credenciales ausentes y tipos incompatibles reciben `422`, con un mensaje y detalles limitados que no repiten valores del cuerpo potencialmente secreto. CORS queda por fuera de esos manejadores, de modo que el navegador puede leer también los errores de validación y de tamaño.

## Catálogo, streaming y fallos

### Catálogo de modelos

La ruta de modelos pide páginas de 100 elementos y como máximo 20, deduplica por `id` y avanza con `last_id`. Si falla la primera página o su forma no es interpretable, devuelve el error. Si falla una página posterior, devuelve lo acumulado y señala `pagination.partial` con la causa. También señala `pagination.truncated` si alcanza el máximo, el cursor falta o se repite, o una página no añade modelos. En ambos casos conserva `has_more` para que una lista incompleta no parezca un catálogo completo.

El cliente móvil aplica el mismo criterio al acceder directamente a Anthropic; cuando la web usa el proxy, reconoce su envoltorio agregado y muestra una advertencia si el catálogo está marcado como parcial o truncado. El descubrimiento conserva un token de operación: si cambian las credenciales o se inicia otra búsqueda, una respuesta anterior no actualiza el desplegable.

### Mensajes y SSE

Las respuestas no transmitidas esperan hasta 120 segundos, se interpretan como JSON y cierran la respuesta ascendente. Para `stream: true`, el proxy conserva SSE, entrega una `StreamingResponse` con `Cache-Control: no-cache` y `X-Accel-Buffering: no`, lee bloques de 1024 bytes y cierra el upstream siempre.

Una vez enviadas las cabeceras SSE, un corte ya no puede convertirse en un estado HTTP de error. Por ello el proxy detecta `message_stop` en los bytes que reenvía y conserva 32 bytes de solapamiento para no perder un marcador dividido entre bloques. Si el upstream lanza durante la lectura o termina sin el marcador, inyecta un evento SSE de error con el tipo correspondiente. `createAnthropicStreamParser` trata ese evento como excepción: el bucle de conversación no acepta una respuesta parcial como correcta.

Los errores HTTP JSON de Anthropic conservan su estado y contenido estructurado. Un error HTTP no JSON se normaliza como `upstream_non_json`; un timeout es `504 upstream_timeout`, un problema de conectividad es `502 upstream_unreachable` y una respuesta de éxito no interpretable es `502 upstream_invalid_json`. Antes de devolver texto no estructurado o excepciones, el proxy elimina la clave de la solicitud y patrones conocidos de secretos, y limita el mensaje a 2.000 caracteres. Esta redacción reduce fugas accidentales, pero no hace seguro exponer el proceso ni compartir las credenciales BYOK.

### Continuaciones con herramientas y frontera de ejecución

El proxy no conserva el estado de una conversación ni compone continuaciones: cada vuelta es un `POST /chat/providers/anthropic/messages` independiente. El cliente construye el historial y decide nuevamente el transporte en `makeRequest`; por eso, cuando `anthropicWebProxyUrl` está configurada, tanto el primer turno como cada `requestNextTurn` y la vuelta final atraviesan la misma URL local. En esa rama adjunta `api_key` y, si existe, `workspace_id` al cuerpo local; el proxy los convierte a cabeceras y reenvía el resto del payload de Messages, incluidos `tools`, `tool_choice`, `thinking`, `system` y los bloques de contenido.

```mermaid
sequenceDiagram
    participant Mobile as Cliente y bucle móvil
    participant Proxy as Proxy local
    participant API as API Anthropic
    participant Executor as Executor local de tools
    Mobile->>Proxy: POST Messages con historial y credenciales locales
    Proxy->>API: POST Messages con credenciales en cabeceras
    API-->>Proxy: SSE del turno
    Proxy-->>Mobile: SSE o evento error inyectado
    Mobile->>Executor: Ejecuta tool_use tras turno completo
    Executor-->>Mobile: Resultado local de la tool
    Mobile->>Proxy: POST de continuación con tool_result
    Proxy->>API: POST Messages de continuación
    API-->>Proxy: SSE del siguiente turno
    Proxy-->>Mobile: SSE o evento error inyectado
```

*Cada continuación es una nueva solicitud sin estado en el proxy. El cliente móvil posee el historial y el executor local produce los efectos y sus resultados.*

El transporte XHR siempre añade `stream: true`, procesa incrementalmente `responseText` y espera el final antes de resolver. Su parser acumula deltas de texto, razonamiento y `input_json` de los bloques `tool_use`, pero no ejecuta una herramienta. Si el parser no recibe `message_stop`, el transporte rechaza el turno como truncado; `runAnthropicToolLoop` también rechaza un turno marcado truncado antes de invocar el executor, de modo que argumentos parciales no producen efectos locales.

Para un turno completo con `tool_use`, el bucle compartido crea para cada llamada una envoltura con `executionId`, proveedor, `tool_use_id`, nombre, argumentos y ocurrencia; la entrega al `executeTool` inyectado y construye un `tool_result` correlacionado. Añade al historial el contenido `assistant` recibido y un mensaje `user` con esos resultados, marcando con `is_error: true` los fallos representables, y solicita la continuación. El proxy solo transporta ese historial: no conoce herramientas, no ejecuta efectos locales y no es quien ofrece idempotencia. La semántica de una operación de escritura, incluida la decisión de no reintentar un resultado indeterminado, pertenece al executor móvil y a su ledger.

El bucle ejecuta como máximo `MAX_TOOL_ROUNDS` (10) rondas. Si el turno pendiente aún pide herramientas, no las ejecuta: inserta para cada una `ROUND_LIMIT_TOOL_RESULT` y hace una única llamada de cierre con las herramientas presentes para mantener el historial válido pero `tool_choice: { type: "none" }` y una instrucción de sistema de cierre. Una respuesta de cierre truncada o que solicite herramientas de nuevo se comunica como `ToolRoundLimitError`, no como una respuesta normal.

#### Lectura de comportamiento de runtime

- **Observado:** el código del proxy reenvía el SSE y, si el upstream se corta o termina sin `message_stop`, emite un evento `error`; el parser del cliente convierte ese evento en excepción. El flujo de continuación y el rechazo previo a ejecutar tools en un turno truncado están cubiertos por pruebas deterministas con fixtures SSE.
- **Correlacionado:** esas dos protecciones forman el contrato extremo a extremo para la rama del proxy: un stream interrumpido no debe convertirse en una continuación ni en la ejecución de una herramienta. La correlación se deriva de las interfaces y pruebas de ambos lados, no de una ejecución capturada.
- **Alcance de la evidencia:** el cliente puede emitir trazas de diagnóstico del bucle al sumidero que se le inyecte; en la integración principal, ese sumidero es `pushTrace`. La traza describe vueltas, tamaños y tokens del contexto, duración y el resultado de cada llamada, pero excluye argumentos, resultados, texto del usuario o del modelo e identificadores del proveedor. Un fallo del sumidero no altera el chat. Estas fuentes no muestran el destino, la retención ni ejecuciones reales de esas trazas; por tanto no permiten cuantificar cortes de stream, reintentos o uso del proxy en producción.

## Pruebas y CI

Ejecute la suite aislada desde la raíz:

```bash
npm run test:proxy
npm run check:anthropic-proxy
npm run test:anthropic-proxy
```

`test:proxy` delega en el workspace Python y ejecuta `uv run --project . --extra dev pytest`. Los otros dos comandos comprueban, respectivamente, el repositorio actual y las pruebas Node del propio guard rail; no son sustitutos de la suite del servicio. El comprobador usa patrones de nombres y analiza los workflows línea por línea, excluyendo las invocaciones de pruebas y del propio check: es una salvaguarda heurística, no una demostración de que no exista ninguna vía de despliegue. Sus pruebas crean repositorios temporales y cubren tanto detecciones como usos legítimos.

Las pruebas unitarias sustituyen `urlopen` por un upstream registrable: no requieren red ni claves reales. Cubren las rutas, la transformación de credenciales a cabeceras, validación y CORS, paginación, clasificación y redacción de fallos, y cierre y errores de SSE. Las pruebas de propiedades generan entradas y páginas arbitrarias para comprobar que no aparece un `500` no clasificado, que una clave no viaja en el cuerpo y que la paginación termina, no duplica y marca una lista incompleta.

`test_e2e.py` complementa esos dobles con procesos y HTTP reales, pero completamente locales: levanta el proxy, un servidor loopback que imita Anthropic y solicita health, verificación, varias páginas, JSON, preflight CORS y un stream truncado. En CI, `.github/workflows/agent-tests.yml` ejecuta la suite en el job Python independiente `anthropic-proxy`, con `uv` y sin `npm ci`.

## Relación con otras áreas

- [Configuración BYOK de proveedores](../agent/provider-configuration.md) describe la persistencia de credenciales, el guardado que invoca verificación y la selección de modelos.
- [Streaming y continuaciones de proveedores](../agent/provider-streaming.md) explica el parser SSE, el bucle de herramientas y cómo recibe los errores inyectados por este proxy.
- [Runtime del agente](../agent/runtime.md) sitúa la propiedad del historial y la ejecución de herramientas que producen las continuaciones.
- [Comportamiento de runtime](../operations/runtime-behavior.md) delimita qué comportamiento operativo se observa y qué no puede inferirse de estas fuentes.
- [Build, release y estrategia de validación](../operations/build-release-and-testing.md) sitúa los comandos y los jobs de CI junto al resto de gates del repositorio.

## Fuente de verdad

- `apps/anthropic_proxy/cors-proxy.py`: límite local, CORS, contrato, validación, upstream, paginación, errores y streaming.
- `apps/mobile/App.tsx`, `apps/mobile/agent/providerToolClient.ts`, `apps/mobile/agent/providerTransport.ts`, `apps/mobile/agent/providerToolLoop.ts`, `apps/mobile/agent/providerStreamParsers.ts` y `apps/mobile/agent/toolOperationLedger.ts`: selección del transporte, construcción de continuaciones, credenciales locales, recepción de SSE y la identidad/idempotencia de operaciones locales.
- `apps/mobile/agent/providerPipeline.test.ts`, `apps/anthropic_proxy/tests/` y `.github/workflows/agent-tests.yml`: contrato de continuaciones y streaming, comportamiento del proxy y ejecución aislada en CI.
- `scripts/anthropic-proxy/check.mjs`: prevención de una ruta de despliegue accidental.
