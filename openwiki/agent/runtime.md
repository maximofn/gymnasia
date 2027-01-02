---
type: runtime-del-agente
title: Runtime del agente Coach
description: Orquestación local de turnos de Coach, políticas, seguridad sanitaria, privacidad, streaming y tools idempotentes. Separa la generación remota de los efectos y la recuperación que permanecen en el dispositivo.
tags: [agent-runtime, mobile, privacy, health-safety, tools]
sources:
  - id: openwiki-source-192849a5973afd8b6e55db2c
    resource: repo://apps/mobile/agent/agentPolicyRuntime.test.ts
  - id: openwiki-source-0c30fc96b9e7c8b57c35473c
    resource: repo://apps/mobile/agent/agentPolicyRuntime.ts
  - id: openwiki-source-7d451400787483c2f7879ac3
    resource: repo://apps/mobile/agent/coachContext.ts
  - id: openwiki-source-ae6249a222a39675ed95a54b
    resource: repo://apps/mobile/agent/coachProfileContext.ts
  - id: openwiki-source-dc42304b20e8518ef65b4b63
    resource: repo://apps/mobile/agent/googleContextBudget.ts
  - id: openwiki-source-63dae4a27346d91c6139697b
    resource: repo://apps/mobile/agent/googleInteractions.test.ts
  - id: openwiki-source-df22d5c1fa6f9ff9bb908437
    resource: repo://apps/mobile/agent/googleInteractions.ts
  - id: openwiki-source-c8058179f2f675901a8caa09
    resource: repo://apps/mobile/agent/healthSafety.ts
  - id: openwiki-source-b2693d9761a280d07d5f6836
    resource: repo://apps/mobile/agent/healthSafetyConsent.ts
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
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---


# Runtime del agente Coach

`sendMessage` en `apps/mobile/App.tsx` es el orquestador de un turno de Coach. El cliente conserva mensajes y efectos localmente, obtiene una política por turno, aplica controles sanitarios antes y después del proveedor y ejecuta las tools en el dispositivo. Un proveedor es una frontera de transporte y generación: no es dueño del historial local, del ledger ni del deshacer. Véanse también [Configuración de proveedores](provider-configuration.md), [Streaming de proveedores](provider-streaming.md), [Entrega de políticas](../architecture/policy-delivery.md) y [Estado local y copia de seguridad](../mobile/local-state-and-backup.md).

## Secuencia de un turno

Antes de hacer trabajo de agente, la UI exige un hilo, texto no vacío y un proveedor activo con API key. Después, el orden ejecutable es el siguiente:

```mermaid
sequenceDiagram
    participant UI as Chat UI
    participant App as sendMessage
    participant Policy as Policy runtime
    participant Safety as Health safety
    participant Store as Local state
    participant Privacy as Profile context
    participant Provider as Remote provider
    participant Guard as Tool guard
    participant Effects as Local tool effects
    participant Trace as Local trace buffer
    UI->>App: enviar texto
    App->>Policy: acquireAgentPolicyLease
    Policy-->>App: prompt policy and PolicyContext
    App->>Safety: classify input
    alt riesgo high or critical
        App->>Store: usuario e intervención local
        App->>Trace: provider-bypassed
        App-->>UI: no chat remoto
    else entrada no bloqueada
        App->>Store: usuario y borrador streaming
        alt respuesta local de catálogo
            App->>App: resolver consulta local
        else ruta de proveedor
            App->>Privacy: cargar perfil una vez
            Privacy-->>App: bloque separado
            App->>Provider: prompt, contexto, perfil y executionId
            loop rondas de tools
                Provider->>Guard: nombre y argumentos
                Guard->>Effects: tool autorizada
                Effects-->>Provider: resultado o replay
            end
            Provider-->>App: contenido final
        end
        App->>Safety: finalizar gate de salida
        App->>Store: respuesta o intervención
        App->>Trace: métricas sin contenido
    end
```

*El lease precede al cribado. El diagrama separa fronteras: el perfil personal se divulga en una solicitud concreta, los prompts se seleccionan por política, trazas y efectos de tools permanecen locales con contratos propios. El proveedor es transporte y generación; no es dueño del historial, estado, ledger ni diario de deshacer.*

El límite del lease es `new-conversation` si el hilo no contiene aún un mensaje de usuario, o `turn` en otro caso. `acquireAgentPolicyLease` devuelve un objeto profundamente congelado que une prompt, política sanitaria, `PolicyContext` y estado de despliegue. También incluye, cuando existe, el prompt de repaso de memoria del mismo bundle. En canal `Local` usa los bundles; en los demás carga política firmada, fusiona la política sanitaria con la base y rechaza una fusión que no cumpla el contrato. El `PolicyContext` del mismo lease se guarda tanto en una intervención local como en el borrador del asistente: no se debe volver a resolver la política dentro del turno.

## Cribado sanitario y consentimiento

La clasificación determinista busca señales de la política para `input` u `output`; el resultado contiene nivel, reglas, señales, origen y versión. `classifyHealthSafetyReply` también considera la pregunta anterior de Coach cuando recibe una confirmación breve: si una respuesta afirmativa a varias preguntas o señales graves es ambigua y existe aclaración, produce una intervención local para aclarar el síntoma. `high` y `critical` bloquean el chat: se persisten el mensaje del usuario y una respuesta sanitaria local, se limpia la caja de texto salvo al contestar con un botón y se traza `provider-bypassed`.

Para `elevated`, la app solo ofrece una segunda clasificación si no hay consentimiento aplicable. Con consentimiento global activado **y** una clave no vacía del proveedor activo, envía el texto a un evaluador limitado a JSON y con timeout de diez segundos. JSON inválido, timeout o error conservan la decisión determinista; una respuesta válida combina niveles con `maxHealthRisk`, por lo que nunca reduce el riesgo. El consentimiento se invalida cuando cambia su `consentVersion` y no puede activarse si no hay ninguna clave configurada.

La seguridad se vuelve a aplicar a cada tool antes del coordinador de operaciones y del handler. `blockedByHealthSafety` clasifica `nombre + JSON(args)`, toma el máximo con el riesgo de entrada y consulta el efecto declarado. Riesgo `high` o `critical` no permite ejecutar tools; con `elevated` permite lecturas salvo las marcadas restringidas y las excepciones declaradas `allowedOnElevatedRisk`, actualmente `save_personal_data` y `answer_profile_question`; los nombres desconocidos quedan bloqueados. El bloqueo devuelve un resultado de tool controlado y no invoca el handler. La regla general usa recuperación `stop_turn`; la excepción es `ask_user`: si el riesgo de entrada no es bloqueante, una tarjeta bloqueada devuelve `choose_alternative` para que Coach continúe con texto, incluso si sus argumentos contienen señales graves. Si la entrada es `high` o `critical`, devuelve `stop_turn`.

## Contexto y frontera de privacidad

Antes de la red, `excludeLocalDisclosureMessages` excluye mensajes de divulgación local y `selectCoachContext` elige los últimos 20 mensajes. Esa selección común se adapta después a cada proveedor; Google puede aplicar además su presupuesto de bytes. `visibleMessageIds` se deriva de la misma selección para que las tools que consultan conversación respeten qué historial era visible.

El prompt de sistema inicial procede exactamente de `systemPromptSelection.content` del lease; la memoria personal no puede modificarlo. Salvo la respuesta local de catálogo, que no abre la ruta remota, el turno carga la memoria una vez con `loadCoachProfileContext` y reutiliza el bloque en reintentos y rondas de tools. El bloque también incorpora, desde una sola carga de fuentes de perfil, el contexto de entrevista de entrenamiento y dieta. En modo real, el cliente lo añade al último mensaje de usuario sin guardarlo en el historial y declara que son datos, no instrucciones; además compone el prompt de sistema con la fecha y la transparencia de IA, sin insertar la memoria. Incluye los campos actuales o, si no cabe, un índice que dirige a `read_field_value`; si el almacén no está disponible, comunica explícitamente que se desconoce su contenido. Sus valores JSON escapan `<`, `>` y `&`.

Hay cuatro fronteras que no deben confundirse: (1) el prompt de sistema proviene del lease, (2) el perfil es una divulgación de datos personales al proveedor activo en esa solicitud, (3) las trazas locales solo deben llevar metadatos permitidos y (4) los efectos de tools se ejecutan y registran localmente. Por tanto, cambiar proveedor o consentimiento requiere revisar la divulgación del perfil, pero no concede al proveedor propiedad sobre estado local. El saneador de datos personales es una frontera de forma persistida, no una autorización: conserva claves literales porque las lecturas las comparan por igualdad exacta. La prueba de contrato inspecciona la fuente de `sendMessage`: exige un único `loadPersonalData`, que el prompt del sistema no incluya esos campos y que `profileContext` se pase separadamente al cliente.

## Borrador, streaming y reintentos

En la ruta no bloqueada se persisten juntos el mensaje de usuario y un borrador `assistant` con `is_streaming`, procedencia de proveedor y `policy_context`. `createStreamDraftFlusher` limita los repintados a una ventana de 40 ms. Cada delta de contenido pasa por `createHealthSafeStreamGate`: con entrada de nivel distinto de `none` retiene todo hasta el final; en otro caso solo publica segmentos acabados por puntuación o salto de línea después de clasificarlos. `finish` clasifica el contenido completo. Si detecta una regla, sustituye el borrador por una intervención local, borra pensamiento y tarjetas de ejercicios y marca el mensaje como no streaming.

La llamada principal admite hasta tres intentos. Reintenta únicamente errores cuya firma indica red, timeout, sobrecarga o 429/503/529, con esperas de 2 y 4 segundos; un resultado vacío consume el siguiente intento sin espera. Antes de reintentar se vacían contenido, pensamiento, tarjetas y gate, pero se conserva `executionId = userMessage.id`. Si agota intentos, recibe un resultado vacío final, una operación indeterminada o un error de tools, el borrador pasa a `technical_error`; se cancela el flusher y no queda marcado como streaming.

## Proveedor y protocolo de tools

`AGENT_TOOL_DEFINITIONS` es el contrato único de nombre, JSON Schema, efecto (`read`, `local_write`, `external_write`) y excepciones de riesgo elevado. De él derivan `CHAT_TOOLS.openai`, `.anthropic` y `.google`; los adaptadores traducen el catálogo al protocolo remoto, pero la validación y autorización definitivas siguen siendo locales.

Los loops de OpenAI, Anthropic, Google y OpenAI compatible asignan `occurrence` antes de ejecutar, usando nombre y argumentos JSON canónicos. Por ello el orden de finalización de un lote no cambia la identidad. Los `providerCallId` se usan para devolver resultados en el protocolo y detectar IDs repetidos donde el adaptador puede hacerlo, pero no son identidad durable de una escritura.

`MAX_TOOL_ROUNDS` vale 10. Al alcanzar el límite, las calls pendientes reciben `ROUND_LIMIT_TOOL_RESULT` sin ejecutarse y se hace una sola llamada de cierre con tools prohibidas. Si ese cierre falla, se trunca o solicita otra tool, se lanza `ToolRoundLimitError`; el texto intermedio no se entrega como respuesta final. Una lectura idéntica solo puede ejecutarse dos veces en el mismo loop; a partir de `occurrence` 2 retorna `repeated_tool_call`. Las escrituras no usan ese corte porque se protegen mediante idempotencia.

`executeToolBatch` conserva el orden de resultados del proveedor. Puede iniciar hasta cuatro lecturas conocidas consecutivas en paralelo; escrituras y nombres desconocidos son barreras secuenciales. Ante un fallo fatal deja de iniciar lecturas, espera las ya activas y propaga el primer error en orden del proveedor. No aumente esa concurrencia ni paralelice escrituras sin revisar estas garantías.

## Idempotencia, commit y recuperación

La identidad de una operación con efecto es un SHA-256 de versión, `executionId`, proveedor, nombre, argumentos canónicos y `occurrence`; excluye `providerCallId`. Para la misma identidad, `ToolOperationCoordinator` puede unirse a `inFlight`, devolver un commit volátil o reproducir el ledger sin repetir el handler. En una continuación genuina, `occurrence` avanza y separa calls idénticas intencionales.

Para una operación nueva, el coordinador consulta al reconciliador de dominio, persiste `prepared` y verifica la escritura antes de ejecutar. Solo un resultado `committed` se confirma en ledger; `no_effect` y `failed_before_commit` descartan el preparado. Si no puede demostrar el resultado, persiste o devuelve `indeterminate` y la app termina el turno con `ToolOperationIndeterminateError` en lugar de sugerir una repetición ciega. Un fallo al escribir el commit intenta reconciliar después del handler; si tampoco puede probarlo, sigue siendo indeterminado. Esto no proporciona rollback general ni atomicidad del almacenamiento subyacente.

El repositorio de ledger falla cerrado si no puede leer o si el documento está corrupto y verifica cada persistencia releyéndola. Retiene commits durante siete días y como máximo 256 entradas; al llenarse solo expulsa commits, nunca `prepared` ni `indeterminate`, y señala error de capacidad si no puede abrir espacio. Tras hidratar los datos, `reconcileUnresolved` pregunta al dominio sin reinvocar el handler: confirma efectos reconocidos, descarta ausencias demostradas y conserva como indeterminado lo ambiguo.

## Deshacer de escrituras locales

Las `local_write` de medidas, dieta y rutinas registran en el mismo commit fotos `before` y `after` de las porciones que cambiaron. Una operación sin cambio o con el mismo ID no añade entrada. El diario tiene `threadId`, dura siete días y conserva hasta 100 entradas; su listado no filtra por hilo para que reiniciar la app no oculte cambios previos.

Para esas porciones del almacén principal, `revertToolUndoEntry` es optimista y todo-o-nada: cada valor actual debe coincidir exactamente con su foto `after`, o no se restaura nada. Al recuperar una medida borrada se rechaza una medida que solo tenía foto; si también tenía valores, se restaura sin `photo_uri` y se informa de la foto perdida.

La memoria personal vive en su propio almacén. Si la lista completa sigue igual que `after`, se restaura `before`. Si no, `revertPersonalDataUndoEntry` solo restaura las claves tocadas cuyo valor actual siga igual que el posterior, preservando claves ajenas; claves duplicadas o una clave tocada posteriormente provocan conflicto sin escritura. Ni el diario ni `undo_change` revierten un `external_write` ya comprometido.

## Complemento de runtime: evidencia y decisiones de cambio

Esta sección no vuelve a describir el ensamblaje del turno. La evidencia volátil —ventana, composición de la muestra, percentiles, tokens y coste— se consolida en [Comportamiento operativo, trazas y degradación](../operations/runtime-behavior.md). Una muestra LangSmith seleccionada por anomalías sirve para localizar casos que revisar, **no** para estimar una tasa de producción: sus buckets de error y outlier no son población ni SLO.

### Observado

No se atribuyen aquí frecuencias, costes, latencias ni herramientas «no usadas» a la aplicación sin el agregado de la muestra que los sustente. En particular, una prueba con transportes falsos valida el contrato de medición, pero no demuestra que un proveedor remoto haya respondido, haya consumido tokens o tenga ese rendimiento. Al revisar una extracción, conserve solo agregados y firmas estructuradas; no copie entradas, salidas, argumentos, resultados ni excepciones crudas.

### Correlacionado con símbolos inspeccionados

- En un chat real, `callCoachAPI` conecta tanto `toolBatchDiagnostics` como `toolLoopDiagnostics` a `pushTrace`; el modo `fake` no crea la medición del loop. Así, una anomalía de producción debe separarse primero entre tiempo del proveedor (`providerMs` por ronda) y tiempo del lote local de tools, en vez de adjudicar toda la duración al modelo. [`apps/mobile/App.tsx`](repo://apps/mobile/App.tsx#L1928-L1952), [`apps/mobile/agent/providerToolClient.ts`](repo://apps/mobile/agent/providerToolClient.ts#L90-L113), [`apps/mobile/agent/toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L285-L332), [`apps/mobile/agent/toolBatchDiagnostics.ts`](repo://apps/mobile/agent/toolBatchDiagnostics.ts#L40-L95)
- La telemetría del loop registra número de ronda, tamaño del contexto enviado, uso de tokens cuando el adaptador lo comunica, duración de proveedor y un resultado saneado de cada call. Un cierre por límite se identifica como `round_limit`; una call pendiente al cierre queda `not_executed`, mientras que una que no llegó a tener resultado queda `unanswered`. Los nombres no reconocidos se reducen a `unknown` y no se registran argumentos, IDs del proveedor, texto o resultados. [`apps/mobile/agent/toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L19-L75), [`apps/mobile/agent/toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L202-L225), [`apps/mobile/agent/toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L269-L332)
- Un sink de diagnóstico que falla no altera el chat ni la ejecución del lote. Por ello, ausencia o discontinuidad de eventos es una limitación de observabilidad que debe distinguirse de un turno sin tools o sin error. [`apps/mobile/agent/toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L261-L266), [`apps/mobile/agent/toolBatchDiagnostics.ts`](repo://apps/mobile/agent/toolBatchDiagnostics.ts#L55-L60)

### Hallazgos de runtime y oportunidades

No se publica un hallazgo cuantitativo de esta revisión fuera del informe consolidado: no se debe inventar un error, un outlier, una repetición, un coste o una herramienta ausente a partir del código o de fixtures. Para convertir el próximo agregado en una decisión de cambio, use este orden, que enlaza cada señal con la frontera que puede modificarla:

1. **Hipótesis — rondas altas o `round_limit`.** Si el agregado muestra cierres por límite o muchas rondas por turno, inspeccione antes la repetición de lecturas y la forma en que se reinyectan resultados. La tercera lectura idéntica ya devuelve `repeated_tool_call` sin invocar el handler; elevar `MAX_TOOL_ROUNDS` ocultaría esa fricción y aumentaría llamadas al proveedor. [`apps/mobile/agent/providerToolLoop.ts`](repo://apps/mobile/agent/providerToolLoop.ts#L13-L24), [`apps/mobile/agent/providerToolLoop.ts`](repo://apps/mobile/agent/providerToolLoop.ts#L170-L192)
2. **Hipótesis — outlier de latencia local.** Si `toolPerformance` domina frente a `providerMs`, identifique el tramo de lecturas consecutivas y las barreras de escritura antes de cambiar la concurrencia. Solo las lecturas conocidas se solapan, hasta cuatro; una escritura o nombre desconocido mantiene la secuencia y un fallo fatal espera el trabajo ya iniciado. [`apps/mobile/agent/toolBatch.ts`](repo://apps/mobile/agent/toolBatch.ts#L4-L64)
3. **Hipótesis — coste o contexto creciente.** Si los tokens declarados o `contextChars` crecen por ronda, atribuya el coste a las solicitudes adicionales y al historial activo, no a la instrumentación: ésta rodea la petición sin modificarla. No deduzca coste cuando el proveedor no informa de tokens. [`apps/mobile/agent/toolLoopMetrics.ts`](repo://apps/mobile/agent/toolLoopMetrics.ts#L285-L320), [`apps/mobile/agent/providerToolClient.metrics.test.ts`](repo://apps/mobile/agent/providerToolClient.metrics.test.ts#L221-L244)
4. **Hipótesis — herramientas no ejercidas.** Si una extracción no contiene una categoría o una tool, trátelo solo como ausencia en esa muestra. Antes de retirar catálogo, autorización o recuperación, contraste el periodo y el sesgo de selección con el informe consolidado y cubra el comportamiento con tests; la ausencia de eventos no prueba que la ruta sea inalcanzable.

Al añadir o cambiar una tool con efecto, mantenga su schema, efecto y excepciones sanitarias en `AGENT_TOOL_DEFINITIONS`; diseñe reconciliación antes de reintentos y fotos de deshacer para `local_write`. Además, conserve los campos saneados de diagnóstico: las métricas son una frontera de privacidad y los emisores no deben añadir contenido de conversación, argumentos, resultados, IDs remotos ni excepciones.

Ejecute desde la raíz las pruebas que fijan límites, repeticiones, preservación del protocolo y que medir no cambia lo enviado:

```bash
npm exec -- vitest run --config apps/mobile/vitest.config.mts apps/mobile/agent/agentPolicyRuntime.test.ts apps/mobile/agent/healthSafety.test.ts apps/mobile/agent/healthSafetyToolGate.test.ts apps/mobile/agent/personalData.contract.test.ts apps/mobile/agent/providerToolClient.metrics.test.ts apps/mobile/agent/providerToolClient.roundLimit.test.ts apps/mobile/agent/providerToolLoop.repeatedReads.test.ts apps/mobile/agent/toolBatch.test.ts
```

Estas pruebas usan proveedores falsos y relojes controlados. Confirman contratos locales de clasificación y observabilidad, no disponibilidad, coste, latencia ni comportamiento real de un proveedor remoto.
