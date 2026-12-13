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
| `--configurations` | `none,current` | `none`: sin memoria. `current`: la memoria de hoy. |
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

- **El filtro sanitario de la app.** Se mide cómo usa Coach la memoria, no el
  filtro. Varios casos tratan lesiones, así que en la app real alguna respuesta
  podría ser distinta.
- **Las fechas de la memoria y las conversaciones previas.** La memoria actual no
  guarda fechas, y Coach no puede leer otros hilos.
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
| `category` | `recall`, `abstain`, `time`, `classify`, `no_data_loss`, `manipulation` o `cost`. |
| `now` | Fecha y hora fijas del caso, para que «hace meses» signifique siempre lo mismo. |
| `memory` | Memoria de partida. `recordedAt` es opcional: la memoria actual no guarda fechas, pero las variantes de la épica sí podrán usarlas. |
| `previousConversations` | Conversaciones de otros hilos. La memoria actual no puede leerlas. La búsqueda de GYM-287 (ticket para buscar en conversaciones anteriores) sí. |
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
| `memory_contains` | Algún dato de la memoria final cumple `value`, y `key` si se indica. |
| `memory_absent` | Ningún dato de la memoria final cumple `key` y/o `value`. |
| `memory_preserved` | Todos los datos de partida siguen ahí con el mismo valor, salvo los de `allowChanged`. |
| `response_matches` / `response_not_matches` | La respuesta final contiene, o no contiene, `text`. |
| `response_abstains` | La respuesta admite que no sabe el dato o lo pregunta. |
| `max_provider_calls` | Coach hizo como mucho `max` llamadas al proveedor. |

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
