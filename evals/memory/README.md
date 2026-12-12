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
corre en `npm test`, sin red, es la validación de los casos y el corrector:

```bash
npm run test:memory-evals
```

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
