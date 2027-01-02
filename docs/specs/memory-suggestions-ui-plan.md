# Plan: mostrar y resolver las sugerencias de memoria

Plan de implementación de GYM-301 (ticket para mostrar y resolver las
sugerencias de memoria en el chat y en Ajustes → Memoria), último paso de
GYM-289 (ticket para consolidar la memoria de Coach proponiendo cambios que
aprueba el usuario).

Se apoya en GYM-299 (ticket para guardar las sugerencias de memoria y la fecha de
fin de los hechos puntuales) y en GYM-300 (ticket para repasar las conversaciones
con el proveedor para proponer cambios en la memoria), ambos terminados.

## Punto de partida (28 de diciembre de 2026)

- `agent/memorySuggestionService.ts` ya propone, acepta, rechaza y caduca, pero
  `App.tsx` solo usa `propose`. `accept`, `reject`, `expireStale` y `pending` no
  los llama nadie.
- `components/ChatQuestionCard.tsx` ya pinta preguntas con botones y admite un
  `origin`, pero contestar siempre llama a `sendMessage`, es decir, al proveedor.
- Aceptar ya apunta una entrada de deshacer, válida 7 días. Hoy solo la usa la
  tool `undo_change` de Coach; no hay botón.
- La bandeja no avisa a la interfaz cuando cambia (`memorySuggestionRepository`
  no tiene `subscribe`).

## Decisiones

### Aprobadas por el mantenedor

Del 20 de diciembre de 2026 (ticket):

1. La pregunta sale en la conversación abierta y solo si está libre.
2. El texto libre es un mensaje normal a Coach y resuelve la sugerencia como
   «contestada con texto», sin cambiar la memoria por sí solo.

Del 28 de diciembre de 2026:

3. «Es algo crónico» convierte el dato en rasgo estable **solo** porque el usuario
   pulsa ese botón. El repaso sigue sin poder proponerlo.
4. Pulsar un botón aplica el cambio y muestra una confirmación con «Deshacer»,
   **sin llamar a la IA**.

Propuestas en este plan y confirmadas también el 28 de diciembre de 2026:

5. **Frecuencia:** como mucho una sugerencia en el chat cada vez que se abre la
   app. Cada sugerencia se pregunta en el chat una sola vez; el resto se resuelve
   en Ajustes.
6. **Cerrar con la ✕** no rechaza: la sugerencia sigue pendiente en Ajustes y no
   vuelve a salir en el chat.
7. **Comida y cuerpo:** «Es algo crónico» no se ofrece si el dato habla de comida,
   peso o imagen corporal. Se decide con una lista local de palabras. Evita invitar
   a convertir «me salté la cena» en un rasgo, algo que GYM-289 prohíbe. La lista
   puede fallar; el usuario siempre puede cambiar el tipo a mano en Ajustes.
8. **Deshacer no reabre la sugerencia:** el dato vuelve a como estaba y no se
   vuelve a preguntar lo mismo.

## Qué verá el usuario

| Sugerencia | Pregunta | Botones y efecto |
|---|---|---|
| Marcar como pasado | Tengo apuntado: «…» (10 sep). ¿Sigue siendo así? | *Ya no* → acepta · *Sigue igual* → rechaza · *Es algo crónico* → rasgo estable |
| Añadir | ¿Quieres que recuerde esto? «…» | *Sí, recuérdalo* → acepta · *No* → rechaza |
| Corregir | Tengo apuntado «…». ¿Lo cambio por «…»? | *Sí, cámbialo* → acepta · *Déjalo como está* → rechaza |
| Juntar duplicados | Tengo apuntado lo mismo varias veces. ¿Lo junto en «…»? | *Sí, júntalo* → acepta · *Déjalo como está* → rechaza |

- Todas admiten texto libre. Se usa «Ya no» y no «Ya no me duele» porque un hecho
  puntual no siempre es un dolor.
- Rebajar un rasgo estable a hecho puntual es una corrección sin texto nuevo:
  necesita su propia frase («¿Fue algo puntual del …?»).
- Las preguntas tienen un límite de 200 caracteres: el dato se recorta en el chat y
  se ve entero en Ajustes.

## Reparto en dos PR

Cada una deja la app utilizable. Las dos tocan `apps/mobile/**`: cada fusión
compila Android y publica en Google Play, así que necesita confirmación.

### PR 1: resolver desde Ajustes → Memoria

1. **Almacén** (`agent/memorySuggestions.ts`, `memorySuggestionRepository.ts`)
   - Estado resuelto nuevo `answered`. Sube el formato a la versión 2, que lee la 1
     sin pérdida; una bandeja ilegible sigue sin tocarse.
   - `subscribe`, igual que en el repositorio de la memoria.
2. **Servicio** (`memorySuggestionService.ts`, `personalData.ts`)
   - `acceptAsStable(id, surface)`: solo para `mark_past`. Repite las
     comprobaciones de `accept`, conserva el texto y quita las fechas de hecho
     puntual. Es una operación interna que **no** entra en
     `MEMORY_SUGGESTION_TYPES`, de modo que el modelo no puede pedirla.
   - `settleAsAnswered(id)`: resuelve sin tocar la memoria.
   - Deshacer reutiliza `applyPersonalDataUndo` con `memorySuggestionOperationId`.
3. **Textos** (`agent/memorySuggestionPresentation.ts`, nuevo y sin React)
   - Antes y después, pregunta, botones y la acción de cada botón. Lo comparten
     Ajustes y el chat.
4. **Ajustes** (`controllers/settingsController.ts`,
   `components/MemorySuggestionList.tsx` nuevo, `screens/SettingsScreen.tsx`)
   - Sección «Sugerencias de Coach» encima de los datos guardados: antes y después,
     conversación, fecha, frase citada y botones.
   - «Aplicadas hace poco» con «Deshacer», a partir del historial de 7 días. Si el
     dato cambió después, se explica y no se toca nada.
   - Al abrir la pestaña se llama a `expireStale`, para no enseñar caducadas.
   - Con la memoria dañada no se muestra la sección. Sin sugerencias, tampoco.
5. **`App.tsx`**: una única instancia del servicio para el repaso, Ajustes y el
   chat. La cola que evita dobles escrituras vive dentro de cada instancia.

### PR 2: preguntar en el chat

1. **Cuándo preguntar** (`agent/memorySuggestionChat.ts`, nuevo y sin React)
   - Conversación libre: sin pregunta pendiente (`hasPendingQuestion`), sin
     respuesta en curso, sin un mensaje del usuario por responder, con el cuadro de
     texto vacío y sin que lo último sea un error o un aviso sanitario.
   - Se comprueba al entrar en el chat, al volver a la app y al terminar un repaso.
     No justo después de cada respuesta de Coach, para no cortar la conversación.
   - Justo antes de insertar se vuelve a comprobar todo sobre el estado actual.
2. **El mensaje insertado**
   - Mensaje de Coach con `question`, `origin: "consolidation:<id>"` y **texto
     vacío**. Sin texto, `recoverableMessages` lo excluye: la pregunta no provoca
     otro repaso, no aparece en las búsquedas y no se puede denunciar como
     respuesta de la IA.
   - `ChatScreen` no debe pintar la burbuja vacía, solo la tarjeta.
3. **Contestar** (`answerQuestion` en `App.tsx`)
   - Botón de una sugerencia: aplica la acción, sin `sendMessage`. Como el formato
     exige un `message_id`, se guarda el del propio mensaje de la pregunta.
   - Texto libre: `sendMessage` como hoy y, cuando el mensaje entra en la
     conversación, `settleAsAnswered`. Sin proveedor configurado, sigue pendiente.
   - Las preguntas que hace el modelo no cambian.
   - La tarjeta muestra el resultado y «Deshacer» mientras sea posible.
4. **Sincronización**
   - Manda la bandeja. Primero se resuelve la sugerencia y después se actualiza la
     tarjeta.
   - Una función idempotente repara diferencias al arrancar y tras cada cambio:
     tarjeta abierta con sugerencia resuelta, caducada o inexistente → cerrada;
     tarjeta contestada con texto y sugerencia pendiente → resuelta.
   - Cubre también cortes a medias, importar una copia y borrar la memoria.
5. **Lo que lee Coach** (`questionContextNote`)
   - Con origen `consolidation:` la nota dice que la pregunta la lanzó la app sobre
     un dato guardado y si el cambio se aplicó, se rechazó o se deshizo.
   - Está en el código, no en `prompts/`: no requiere firmar una política nueva. Si
     al probar hiciera falta tocar `prompts/`, se para y se pide aprobación.

## Privacidad

No hay destinos ni claves de almacenamiento nuevos, pero sí cambia una afirmación:
el inventario dice que de una sugerencia resuelta no queda texto, y desde la PR 2
la pregunta permanece en la conversación, viaja al proveedor con el historial y
entra en las copias. Hay que actualizar `scripts/data-inventory/inventory.json`,
recorrer `docs/legal/privacy-change-checklist.md` y revisar si la política
publicada necesita decirlo. Si cambia, hay que desplegar `gymnasia-web` a mano.

## Pruebas

- [ ] **Unitarias:** acción de cada botón por tipo; textos dentro de los límites;
  conversación libre, condición a condición; `acceptAsStable` solo con
  `mark_past`; exclusión de comida y cuerpo; resolución cruzada; deshacer correcto,
  caducado y con conflicto.
- [ ] **E2E** (`npm run test:memory-suggestions:e2e`, nueva, con sugerencias
  sembradas): contestar una en el chat y otra en Ajustes, deshacer una, recargar y
  comprobar memoria, tarjeta y lista; pulsar un botón no genera peticiones; con
  Coach respondiendo no aparece la pregunta.
- [ ] **Integración con proveedor falso:** el texto libre llega a Coach con la nota
  y no aplica cambios; un texto frenado por el filtro sanitario no sale del
  dispositivo tampoco dentro de la nota.
- [ ] **Contrato:** bandeja de versión 1 leída por la 2; pregunta con origen
  `consolidation:<id>` igual tras reiniciar y tras importar una copia; caducadas
  fuera de Ajustes; `check:data-inventory`, `check:legal` y
  `check:mobile-boundaries`.
- [ ] **Regresión:** nunca dos preguntas pendientes; insertar la pregunta no lanza
  otro repaso; las preguntas del modelo siguen llegando al proveedor.
- [ ] **Propiedades (`fast-check`):** ante cualquier secuencia de respuestas,
  cierres, reinicios y deshacer en ambos sitios, cada sugerencia se resuelve como
  mucho una vez y la memoria solo cambia en las aceptadas.

Además: `npm test`, comprobación de tipos y `test:memory-review:e2e` en ambas PR;
`test:agent:e2e` en la segunda. QA manual en <https://gymnasia.maximofn.com/> y en el
OnePlus 5 (reinicio completo y teclado con la tarjeta abierta). Capturas en las PR,
contrastadas con `docs/design/Gimnasia Design System.png`.

## Riesgos

| Riesgo | Respuesta |
|---|---|
| Dos escrituras a la vez desde el chat y Ajustes | Una sola instancia del servicio y recibo por sugerencia |
| La app se cierra entre resolver y actualizar la tarjeta | Reparación al arrancar, con la bandeja como referencia |
| Las preguntas cansan | Una por apertura y una sola vez cada una |
| `App.tsx` sigue creciendo | La lógica va en módulos nuevos; `App.tsx` solo conecta |

## Cierre

1. Fusionar la PR 1 y comprobar la publicación; después, la PR 2.
2. Marcar el plan de pruebas y cerrar GYM-301 con `linear.py close` y evidencias.
3. Revisar los criterios de GYM-289 y, si se cumplen, cerrarlo también.
4. Sincronizar el tablero.
