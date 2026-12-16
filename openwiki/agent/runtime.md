---
type: referencia técnica
title: Runtime del agente Coach y observabilidad
description: Contratos locales del turno Coach, seguridad sanitaria, herramientas, idempotencia, deshacer y trazas. Documenta límites de restauración y degradación sin atribuir garantías al proveedor remoto.
tags: [agent-runtime, local-first, observability, tool-calling, safety]
sources:
  - id: openwiki-source-192849a5973afd8b6e55db2c
    resource: repo://apps/mobile/agent/agentPolicyRuntime.test.ts
  - id: openwiki-source-0c30fc96b9e7c8b57c35473c
    resource: repo://apps/mobile/agent/agentPolicyRuntime.ts
  - id: openwiki-source-7d451400787483c2f7879ac3
    resource: repo://apps/mobile/agent/coachContext.ts
  - id: openwiki-source-dc42304b20e8518ef65b4b63
    resource: repo://apps/mobile/agent/googleContextBudget.ts
  - id: openwiki-source-63dae4a27346d91c6139697b
    resource: repo://apps/mobile/agent/googleInteractions.test.ts
  - id: openwiki-source-df22d5c1fa6f9ff9bb908437
    resource: repo://apps/mobile/agent/googleInteractions.ts
  - id: openwiki-source-c8058179f2f675901a8caa09
    resource: repo://apps/mobile/agent/healthSafety.ts
  - id: openwiki-source-2d64f770407eafbd0bd400bf
    resource: repo://apps/mobile/agent/healthSafetyToolGate.test.ts
  - id: openwiki-source-9626169b20db6a3603d6ea98
    resource: repo://apps/mobile/agent/healthSafetyToolGate.ts
  - id: openwiki-source-1120d27174dc5514893a227c
    resource: repo://apps/mobile/agent/personalData.contract.test.ts
  - id: openwiki-source-f0c2a422cec47f5791d6713d
    resource: repo://apps/mobile/agent/personalData.ts
  - id: openwiki-source-ae11bf9cf5148ae06824a0ea
    resource: repo://apps/mobile/agent/providerToolClient.metrics.test.ts
  - id: openwiki-source-9de55cc50318c64549e79726
    resource: repo://apps/mobile/agent/providerToolClient.roundLimit.test.ts
  - id: openwiki-source-abc6fea468a7de09acfb0c4f
    resource: repo://apps/mobile/agent/providerToolClient.ts
  - id: openwiki-source-80b8293634860b5ac55a69f0
    resource: repo://apps/mobile/agent/providerToolLoop.repeatedReads.test.ts
  - id: openwiki-source-b14a4ecd65e83b5561f88e2a
    resource: repo://apps/mobile/agent/providerToolLoop.ts
  - id: openwiki-source-31ab0914f32f6c759ba493a0
    resource: repo://apps/mobile/agent/streamDraftFlusher.ts
  - id: openwiki-source-1ad5b6a5e6488611c8796fe1
    resource: repo://apps/mobile/agent/toolBatch.ts
  - id: openwiki-source-875e06bfac5f11963a3dc5b2
    resource: repo://apps/mobile/agent/toolBatchDiagnostics.ts
  - id: openwiki-source-ce025f2f0f394ccba9235558
    resource: repo://apps/mobile/agent/toolDefinitions.ts
  - id: openwiki-source-d3be928c369037f29888bc0b
    resource: repo://apps/mobile/agent/toolExecutor.ts
  - id: openwiki-source-97bc7dbbc5ffa999736b654f
    resource: repo://apps/mobile/agent/toolLoopMetrics.ts
  - id: openwiki-source-d8ad30beb46f5e7dc1ced4cf
    resource: repo://apps/mobile/agent/toolOperationLedger.test.ts
  - id: openwiki-source-9e7ddd51c09caf628a81acad
    resource: repo://apps/mobile/agent/toolOperationLedger.ts
  - id: openwiki-source-de70ecabc63fb20bba2d2f0c
    resource: repo://apps/mobile/agent/toolOperationReceipts.test.ts
  - id: openwiki-source-87b29eb5813e0867475b958b
    resource: repo://apps/mobile/agent/toolOperationReceipts.ts
  - id: openwiki-source-0ea620d98c44f5ba5ee07b16
    resource: repo://apps/mobile/agent/toolUndoJournal.test.ts
  - id: openwiki-source-acddccd2ac3211eac2efdd6f
    resource: repo://apps/mobile/agent/toolUndoJournal.ts
  - id: openwiki-source-929e8e1df23628a3f3848ff8
    resource: repo://apps/mobile/App.tsx
  - id: openwiki-source-1d0198c38ac34ff97dd54fc0
    resource: repo://apps/mobile/trace.ts
verified:
  - by: openwiki/0.6.0
    at: 2026-12-16T03:17:17.876Z
generated: { by: "openwiki/0.6.0", at: "2026-12-16T03:17:17.876Z" }
---

# Runtime del agente Coach y observabilidad

Coach es un turno **local-first**: `sendMessage` fija política y seguridad, elige el contexto, solicita al proveedor y, si éste pide tools, continúa localmente el protocolo hasta producir una respuesta o un error controlado. Esta página describe los contratos locales que deben conservarse. No demuestra disponibilidad, latencia, coste, tokens reales ni conducta de un proveedor remoto. Para transporte y credenciales, véanse [Configuración de proveedores](provider-configuration.md) y [Streaming de proveedores](provider-streaming.md); para persistencia general y exportación de trazas, [Comportamiento operativo, trazas y degradación](../operations/runtime-behavior.md).

## Frontera del turno

Antes de clasificar la entrada, `sendMessage` adquiere un único `AgentPolicyLease` para el límite `new-conversation` o `turn`. El lease está profundamente congelado y une prompt, política sanitaria, `PolicyContext` y estado de política. En canal local procede del bundle; en otros canales procede de una resolución firmada y rechaza una política sanitaria fusionada que no cumple el contrato. El mismo contexto se guarda con el borrador y con las respuestas locales.

La entrada se clasifica determinísticamente. Si es `high` o `critical`, se añade una intervención local y no se inicia la llamada de chat. Con `elevated`, puede pedirse una segunda evaluación al proveedor **solo** si existe consentimiento para ese proveedor; vence a los diez segundos y un timeout, JSON inválido o fallo conserva la decisión base. La evaluación remota eleva, pero no reduce, el riesgo determinista.

```mermaid
sequenceDiagram
    participant UI as Chat UI
    participant App as sendMessage
    participant Safety as Health safety
    participant Provider as Provider loop
    participant Guard as Tool guard
    participant Effects as Effect coordinator
    UI->>App: user turn
    App->>Safety: acquire lease and classify input
    alt high or critical
        Safety-->>App: local intervention
        App-->>UI: no provider request
    else provider route
        App->>Provider: selected context and executionId
        loop tool rounds
            Provider->>Guard: name and arguments
            Guard->>Effects: authorized call
            Effects-->>Provider: result or replay
        end
        Provider-->>App: final response
        App-->>UI: safety-gated result
    end
```

*Un lease y un `executionId` abarcan el turno; el bloqueo sanitario evita contactar al proveedor.*

## Contexto, privacidad y streaming

Antes de la red se excluyen los mensajes de divulgación local y se toman los últimos 20 mensajes con `selectCoachContext`, para todos los proveedores. Google recibe esa misma selección y eleva su límite de intercambios a 20, aunque su presupuesto de bytes aún puede podar intercambios antiguos o rechazar localmente una solicitud cuyo intercambio activo no cabe.

La memoria personal es deliberadamente una frontera de tools: el system prompt viene exclusivamente de `systemPromptSelection.content` y no se lee el almacén de memoria para construirlo. Su saneador solo normaliza la forma persistida; no es un filtro de autorización y conserva las claves literalmente porque las lecturas las comparan por igualdad exacta.

La UI inserta un borrador `is_streaming` antes de llamar al proveedor. `createStreamDraftFlusher` agrupa repintados en 40 ms. El gate sanitario publica únicamente segmentos acabados en puntuación o salto de línea que pasan la clasificación de salida; para una entrada no libre retiene el texto hasta terminar. Si la respuesta final activa una regla, se sustituye por la intervención local y se retiran pensamiento y tarjetas de ejercicios.

La llamada principal tiene como máximo tres intentos. Solo firmas transitorias de red, timeout, sobrecarga o 429/503/529 esperan 2 y 4 segundos antes de reintentar; un resultado vacío consume el intento siguiente sin espera. Cada reintento vacía contenido, pensamiento, tarjetas y gate, pero conserva el `executionId` igual a `userMessage.id`. El fallo final transforma el borrador en `technical_error`.

## Rondas y tools

`AGENT_TOOL_DEFINITIONS` centraliza nombre, esquema y efecto `read`, `local_write` o `external_write`; de ahí se derivan los catálogos de OpenAI, Anthropic y Google. Antes de invocar un handler, `executeGuardedTool` vuelve a clasificar `nombre + argumentos`, combina ese resultado con el riesgo de entrada y bloquea tanto herramientas desconocidas como las no permitidas. Con riesgo `elevated` deja lecturas no restringidas y la excepción declarada `allowedOnElevatedRisk` —actualmente `save_personal_data`; con `high` o `critical`, ninguna.

Las rutas OpenAI, Anthropic, Google y OpenAI compatible asignan `occurrence` por nombre y argumentos JSON canónicos antes de iniciar el lote. Reenvían los resultados anteriores conservando orden. Los IDs nativos sirven para el protocolo y para detectar repeticiones en los adaptadores que lo soportan, pero no identifican durablemente una escritura.

```mermaid
flowchart TD
    Start["provider turn"] --> Asked{"requests tools"}
    Asked -->|no| Final["return final response"]
    Asked -->|yes below limit| Execute["assign occurrences and execute batch"]
    Execute --> Next["request next turn"]
    Next --> Asked
    Asked -->|yes at limit| Pending["return synthetic result"]
    Pending --> Close["request closing turn with tools disabled"]
    Close --> Valid{"completed without tools"}
    Valid -->|yes| Answer["return closing response"]
    Valid -->|no| LimitError["ToolRoundLimitError"]
```

*Diez rondas pueden ejecutar tools; una call pendiente recibe resultado sintético y solo queda una llamada de cierre sin tools.*

`MAX_TOOL_ROUNDS` es 10. Si aún hay calls, no se ejecutan: reciben `ROUND_LIMIT_TOOL_RESULT` y se realiza una única llamada de cierre con tools prohibidas. Un cierre que falle, quede truncado o solicite otra tool produce `ToolRoundLimitError`; no se reutiliza texto intermedio como respuesta final.

Una lectura conocida con la misma huella se ejecuta como máximo dos veces por loop; desde la ocurrencia 2 devuelve `repeated_tool_call` sin invocar el ejecutor. Las escrituras no se cortan por esta regla: las protege el ledger. `executeToolBatch` preserva el orden de salida, permite hasta cuatro lecturas conocidas consecutivas en paralelo y trata escrituras y nombres desconocidos como barreras secuenciales. Ante un fallo fatal deja de iniciar lecturas, espera las activas y propaga el primer error en orden del proveedor.

## Idempotencia, commit y reconciliación

La identidad de una escritura es un SHA-256 de versión, `executionId`, proveedor, nombre, argumentos canónicos y `occurrence`; excluye `providerCallId`. Así, una repetición remota equivalente puede unirse a una ejecución `inFlight`, devolver un commit de memoria o repetir el resultado del ledger sin ejecutar el handler. En una continuación, por contraste, la ocurrencia avanza y distingue calls iguales intencionales.

Para una escritura nueva, el coordinador consulta el dominio, persiste y relee `prepared`, y solo entonces invoca el handler. El ejecutor detallado convierte excepciones en resultados controlados: solo `markEffectCommitted` produce `committed`; una marca o error indeterminado produce `indeterminate`. Una excepción después de marcar commit sigue siendo `committed`; `no_effect` y `failed_before_commit` descartan `prepared` para permitir otro intento. Si no puede probarse el estado, se conserva o devuelve `indeterminate` y no se repite el efecto a ciegas. Esto no ofrece rollback general ni atomicidad del almacenamiento subyacente.

El ledger persistente conserva `prepared`, `committed` e `indeterminate`, verifica escritura y falla cerrado ante lectura corrupta o no disponible. Retiene hasta 256 entradas: los commits caducan a los siete días y pueden expulsarse; las no resueltas no caducan ni se expulsan para abrir espacio. Los recibos de dominio mínimos (`operationId`, `toolName`, `committedAt`) usan el mismo límite y TTL. La ausencia de un recibo solo prueba ausencia de efecto si, desde `preparedAt`, no pudo caducar ni ser expulsado.

Tras hidratar el almacenamiento, la app ejecuta una reconciliación de no resueltas una vez. Sin volver a invocar handlers, confirma y memoriza lo que reconoce el dominio, descarta una ausencia demostrada y conserva lo ambiguo como `indeterminate`, mostrando un aviso. Para Google, las continuaciones son locales y sin estado remoto: se reconstruyen desde `GoogleStep`, con `store: false` y sin `previous_interaction_id`; un turno persistido debe estar terminado y validado, con firmas de pensamiento y correspondencia completa entre calls y resultados. IDs no vacíos contradictorios o IDs de tool repetidos abortan antes de otro efecto.

## Historial de deshacer local

Las `local_write` que cambian el almacén principal añaden, en la misma actualización, una foto de los fragmentos antes y después; la memoria personal mantiene su diario en su propio almacén y lo guarda con la misma escritura. Una operación sin cambio o un reintento con el mismo `operationId` no añade otra entrada. Cada entrada pertenece a un `threadId`, dura siete días y el diario conserva como máximo 100 entradas recientes; al listarlo no se filtra por conversación, para que reiniciar la app o abrir una conversación nueva no oculte cambios previos.

Para medidas, comidas y rutinas, la reversión es optimista y todo-o-nada: solo restaura una entrada si **cada** fragmento de esos almacenes aún coincide exactamente con su foto posterior. Si el usuario u otra tool cambió cualquiera, no restaura nada. Esto permite deshacer cambios recientes no contiguos sobre datos distintos sin pisar una corrección posterior. Si una operación borró una medición con foto, el fichero ya no es recuperable: se rechaza el deshacer si era una medición que solo tenía foto; en los demás casos se restaura la medición sin `photo_uri` y se informa como foto perdida.

La memoria personal es la excepción importante a la comparación de una foto completa. Su entrada conserva la lista antes/después, pero `revertPersonalDataUndoEntry` puede deshacer solo las claves que cambió Coach cuando, para cada una, el valor actual sigue siendo exactamente el posterior. Conserva campos ajenos añadidos o editados después. Si el conjunto entero sigue igual que la foto posterior, restaura la foto anterior completa; si hay claves duplicadas o alguna clave tocada ya no coincide, devuelve conflicto y no cambia la memoria. Por tanto, el diario no es un rollback de efectos `external_write`, ni revierte una llamada ya comprometida al proveedor.

```mermaid
flowchart TD
    Select["select undo entry"] --> Personal{"personal data entry"}
    Personal -->|no| Compare["compare every store slice with after photo"]
    Compare -->|mismatch| Conflict["leave all store slices unchanged"]
    Compare -->|all match| Restore["restore before photos"]
    Personal -->|yes| Full{"whole field list equals after photo"}
    Full -->|yes| Replace["restore whole before list"]
    Full -->|no| Keys["each changed key equals after and keys are unique"]
    Keys -->|yes| Partial["restore changed keys preserve unrelated fields"]
    Keys -->|no| PersonalConflict["leave personal data unchanged"]
```

*El deshacer de memoria personal es por claves tocadas, no una restauración ciega de toda la lista.*

## Instrumentación local sin contenido sensible

La medición del loop se activa en `requestProviderToolChat` solo fuera de `fakeMode` y cuando recibe `toolLoopDiagnostics`. Envuelve cada solicitud sin modificar el payload y emite `round` y `loop_finished`. Los eventos contienen proveedor, ronda, cierre, tamaño y número de mensajes del contexto, duración, tokens si el proveedor los informa y un resumen por call; el final agrega rondas, calls, fallos, tokens, tamaño final y duración.

La atribución de una call se aplaza hasta el contexto de la solicitud siguiente: sin esa solicitud queda `unanswered`; una call sustituida al alcanzar el límite queda `not_executed`. Las métricas solo contienen números, nombres canónicos, efecto, si los argumentos pudieron parsearse, códigos fijos y conteos. No incluyen contenido de usuario o modelo, argumentos, resultados, IDs de proveedor, excepciones crudas ni nombres inventados, que se normalizan a `unknown`. Los sinks de loop y lote son de mejor esfuerzo: una excepción al emitir no altera el chat ni el lote.

La app remite estos eventos a `pushTrace`, un buffer local persistido que no sanea automáticamente `data`. Por ello, al extender eventos se debe conservar el esquema acotado y nunca introducir contenido, argumentos o resultados. No hay integración de LangSmith en este loop: las trazas locales no prueban runs, coste, entradas, salidas ni comportamiento remoto.

## Cambio seguro y pruebas focalizadas

1. Mantenga estable `executionId`, canonicalización y asignación previa de `occurrence`; no sustituya la identidad durable por un ID remoto.
2. Preserve la llamada de cierre sin tools al cambiar máximos, protocolos o streaming.
3. No aumente la concurrencia ni paralelice escrituras para reducir latencia.
4. Al añadir una tool con efectos, defina esquema, efecto, autorización sanitaria, marca de commit, recibo/reconciliación y, si es local, su foto de deshacer.
5. No añada a trazas texto, argumentos, resultados, IDs remotos ni excepciones crudas.
6. Para datos personales, pruebe tanto el conflicto de una clave tocada como la conservación de claves ajenas; no convierta el deshacer por claves en reemplazo incondicional de toda la memoria.

Ejecute desde la raíz el conjunto focalizado:

```bash
npm exec -- vitest run --config apps/mobile/vitest.config.mts apps/mobile/agent/agentPolicyRuntime.test.ts apps/mobile/agent/healthSafety.test.ts apps/mobile/agent/personalData.contract.test.ts apps/mobile/agent/providerToolClient.metrics.test.ts apps/mobile/agent/providerToolClient.roundLimit.test.ts apps/mobile/agent/providerToolLoop.test.ts apps/mobile/agent/providerToolLoop.repeatedReads.test.ts apps/mobile/agent/toolBatch.test.ts apps/mobile/agent/toolBatchDiagnostics.test.ts apps/mobile/agent/toolLoopMetrics.test.ts apps/mobile/agent/toolExecutor.test.ts apps/mobile/agent/toolOperationLedger.test.ts apps/mobile/agent/toolOperationReceipts.test.ts apps/mobile/agent/toolUndoJournal.test.ts
```

Son contratos locales con proveedores falsos; no sustituyen pruebas de disponibilidad ni observación de producción.
