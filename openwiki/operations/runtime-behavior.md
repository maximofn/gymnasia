---
type: guía operativa
title: Comportamiento runtime y oportunidades
description: Cómo interpretar el diagnóstico local y la instrumentación privada del bucle de tools sin convertir una muestra de trazas en una métrica de flota. Documenta límites, degradación y cambios seguros en el runtime móvil.
tags: [runtime, observability, mobile, privacy, providers, storage]
sources:
  - id: openwiki-source-dc42304b20e8518ef65b4b63
    resource: repo://apps/mobile/agent/googleContextBudget.ts
  - id: openwiki-source-63dae4a27346d91c6139697b
    resource: repo://apps/mobile/agent/googleInteractions.test.ts
  - id: openwiki-source-f310c5fb576ae69a7753918c
    resource: repo://apps/mobile/agent/googleStreamTransport.ts
  - id: openwiki-source-d663aad02875819980c54be4
    resource: repo://apps/mobile/agent/providerPresentation.ts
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
  - id: openwiki-source-e5f74ffc1b3b8c00fd4c6086
    resource: repo://apps/mobile/agent/providerVerification.test.ts
  - id: openwiki-source-c80e54251b903682e229caf2
    resource: repo://apps/mobile/agent/providerVerification.ts
  - id: openwiki-source-97bc7dbbc5ffa999736b654f
    resource: repo://apps/mobile/agent/toolLoopMetrics.ts
  - id: openwiki-source-929e8e1df23628a3f3848ff8
    resource: repo://apps/mobile/App.tsx
  - id: openwiki-source-f4cb42639b722f40aa5d0429
    resource: repo://apps/mobile/controllers/settingsController.ts
  - id: openwiki-source-7a047b00a95eb325eb147887
    resource: repo://apps/mobile/environment.ts
  - id: openwiki-source-27a8b5e6b4a4ada3c2dd8308
    resource: repo://apps/mobile/platform/alertSound.test.ts
  - id: openwiki-source-24f6532ac4ba8d7b256b82fb
    resource: repo://apps/mobile/platform/alertSound.ts
  - id: openwiki-source-f0c30949361dd30d241675c9
    resource: repo://apps/mobile/platform/index.ts
  - id: openwiki-source-aaea1399d87505bae662f853
    resource: repo://apps/mobile/platform/network.ts
  - id: openwiki-source-f79d8817053cc5b678005d76
    resource: repo://apps/mobile/platform/trace.test.ts
  - id: openwiki-source-1d477406340582311e84da48
    resource: repo://apps/mobile/runtimeEnvironment.ts
  - id: openwiki-source-b07bed6982772a253ff77116
    resource: repo://apps/mobile/storage/storageUsage.ts
  - id: openwiki-source-1d0198c38ac34ff97dd54fc0
    resource: repo://apps/mobile/trace.ts
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Comportamiento runtime y oportunidades

Esta página es el complemento operativo de [Runtime del agente](../agent/runtime.md) y [Transporte, streaming y bucles de proveedores](../agent/provider-streaming.md). Distingue lo que puede observarse en el dispositivo de una señal de proveedor y de una extracción de LangSmith. La aplicación sigue siendo local-first: una traza, un puerto de red o un badge de proveedor no prueban conectividad, disponibilidad, coste ni éxito futuro de un servicio remoto. Para la composición de capacidades, véanse [Arquitectura local-first](../architecture/overview.md) y [Shell y navegación móvil](../mobile/application-shell.md).

> **Límite de la evidencia de runs.** La extracción de LangSmith es una muestra seleccionada por anomalías. Sus errores, outliers, herramientas ausentes y buckets no son tasas de flota ni SLO. Esta wiki pública no reproduce inputs, outputs, argumentos, resultados ni excepciones crudas. Las medianas de la muestra, cuando existan en el informe privado, solo sirven como referencia de operación normal para priorizar un outlier; no como promesa de rendimiento.

En esta revisión no hay herramientas disponibles para leer los datos ya extraídos de LangSmith. Se conservan los hallazgos anteriores, sin volver a ingerir datos ni atribuir cifras o herramientas ejercidas a runs concretos. [`openwiki/.langsmith.json`](repo://openwiki/.langsmith.json) configura proyectos y endpoint, pero no contiene resultados de trazas.

## Qué instrumenta el runtime

En un chat real, `callCoachAPI` conecta los diagnósticos del lote y del loop a `pushTrace` con las etiquetas `toolPerformance` y `toolLoop`. `requestProviderToolChat` crea la medición únicamente fuera de `fakeMode` y cuando recibe ese diagnóstico. Por ello, una traza de loop describe el camino BYOK medido; su ausencia no acredita que no hubiera chat, tools o fallo. El sumidero está aislado: si falla, el turno continúa.

```mermaid
sequenceDiagram
    participant App as App runtime
    participant Client as Provider client
    participant Provider as Provider API
    participant Tools as Local tool batch
    participant Trace as Local traces
    App->>Client: messages and diagnostics
    Client->>Provider: request for a round
    Provider-->>Client: turn and optional usage
    Client->>Tools: execute requested tools
    Tools-->>Client: ordered results
    Client->>Trace: toolLoop round or loop_finished
    Tools->>Trace: toolPerformance event
    Client->>Provider: continuation or closing request
```

*La instrumentación rodea solicitudes y lotes ya existentes; no cambia el contexto ni el resultado enviado al proveedor.*

Cada evento de `toolLoop` por vuelta contiene el proveedor, número de vuelta, si es la llamada de cierre, tamaño y número de mensajes del contexto, `providerMs`, tokens de entrada/salida cuando el adaptador los comunica y el resultado normalizado de cada call. El evento final suma vueltas, calls, fallos, tokens disponibles, contexto final y duración. Los tokens de `custom_openai` pueden quedar en `null`; no deben convertirse en cero ni en coste. La privacidad es parte del contrato: no se incluyen texto de conversación, argumentos, resultados, IDs del proveedor ni nombres inventados; estos últimos se reducen a `unknown`. [`toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L5-L16) [`toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L44-L81) [`toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L202-L225)

La clasificación de una call también importa al investigar un run: `not_executed` identifica una call pendiente cuando se alcanzó el cierre, mientras que `unanswered` significa que el loop terminó antes de correlacionar un resultado. `error` cuenta errores estructurados saneados, no excepciones remotas crudas. [`toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L202-L225) [`toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L269-L332)

## Lectura de una extracción: Observado, correlacionado e hipótesis

### Observado

La muestra disponible debe leerse como un inventario de casos a revisar. Agregue por proveedor y herramienta las calls, `providerMs`, tokens **solo cuando estén declarados**, resultado y repeticiones, sin copiar contenido de runs. Priorice errores, `round_limit`, `not_executed`, `unanswered` y valores alejados de la mediana baseline del informe privado. Una categoría sin eventos solo está ausente de esa muestra.

No se atribuye aquí una cifra, coste, latencia o tasa a la aplicación: las pruebas usan proveedores falsos y fijan la forma de la medición, no el comportamiento de una API externa. En particular, medir no modifica los cuerpos enviados y la conversación activa no se acorta durante el loop. [`providerToolClient.metrics.test.ts`](repo://apps/mobile/agent/providerToolClient.metrics.test.ts#L221-L244) [`providerToolClient.metrics.test.ts`](repo://apps/mobile/agent/providerToolClient.metrics.test.ts#L276-L297)

### Correlacionado con código inspeccionado

- `providerMs` mide el intervalo de una petición al proveedor visto por el dispositivo; `durationMs` es la duración del loop. El tiempo de `toolPerformance` corresponde al lote local y debe compararse por separado antes de responsabilizar al modelo. [`App.tsx`](repo://apps/mobile/App.tsx#L1928-L1952) [`toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L285-L332)
- El loop permite diez rondas de tools. Si aún hay calls pendientes, no las ejecuta: inserta un resultado sintético y hace una única llamada de cierre con tools prohibidas. Un cierre fallido, truncado o que vuelve a pedir tools termina en `ToolRoundLimitError`, no en una respuesta intermedia presentada como final. [`providerToolLoop.ts`](repo://apps/mobile/agent/providerToolLoop.ts#L13-L18) [`providerToolLoop.ts`](repo://apps/mobile/agent/providerToolLoop.ts#L237-L312) [`providerToolClient.roundLimit.test.ts`](repo://apps/mobile/agent/providerToolClient.roundLimit.test.ts#L230-L247)
- Una lectura con el mismo nombre y argumentos canónicos se ejecuta como máximo dos veces por loop; desde la tercera, el modelo recibe `repeated_tool_call` sin invocar el handler. Las escrituras no usan ese corte porque dependen de la protección de idempotencia. [`providerToolLoop.ts`](repo://apps/mobile/agent/providerToolLoop.ts#L13-L24) [`providerToolLoop.ts`](repo://apps/mobile/agent/providerToolLoop.ts#L170-L192) [`providerToolLoop.repeatedReads.test.ts`](repo://apps/mobile/agent/providerToolLoop.repeatedReads.test.ts#L48-L72)

### Hipótesis de trabajo

Una latencia alta de proveedor, un incremento de tokens o una repetición observada no prueba por sí solo una causa: puede intervenir el proveedor, red, tamaño del contexto, continuación, lote local o una señal diagnóstica incompleta. Úsese la correlación anterior para formular y verificar una hipótesis, no para diagnosticar desde el bucket.

## Hallazgos y oportunidades de runtime

1. **Prioridad alta — loops que llegan a `round_limit` o repiten lecturas.** Si el agregado muestra estos casos, inspeccione primero la huella de la tool y cómo el proveedor consume los resultados previos. Subir `MAX_TOOL_ROUNDS` aumenta solicitudes al proveedor y oculta el síntoma; no desbloquea la tercera lectura idéntica. Mantenga el cierre sin tools y pruebe los cuatro protocolos al cambiar este control. [Runtime del agente](../agent/runtime.md) describe la identidad e idempotencia que protegen las escrituras.
2. **Prioridad alta — outlier de duración.** Compare `providerMs` por vuelta con el tramo `toolPerformance` antes de cambiar timeout, modelo o concurrencia. La medición no altera la petición, pero tampoco separa DNS, cola remota y generación dentro de `providerMs`; un token ausente tampoco es una estimación de coste. Consulte [Streaming de proveedores](../agent/provider-streaming.md) antes de tocar transporte o fallback.
3. **Prioridad alta — timeout y recuperación de Google.** En `requestGoogleInteraction`, web usa fetch y nativo XHR; ambas rutas fijan 120 segundos por solicitud. En nativo solo se reintenta con XHR bufferizado si hay el error de conexión específico antes de emitir contenido o pensamiento visible; un timeout, otro error o un delta visible no activa ese fallback. El reintento es otra generación, no una continuación: preserve esa frontera para evitar duplicar contenido visible y no trate los 120 segundos como límite del loop completo. La regresión de fallback usa XHR simulado, no demuestra recuperación en producción. [`googleStreamTransport.ts`](repo://apps/mobile/agent/googleStreamTransport.ts#L28-L80) [`googleStreamTransport.ts`](repo://apps/mobile/agent/googleStreamTransport.ts#L83-L108) [`googleStreamTransport.ts`](repo://apps/mobile/agent/googleStreamTransport.ts#L179-L209) [`googleStreamTransport.ts`](repo://apps/mobile/agent/googleStreamTransport.ts#L246-L259) [`googleInteractions.test.ts`](repo://apps/mobile/agent/googleInteractions.test.ts#L534-L559)
4. **Prioridad media — cobertura aparente de tools.** Una herramienta que no aparece en la extracción no es candidata a borrado. Confirme ventana y sesgo, y preserve definición, autorización, recuperación y tests hasta disponer de evidencia representativa. Del mismo modo, una discontinuidad de trazas puede ser un sumidero que falló, no una ejecución sin calls.
5. **Prioridad media — contexto Google rechazado o reducido.** `prepareGoogleInteractionRequest` limita por defecto a diez intercambios, 512 KiB sin imágenes y 19.000.000 bytes de petición; elimina imágenes antiguas y descarta intercambios anteriores completos antes de rechazar el intercambio imprescindible que no cabe. Compare los motivos y tamaños saneados del informe de contexto antes de ampliar límites; no confunda esta selección de historial con la pérdida de resultados de tools del intercambio activo. [`googleContextBudget.ts`](repo://apps/mobile/agent/googleContextBudget.ts#L21-L26) [`googleContextBudget.ts`](repo://apps/mobile/agent/googleContextBudget.ts#L186-L243) [`googleContextBudget.ts`](repo://apps/mobile/agent/googleContextBudget.ts#L245-L277)
6. **Prioridad media — audio de avisos.** Un problema de descanso que parezca un fallo de notificación puede ser reproducción local: el puerto conserva un único reproductor, libera listener, pausa, elimina y libera al finalizar, al expirar 15 segundos o al detenerse; si no terminó, desactiva el audio para soltar el foco. No reutilice jugadores ni elimine la limpieza al cambiar avisos. Las pruebas son dobles y no acreditan éxito de audio en hardware. [`alertSound.ts`](repo://apps/mobile/platform/alertSound.ts#L26-L33) [`alertSound.ts`](repo://apps/mobile/platform/alertSound.ts#L43-L103) [`alertSound.test.ts`](repo://apps/mobile/platform/alertSound.test.ts#L52-L109)

## Diagnóstico local y degradación

`trace.ts` conserva como máximo 1.000 entradas en memoria y en `AsyncStorage`, en el ámbito del entorno activo. Carga antes de añadir, persiste y registra en consola en modo de mejor esfuerzo. El volcado incluye metadatos de versión, build, entorno y política, pero serializa `data` de cada entrada: no es un saneador. No añada conversaciones, claves, tokens o datos personales a `pushTrace`, pues también pueden acabar en `adb logcat` o logs de Expo. [`trace.ts`](repo://apps/mobile/trace.ts#L15-L20) [`trace.ts`](repo://apps/mobile/trace.ts#L35-L87) [`trace.ts`](repo://apps/mobile/trace.ts#L111-L133)

La versión/build nativa procede de `expo-application`; en web y Expo Go el build se marca como no disponible, evitando atribuir a Gymnasia el build del host. Un historial persistido puede contener varios arranques y versiones. El estado «Conectado» de un proveedor, en cambio, es el último resultado de verificación y no garantiza salud continua, cuota, modelo o una conversación posterior. [`trace.ts`](repo://apps/mobile/trace.ts#L22-L33) [`trace.ts`](repo://apps/mobile/trace.ts#L99-L103)

| Situación | Comportamiento comprobado | No permite concluir |
| --- | --- | --- |
| Falla lectura o persistencia de trazas | Se ignora el fallo y continúa el flujo principal. | Que el historial sea completo. |
| No hay tokens en el evento | El campo queda `null`. | Cero tokens, coste cero o ausencia de petición. |
| `fakeMode` | No se crea medición del loop. | Red, autenticación o rendimiento BYOK. |
| El aviso no termina | Tras 15 s se libera el reproductor y se intenta soltar el foco. | Que el sonido se oyera en el dispositivo. |

La composición de plataforma usa IndexedDB para artefactos de catálogo en web y archivos privados en nativo; el puerto de red es un passthrough de `fetch`. Su disponibilidad como dependencia no acredita red, DNS, TLS o destino remoto. [`platform/index.ts`](repo://apps/mobile/platform/index.ts#L30-L67) [`network.ts`](repo://apps/mobile/platform/network.ts#L1-L7)

## Entorno, almacenamiento y verificación puntual

El runtime valida al cargar una variante completa de `expoConfig.extra`: entorno, canal de política, namespace, modo de proveedor, candidato y SHA-256 deben corresponder a una configuración coherente; una combinación parcial o híbrida falla. Producción conserva sus claves de almacenamiento, mientras desarrollo y staging las aíslan con prefijos. Esta partición no cifra datos ni reemplaza `SecureStore`. [`environment.ts`](repo://apps/mobile/environment.ts#L1-L22) [`environment.ts`](repo://apps/mobile/environment.ts#L83-L142) [`runtimeEnvironment.ts`](repo://apps/mobile/runtimeEnvironment.ts#L11-L26)

La medición de almacenamiento es bajo demanda y parcial: lee secuencialmente claves conocidas del namespace activo, aplica un límite de tiempo por lectura y excluye sin abrir configuraciones de proveedor, almacenes heredados y cuarentenas. Las claves desconocidas se contabilizan sin leerlas. Fallos se representan como contadores o campos no disponibles; el informe copiable no expone valores, nombres de clave, rutas ni errores, y sus fuentes separadas no forman una instantánea ni indican cuota libre del dispositivo. [`storageUsage.ts`](repo://apps/mobile/storage/storageUsage.ts#L40-L62) [`storageUsage.ts`](repo://apps/mobile/storage/storageUsage.ts#L146-L257)

La verificación de proveedor es puntual. Sin API key devuelve advertencia; en `fake` confirma el fixture local sin red. Con configuración real consulta el endpoint del proveedor y traduce la respuesta a `success`, `warning` o `error`: para Anthropic, un 404 puede significar key válida y modelo ausente; para `custom_openai`, la falta de `/models` deja continuar con advertencia y modelo manual. El estado visual representa ese último resultado local —«Conectado», «Atención», «Error», «Sin verificar» o «No conectado»— y nunca salud continua, capacidad, saldo, coste ni éxito de una conversación posterior. [`providerVerification.ts`](repo://apps/mobile/agent/providerVerification.ts#L66-L95) [`providerVerification.ts`](repo://apps/mobile/agent/providerVerification.ts#L143-L206) [`providerPresentation.ts`](repo://apps/mobile/agent/providerPresentation.ts#L83-L98)

## Cambio y validación seguros

- Mantenga los eventos del loop como frontera de privacidad: solo contadores, nombres canónicos y códigos fijos. Si necesita más diagnóstico, agregue una dimensión saneada, no payloads.
- Para una anomalía, conserve el agregado autorizado, proveedor, outcome, número de vuelta y comparación con baseline; revise después código y tests de la frontera implicada. No archive ni pegue un run completo en un issue público.
- No cambie límites de rounds, deduplicación de lecturas o semántica del cierre aislando un proveedor: los tests fijan el contrato de OpenAI, Anthropic, Google y `custom_openai`.
- Al modificar audio, pruebe sustitución durante preparación, `stop`, timeout, excepción y desmontaje del shell. La implementación se inyecta mediante `APP_PLATFORM_SERVICES`; no disperse APIs de `expo-audio` fuera del puerto.

```bash
npm exec -- vitest run --config apps/mobile/vitest.config.mts apps/mobile/agent/providerToolClient.metrics.test.ts apps/mobile/agent/providerToolClient.roundLimit.test.ts apps/mobile/agent/providerToolLoop.repeatedReads.test.ts apps/mobile/platform/alertSound.test.ts
```

Estas pruebas validan contratos locales, privacidad de las métricas, límites y limpieza. No prueban disponibilidad de proveedores, coste, red ni salida audible en hardware.
