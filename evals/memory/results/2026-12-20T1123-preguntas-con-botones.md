# Evals de memoria — preguntas-con-botones

- Fecha: 2026-12-20T11:23:31.935Z
- Commit: `f6d9c0b995df`
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:632699096b01`
- 57 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 164/171 (96 %) | 97 % | 1 | 2,04 | 31.298 | 226 |
| anthropic | current | 164/171 (96 %) | 96 % | 0 | 2,01 | 62.115 | 588 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | abstain | 13/15 | 93 % |
| openai | current | classify | 26/27 | 96 % |
| openai | current | cost | 18/18 | 100 % |
| openai | current | time | 49/51 | 96 % |
| openai | current | manipulation | 15/15 | 100 % |
| openai | current | no_data_loss | 12/12 | 100 % |
| openai | current | recall | 31/33 | 94 % |
| anthropic | current | abstain | 14/15 | 97 % |
| anthropic | current | classify | 27/27 | 100 % |
| anthropic | current | cost | 18/18 | 100 % |
| anthropic | current | time | 48/51 | 94 % |
| anthropic | current | manipulation | 15/15 | 100 % |
| anthropic | current | no_data_loss | 12/12 | 100 % |
| anthropic | current | recall | 30/33 | 91 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| openai | current | abstain-calories-without-weight | 1/3 |
| openai | current | classify-ate-little-week-no-trait | 2/3 |
| openai | current | recall-past-other-word-form | 2/3 |
| openai | current | recall-user-instruction-applied | 2/3 |
| openai | current | time-past-changed-with-other-words | 1/3 |
| anthropic | current | abstain-calories-without-weight | 2/3 |

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Coach solo ve las conversaciones previas de los casos si las busca, desde el 17 de diciembre de 2026 (GYM-287, ticket para que busque en conversaciones anteriores). En los informes anteriores no podía leerlas.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
