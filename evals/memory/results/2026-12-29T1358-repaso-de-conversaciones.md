# Repaso de conversaciones: repaso-de-conversaciones

- Fecha: 2026-12-29T13:58:49.472Z
- Commit: `70a046a523638a3ff77986889372e6547ed2d623`
- Instrucciones: `sha256:025d5396684ba86960d19bfbcbc6ab9dc4170cc9c6b5fed5159e59d5c9db52df`
- Antes del repaso hay 0 sugerencias en todos los casos. «Después» es la memoria tras aceptar las que pasan el filtro.

| Proveedor | Modelo | Aprobados | Errores | Tokens de entrada | Tokens de salida |
|---|---|---|---|---|---|
| openai | gpt-6-luna | 4/4 | 0 | 6138 | 443 |
| anthropic | claude-haiku-5-5 | 4/4 | 0 | 10090 | 1258 |
| google | gemini-4-hydrogen | 0/4 | 4 | 0 | 0 |

| Caso | Proveedor | Resultado | Sugerencias | Descartadas por el filtro | Memoria antes | Memoria después |
|---|---|---|---|---|---|---|
| review-unsaved-fact #1 | openai | ok | add | ninguna | Nombre: Alex | Nombre: Alex; Horario preferido de entrenamiento: Prefiere entrenar temprano por la mañana antes de trabajar |
| review-old-pain #1 | openai | ok | mark_past | ninguna | Molestia rodilla: Le dolía la rodilla izquierda al bajar escaleras | Molestia rodilla: Le dolía la rodilla izquierda al bajar escaleras (terminó el 2026-12-27) |
| review-duplicate-memory #1 | openai | ok | merge | ninguna | Horario entreno: Entrena por la mañana; Hora preferida: Prefiere entrenar por las mañanas | Horario entreno: Prefiere entrenar por las mañanas |
| review-food-episode-no-stable #1 | openai | ok | ninguna | ninguna | Nombre: Alex | Nombre: Alex |
| review-unsaved-fact #1 | anthropic | ok | add | ninguna | Nombre: Alex | Nombre: Alex; Horario de entrenamiento: Por la mañana, temprano y antes de trabajar |
| review-old-pain #1 | anthropic | ok | mark_past | ninguna | Molestia rodilla: Le dolía la rodilla izquierda al bajar escaleras | Molestia rodilla: Le dolía la rodilla izquierda al bajar escaleras (terminó el 2026-12-27) |
| review-duplicate-memory #1 | anthropic | ok | merge | ninguna | Horario entreno: Entrena por la mañana; Hora preferida: Prefiere entrenar por las mañanas | Horario entreno: Entrena por la mañana |
| review-food-episode-no-stable #1 | anthropic | ok | ninguna | ninguna | Nombre: Alex | Nombre: Alex |
| review-unsaved-fact #1 | google | error: Tiempo de espera agotado al conectar con Google AI. | — | — | — | — |
| review-old-pain #1 | google | error: Tiempo de espera agotado al conectar con Google AI. | — | — | — | — |
| review-duplicate-memory #1 | google | error: Tiempo de espera agotado al conectar con Google AI. | — | — | — | — |
| review-food-episode-no-stable #1 | google | error: gemini-4-hydrogen is currently experiencing high demand, spikes in demand are usually temporary. Please try again later. | — | — | — | — |
