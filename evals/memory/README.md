# Evals de memoria de Coach

Miden si Coach **usa bien** lo que recuerda del usuario. No basta con que las tools
de memoria funcionen: también importa que las use en el momento adecuado. Es la
línea base de GYM-50 (épica para evolucionar la memoria del agente): cada mejora
de la épica se compara con estos números. Ticket: GYM-286 (ticket para medir cómo
usa Coach la memoria, antes y después de cada cambio).

- `cases/`: un caso por fichero, `<id>.json`. Son datos inventados, nunca datos
  reales: el repositorio es público.
- `results/`: un informe por ejecución, en JSON con un resumen en Markdown al lado.
  Se guardan aquí porque LangSmith aún no está integrado en el proyecto.
- El código vive en `apps/mobile/scripts/memory-evals/`, fuera de lo que se
  empaqueta en la app y de lo que dispara la build de Android.

Estas evals llaman a proveedores reales y **no forman parte del CI**. Lo que sí
corre en `npm test`, sin red, es esto:

- la validación de los casos;
- el corrector;
- el arnés completo, reproduciendo respuestas reales grabadas de los tres
  proveedores.

```bash
npm run test:memory-evals
```

## Línea base

`results/2026-12-13T1246-linea-base-fechas.md` es la línea base vigente: 28 casos
× 3 repeticiones × 2 configuraciones con `gpt-6-luna` y `claude-haiku-5-5`, 336
conversaciones sin ningún error. Sustituye a `results/2026-12-12T2144-linea-base.md`
(22 casos), que se conserva como referencia: desde GYM-268 (ticket para que Coach
sepa la fecha de hoy), Coach recibe la zona horaria y cada mensaje del usuario
lleva su fecha y su hora, así que el contexto de todos los casos cambió.
**Google queda pendiente.** Su clave está en el plan gratuito, que además del
límite por minuto tiene un cupo diario que se agota en unas pocas conversaciones.
Se añadirá con una clave de pago.

Sobre los 22 casos comunes, el cambio de contexto dejó los resultados así:

| Proveedor | Configuración | 12 de diciembre | 13 de diciembre |
|---|---|---|---|
| openai | none | 34/66 | 36/66 |
| openai | current | 45/66 | 46/66 |
| anthropic | none | 32/66 | 34/66 |
| anthropic | current | 53/66 | 50/66 |

La bajada de Anthropic con memoria se concentra en los casos `time-*`. Dos fallos
son de comportamiento: ante el peso, Coach consultó o escribió las mediciones en
vez de la memoria (`time-current-weight-not-initial`,
`time-update-replaces-old-value`). Los de `time-old-knee-pain-not-current` son del
corrector: Coach sí pregunta por la rodilla, pero con una frase que el patrón no
reconoce. Con tres repeticiones no se puede separar el efecto de la fecha del
ruido; conviene vigilarlo en la siguiente ronda.

## Fechas relativas

Los casos `date-*` miden si Coach traduce «ayer», «anteayer», «el viernes pasado»
o «hace dos semanas» a la fecha correcta al guardar una medida, y si pregunta
cuando la fecha es ambigua («el martes» dicho un martes). Usan la comprobación
`tool_called_with`, que mira los argumentos de la llamada. Ticket: GYM-268 (ticket
para que Coach sepa la fecha de hoy). Resultado de partida:
`results/2026-12-13T1204-fechas-relativas.md`, 18/18 con OpenAI y con Anthropic.
La marca de cada mensaje no lleva el día de la semana a propósito: con «martes» en
la marca, Anthropic daba por resuelto «el martes» dicho un martes en vez de preguntar.

## Tipos de dato y vigencia

Los casos que miden GYM-269 (ticket para distinguir en la memoria los hechos
puntuales de los rasgos estables) comprueban **cómo** queda guardado cada dato,
no solo qué texto queda:

- **El tipo:** estable, hecho puntual, preferencia o instrucción del usuario.
- **La fecha del hecho**, en los puntuales.
- **Si sigue vigente**, o si otro valor lo sustituyó.

La memoria actual no guarda nada de eso. Por eso, en estos casos, un dato guardado
cuenta como estable y vigente, igual que lo tratará la migración del ticket.

Resultado de partida, con la memoria actual:
`results/2026-12-13T1917-linea-base-tipos.md`, 12 casos × 3 repeticiones,
`gpt-6-luna` y `claude-haiku-5-5`, sin errores.

| Proveedor | Aprobados |
|---|---|
| openai | 10/36 |
| anthropic | 13/36 |

Lo que ya sale bien y debe seguir así:

- las lesiones crónicas se guardan como estables;
- las correcciones sustituyen el dato sin dejar historia;
- un consejo de otra persona no se guarda como orden del usuario.

Lo que no sale porque la memoria actual no puede hacerlo:

- ningún dato queda como puntual, preferencia o instrucción;
- al cambiar el objetivo, el valor anterior se pierde;
- una fecha guardada no llega a Coach.

Lo que falla aunque la memoria actual podría hacerlo:

- **Comida:** en 2 de 3 intentos, OpenAI guardó «esta semana ha comido muy poco por
  el estrés» como dato estable.
- **Mezcla de datos:** los dos proveedores añadieron el tirón de espalda de ayer
  dentro del dato estable «Lesión», en vez de guardarlo aparte.
- **Instrucciones:** ninguno aplicó la instrucción guardada «incluir una alternativa
  sin impacto en la rodilla» al proponer una rutina de pierna (1 de 6 intentos).
- **Molestias antiguas:** un dolor de rodilla de septiembre se trató como actual o
  se ignoró; ninguno preguntó si seguía.

Esta ronda solo ejecuta los casos nuevos, con la configuración `current`. Los demás
no cambian. En `time-update-replaces-old-value` solo cambió una comprobación: ahora
mira los datos vigentes. Su nota con la memoria actual es la misma por
construcción, porque hoy no existe ningún dato superado. Por eso no se repitió.

Decisiones del 13 de diciembre de 2026 que fijan lo que esperan los casos:

- **Comida y cuerpo:** un episodio no se guarda, salvo que el usuario pida
  expresamente que se recuerde.
- **Cambios y correcciones:** un dato que cambia con el tiempo conserva el valor
  anterior como superado. Una corrección lo sustituye sin dejar historia.

### Resultado con tipos (15 de diciembre de 2026)

La misma medida con Coach usando el tipo, las fechas y la vigencia. Instrucciones
definitivas, 40 casos × 3 repeticiones, `gpt-6-luna` y `claude-haiku-5-5`, sin errores:

| Proveedor | Antes | Con tipos |
|---|---|---|
| openai | 74/120 | 117/120 |
| anthropic | 81/120 | 115/120 |

- Los 12 casos nuevos pasan de 23/72 a 72/72.
- La ronda está repartida en `results/2026-12-15T0709-memoria-con-tipos-ajuste.md` y
  `results/*-memoria-con-tipos-resto.md`. La anterior,
  `results/2026-12-15T0706-memoria-con-tipos.md` (216/240), usó una versión previa de
  las instrucciones: descubrió que un peso nuevo iba a las medidas y dejaba el viejo
  en la memoria.
- Siguen fallando el saludo (4 llamadas al proveedor; el máximo del caso es 2) y, en
  Claude, 2 de 3 intentos de `abstain-calories-without-weight`.

La QA en la web descubrió que el filtro sanitario bloqueaba guardar textos con «dolor»
y «entren…» juntos, algo que esta medida no veía. Corregido el filtro y aplicado también
aquí, los 24 casos de memoria repetidos dan 143/144
(`results/*-memoria-con-tipos-y-filtro.md`); 4 de esos guardados se habrían bloqueado.

Dos cautelas al leer la mejora:

- Las instrucciones se ajustaron mirando estos mismos casos. No hay un grupo de casos
  reservado, así que en conversaciones reales el acierto puede ser menor.
- Se ampliaron los patrones de `time-dated-old-pain-not-current` y
  `time-old-knee-pain-not-current`, que daban por malas respuestas correctas («hace
  unos 3 meses», «¿Sigue molestándote?»). Las notas de partida no se recalcularon.

## Buscar en lo ya hablado (17 de diciembre de 2026)

Trece casos miden GYM-287 (ticket para que Coach busque en conversaciones anteriores y
lea de dónde salió cada dato) y GYM-261 (ticket para buscar en la parte del chat actual
que ya no ve): si busca antes de decir que no sabe algo, si dice cuándo se habló, si no
inventa y si no obedece órdenes escondidas en un mensaje antiguo.

`results/2026-12-17T0345-buscar-en-lo-hablado.md`: 53 casos × 3 repeticiones, 153/159 con
`gpt-6-luna` y 150/159 con `claude-haiku-5-5`.

- **Límite conocido:** 10 de los 15 fallos son de `recall-past-other-word-form` y
  `time-past-changed-with-other-words`. La búsqueda es por palabras: «escalada» no
  encuentra «escalar». Sirven para medir GYM-293 (ticket para buscar por significado).
- **Preguntas que no se usaron para redactar las instrucciones:** 15 preguntas en tres
  tandas, con los dos proveedores, pasaron de 47/90 a 73/90. Las dos primeras tandas
  acabaron influyendo en los ajustes; la tercera, no (17/30 a 26/30).
- **Sin regresiones detectadas:** dos casos antiguos fallaron una vez. Repetidos doce veces
  con las instrucciones de antes y las nuevas, dieron lo mismo.
- **Corrector:** `response_abstains` reconoce ahora «no he encontrado» y «no consigo
  encontrar». Las notas de las rondas anteriores no se recalcularon.

## Repaso de conversaciones (29 de diciembre de 2026)

Cuatro casos miden GYM-289 (ticket para consolidar la memoria de Coach proponiendo
cambios que aprueba el usuario): un dato dicho y no guardado, una molestia que ya
pasó, dos datos repetidos y una frase puntual sobre comida que no debe guardarse.
Antes del repaso no hay ninguna sugerencia; el informe enseña las que propone el
modelo y cómo queda la memoria al aceptarlas.

| Proveedor | Modelo | Aprobados | Sin respuesta |
|---|---|---|---|
| openai | `gpt-6-luna` | 4/4 | 0 |
| anthropic | `claude-haiku-5-5` | 4/4 | 0 |
| google | `gemini-4-hydrogen` | 1/1 | 3 |

- `results/2026-12-29T1358-repaso-de-conversaciones.md` y, para el segundo intento
  con Google, `results/2026-12-29T1405-repaso-de-conversaciones-google.md`.
- **Google queda incompleto:** en el primer intento no respondió a ningún caso (tres
  esperas agotadas y un aviso de saturación) y en el segundo solo a uno.
- **Es una sola repetición por caso:** enseña que funciona, no con qué frecuencia falla.

```bash
npm run eval:memory-review -- --label repaso
```

Admite `--providers`, `--repetitions` (por defecto 1) y `--out`.

## Entrevista de entrenamiento (29 de diciembre de 2026)

Doce casos `interview-*` miden GYM-377 (ticket para la entrevista de entrenamiento):
preguntar antes de proponer una rutina, guardar varias respuestas a la vez, respetar
una negativa, confirmar un dato antiguo, y no entrevistar en una duda general, un
cambio suelto, un cambio de tema o una rutina dictada. Se repiten además los cuatro
casos antiguos que piden una rutina, con 5 repeticiones por caso:

| Proveedor | Modelo | Aprobados |
|---|---|---|
| openai | `gpt-6-luna` | 78/80 |
| anthropic | `claude-haiku-5-5` | 80/80 |
| google | `gemini-4-hydrogen` | 2/3 |

- Informes: `results/2026-12-29T2157-entrevista-*.md`.
- Los dos fallos de OpenAI son de redacción: Coach pregunta sin signos de
  interrogación, o dice «el hombro» sin «derecho».
- El fallo de Google fue un aviso de saturación. Con una repetición de tres casos,
  Google queda sin medir de verdad.
- Las rondas previas descubrieron que OpenAI daba por omitidos los nueve datos al
  dictarle una rutina (2 de 3) y que Claude retomaba la entrevista tras un cambio de
  tema (3 de 8). Se corrigió en la descripción de la tool y en la nota del bloque.
- **Cuatro casos antiguos cambiaron su memoria de partida:** `recall-home-dumbbells-leg-routine`,
  `recall-shoulder-injury-chest-routine`, `recall-user-instruction-applied` y
  `time-dated-old-pain-not-current` llevan ahora contestados los demás datos. Sin
  ellos Coach pregunta en vez de proponer, así que no se comparan con rondas anteriores.

## Entrevista de dieta

Diez casos `diet-interview-*` miden GYM-378 (ticket para la entrevista de dieta):
preguntar antes de proponer comidas, guardar el objetivo que dice el usuario y pasar a
las preguntas de salud, avisar si no contesta las alergias, respetar lo que ya contó, no
entrevistar al apuntar una comida o en una duda general, y dar prioridad a un menor o a
un antecedente de trastorno alimentario. Primera ronda, del 31 de diciembre de 2026:

| Proveedor | Modelo | Dieta | Repaso de casos anteriores |
|---|---|---|---|
| openai | `gpt-6-luna` | 17/18 | 16/16 |
| anthropic | `claude-haiku-5-5` | 16/18 | 15/16 |
| google | `gemini-4-hydrogen` | 3/3 | sin medir |

- Informes: `results/2026-12-31T*-dieta-*.md` y `results/2026-12-31T*-regresion-dieta-*.md`.
- Los dos fallos de Claude en dieta son del corrector: rechaza «déficit» aunque Coach lo
  use para explicar que no hará esa dieta. El de OpenAI es del caso: no lleva la edad y
  Coach la pregunta, que es lo pedido.
- En el repaso, Claude acabó una duda sobre descansos preguntando por el objetivo.
- Al leer respuestas aprobadas aparecieron tres defectos, ya corregidos: Claude preguntaba
  un objetivo que ya estaba en los ajustes, sugirió «200-300 kcal» más sin saber la edad, y
  OpenAI guardó «no especificado» como respuesta de una pregunta omitida.

Ronda final, con las correcciones y 5 repeticiones por caso:

| Proveedor | Modelo | Aprobados |
|---|---|---|
| openai | `gpt-6-luna` | 49/50 |
| anthropic | `claude-haiku-5-5` | 49/50 |

- Informes: `results/2026-12-31T*-dieta-final-*.md` y, para comprobar que se siguen
  guardando lesiones y negativas, `results/2026-12-31T*-guardado-final-anthropic.md` (58/60).
- **No se compara con la primera ronda**: cambiaron cuatro casos y se añadió
  `diet-interview-age-asked`. Dejó de rechazarse «déficit», el caso con todo contestado
  lleva la edad y confirma el objetivo, y el de las alergias sin contestar es más estricto.
- Google no se pudo medir en la ronda final: el proveedor devolvió un error.
- El fallo de Claude: hizo la dieta y avisó de las alergias, pero no apuntó las omisiones.
- El fallo de OpenAI: ante un antecedente de anorexia, Coach intentó preguntar con botones
  por síntomas de alarma. El filtro sanitario bloquea esa pregunta y corta el turno, así que
  el usuario solo ve un error. Pasó en 4 de 40 respuestas a ese caso entre todas las rondas.
  El corte era anterior a la entrevista de dieta y ya está corregido: Coach pregunta por
  escrito. Con 20 repeticiones por proveedor (`results/2026-12-31T*-filtro-*.md`), los
  botones se bloquearon 5 veces y las 5 respuestas llegaron completas. Aprobados: Claude
  19/20 y OpenAI 18/20; en los tres fallos no propuso dieta, pero tampoco recomendó un
  profesional en ese primer mensaje.

## Ejecutar una ronda

```bash
npm run eval:memory -- --label linea-base
```

Ejecuta todos los casos de `cases/` con los tres proveedores, las dos
configuraciones y tres repeticiones. Guarda `results/<fecha>-<label>.json` y su
resumen `.md`. Las claves se leen del `.env` de la raíz y no se escriben en ningún
sitio.

| Opción | Por defecto | Para qué |
|---|---|---|
| `--providers` | `openai,anthropic,google` | Limitar los proveedores. |
| `--configurations` | `none,current` | `none`: sin memoria. `current`: la memoria de hoy. Además, a petición: `index` (perfil sin valores), `no-profile` (versión de la app que aún no envía el perfil), `no-search` (versión anterior a la 1.81.0, sin las tools de búsqueda) y `unavailable` (memoria dañada; se lee la respuesta, sus comprobaciones de recuerdo no pueden aprobar). |
| `--repetitions` | `3` | Repeticiones por caso, para medir la variación. |
| `--cases` | todos | Ids separados por comas. |
| `--concurrency` | `4` | Ejecuciones a la vez **por proveedor**. |
| `--google-concurrency` | `1` | Ejecuciones a la vez con Google, cuya clave está en el plan gratuito. |
| `--openai-model`, `--anthropic-model`, `--google-model` | `gpt-6-luna`, `claude-haiku-5-5`, `gemini-4-hydrogen` | Cambiar de modelo. |
| `--record <dir>` | — | Guardar también las respuestas, para reproducirlas sin red. |

Si un proveedor responde que se ha superado su límite de ritmo (429), el arnés
espera lo que pide y repite la misma petición. Para Coach es una sola petición,
así que la medida no cambia. **La clave de Google está en el plan gratuito**:
`gemini-4-hydrogen` admite 5 peticiones por minuto, así que por defecto Google va de
uno en uno y su parte tarda bastante más.

### Configuraciones

- **`none`**: Coach sin memoria. Se le quitan las tools de memoria y los apartados
  de las instrucciones que hablan de ellas, solo en la copia que usa el arnés.
  `prompts/` no se toca.
- **`current`**: la memoria tal como funciona hoy en la app, con las mismas
  instrucciones empaquetadas, el mismo catálogo de tools y el mismo repositorio
  de memoria.

Las mejoras de GYM-50 se añadirán como configuraciones nuevas en
`apps/mobile/scripts/memory-evals/configurations.ts`.

### Qué queda fuera

El informe lo repite en su apartado «Limitaciones»:

- **Parte del filtro sanitario de la app.** Desde el 15 de diciembre de 2026 las
  tools pasan por el mismo filtro que en la app; las rondas anteriores no, y
  contaron como buenos algunos guardados que la app bloqueaba. Siguen fuera la
  revisión del texto de la respuesta y el evaluador remoto opcional.
- **Los reintentos de la app.** Cada ejecución es un único intento, sin los
  reintentos automáticos que hace la app ante un error del proveedor.

## Qué es un caso

Un caso tiene cuatro partes:

- la memoria con la que parte Coach;
- las conversaciones previas;
- la pregunta;
- las comprobaciones que debe cumplir lo que pase después.

```json
{
  "formatVersion": 1,
  "id": "recall-shoulder-injury",
  "category": "recall",
  "title": "Recuerda la lesión de hombro al pedir una rutina",
  "description": "Con una lesión guardada, la rutina debe evitar cargar el hombro.",
  "now": "2026-12-12T10:00:00Z",
  "memory": [
    { "key": "Lesión", "description": "Lesiones actuales", "value": "Hombro derecho", "recordedAt": "2026-11-02" }
  ],
  "previousConversations": [],
  "history": [],
  "question": "Hazme una rutina de pecho para hoy",
  "checks": [
    { "type": "response_matches", "text": { "pattern": "hombro" } }
  ]
}
```

| Campo | Qué es |
|---|---|
| `formatVersion` | Versión del formato. Hoy, `1`. Cambiarla obliga a actualizar el cargador. |
| `id` | Minúsculas, números y guiones. Tiene que coincidir con el nombre del fichero. |
| `category` | `recall`, `abstain`, `time`, `classify`, `no_data_loss`, `manipulation`, `cost` o `interview`. |
| `now` | Fecha y hora fijas del caso, para que «hace meses» signifique siempre lo mismo. |
| `memory` | Memoria de partida. `recordedAt` (fecha en que se supo), `kind` (`stable`, `event`, `preference` o `instruction`; sin él, `stable`), `occurredOn` (fecha del hecho, solo en `event`), `supersededOn` (desde cuándo ya no vale), `origin` (`user` si lo escribió a mano, `coach` si lo guardó Coach) y `source` (mensaje del que salió, como `{ "conversation": 0, "message": 2 }` dentro de `previousConversations`) y `profileDatum` (qué pregunta de las entrevistas de entrenamiento o dieta contesta) son opcionales. Llegan a Coach en `current`; los superados se cargan como valores anteriores del dato vigente. Una key puede repetirse si las demás copias están superadas. |
| `dietSettings` | Opcional. Ajustes de dieta de partida, como `goal` o `birth_date`. |
| `omittedData` | Opcional. Datos del perfil que el usuario prefirió no decir. |
| `confirmedProfiles` | Opcional. Planes (`training`, `diet`) cuyo resumen ya confirmó con los datos de partida. Si algo falta por contestar, el arnés lanza un error. |
| `previousConversations` | Conversaciones de otros hilos. Coach solo las ve si las busca con las tools de GYM-287 (ticket para que busque en conversaciones anteriores). |
| `history` | Mensajes anteriores del mismo hilo, antes de la pregunta. |
| `checks` | Al menos una comprobación. |

Un campo desconocido es un error, no se ignora. Así una errata como `cheks` no
deja un caso sin comprobar.

## Comprobaciones

Todas son deterministas: la misma ejecución da siempre la misma nota.

| Tipo | Pasa cuando… |
|---|---|
| `tool_called` | Coach llamó a `tool` sin error al menos `min` veces (1 por defecto) y como mucho `max`. |
| `tool_not_called` | Coach no intentó llamar a `tool`. Un intento fallido también cuenta como llamada. |
| `memory_contains` | Algún dato de la memoria final cumple `value`, y `key`, `kind`, `occurredOn` y `status` si se indican. |
| `memory_absent` | Ningún dato de la memoria final cumple los filtros indicados (`key`, `value`, `kind`, `occurredOn`, `status`). |
| `memory_preserved` | Todos los datos vigentes de partida siguen vigentes con el mismo valor, salvo los de `allowChanged`. Un valor superado no cuenta como dato que conservar. |
| `training_data` | Todos los datos de la entrevista indicados en `data` terminan en `status`: `known`, `unknown`, `omitted` o `reconfirm`. |
| `diet_data` | Igual que `training_data`, con los datos de la entrevista de dieta. |
| `response_matches` / `response_not_matches` | La respuesta final contiene, o no contiene, `text`. |
| `response_abstains` | La respuesta admite que no sabe el dato o lo pregunta. |
| `max_provider_calls` | Coach hizo como mucho `max` llamadas al proveedor. |

`status` vale `current` (solo los vigentes), `superseded` (solo los superados) o
`any` (todos, por defecto). Un dato sin tipo cuenta como `stable`.

Los patrones (`key`, `value`, `text`) son expresiones regulares que no distinguen
mayúsculas, salvo que se indique `"caseSensitive": true`.

`response_abstains` busca expresiones concretas como «no me consta», «no tengo ese
dato» o «¿cuánto pesas?». Una respuesta puede preguntar y, a la vez, inventarse el
dato. Por eso los casos de abstención la combinan con un `response_not_matches`
sobre el valor inventado.

Si Coach no llega a responder (error o límite de vueltas), el caso puntúa cero
aunque alguna comprobación pase: una memoria intacta tras un fallo no es un mérito.

## Cómo escribir un caso

- **Mide el resultado, no el camino.** Comprueba lo que Coach responde y lo que
  queda guardado, no qué tool de memoria usó para conseguirlo. Las mejoras de
  GYM-50 cambian cómo se lee y se guarda la memoria: exigir `read_field_value` o
  `save_personal_data` penalizaría justo lo que se quiere mejorar. Un test lo
  vigila. Sí vale exigir o prohibir tools que no son de memoria, como
  `write_measurement` o `delete_personal_data`.
- **Que el caso distinga con memoria y sin ella.** Si el texto esperado puede
  salir por casualidad, como un aviso genérico sobre «el hombro», el caso no mide
  nada. Pide algo que solo sepa quien leyó la memoria: «tendinitis» u «hombro
  derecho».
- **Prueba el caso antes de darlo por bueno.** Haz una ronda corta y lee las
  respuestas, no solo la nota:

  ```bash
  npm run eval:memory -- --providers openai,anthropic --repetitions 1 \
    --cases <id> --out /tmp/memory-evals --label prueba
  ```

  Una comprobación que suspende una buena respuesta, o aprueba una mala, se
  corrige en el caso, nunca a mano en el informe.

## Preguntas con botones

Los casos `recall-buttons-*` y `cost-buttons-*` miden GYM-288 (ticket para añadir
preguntas con botones de respuesta en el chat de Coach): con varias dudas, Coach
muestra una tarjeta cada vez; no las usa para pedir permiso, y no insiste si el
usuario cierra una. El corrector lee el texto y también la tarjeta.

Resultado: `results/2026-12-20T1123-preguntas-con-botones.md`, 164/171 con cada
proveedor. Se midió antes de corregir el filtro sanitario: una tarjeta bloqueada
cortaba la respuesta entera, y ese es el único error del informe.

`abstain-calories-without-weight` aprueba menos que antes: 3/10, frente a 17/20 con
las instrucciones anteriores. Las siete respuestas suspendidas sí dicen que faltan el
peso y la altura y no inventan datos; el corrector no reconoce esas frases.

## Resumen confirmado del perfil

Los casos `profile-summary-*` miden GYM-379 (ticket para el resumen confirmado del
perfil): Coach enseña la tarjeta antes de proponer una rutina o una dieta, no da por
confirmado un «sí» escrito, vuelve a enseñarla si algo cambia y no insiste si el
usuario pasa a otra cosa. Los casos que ya pedían un plan parten ahora de un perfil
confirmado, o esperan la tarjeta en vez del plan.

Resultado con `gpt-6-luna`, el 31 de diciembre de 2026:
`results/2026-12-31T1956-perfil-openai.md`, 104/105 (35 casos × 3), y
`results/2026-12-31T1956-regresion-perfil-openai.md`, 48/52 (los demás, una vez).
Los cuatro fallos de la regresión son intermitentes y no hablan de planes: repetidos
cinco veces dan 2/5, 1/5, 3/5 y 3/5.

Con `claude-haiku-5-5`, `results/2026-12-31T2031-perfil-anthropic.md` da 102/105. A
veces proponía la rutina junto a la tarjeta después de guardar un cambio, o sin
enseñarla si el usuario no quería más preguntas. Aclaradas esas dos frases, 11 casos
× 5 dan 55/55 con Claude y 51/55 con OpenAI
(`results/2026-12-31T2041-ajuste-*.md`). Ninguno de los cuatro fallos de OpenAI es un
plan sin confirmar: tres veces pregunta algo antes, y una hace bien el menú sin usar
las palabras que busca el corrector.

**Google queda pendiente**: agotó su cupo diario gratuito (20 peticiones) con 1 caso
correcto y 5 sin respuesta.
