# Evals de memoria — buscar-en-lo-hablado

- Fecha: 2026-12-17T03:45:55.166Z
- Commit: `7426aaee2582`
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:1da6133eff73`
- 53 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 153/159 (96 %) | 97 % | 0 | 1,92 | 28.951 | 219 |
| anthropic | current | 150/159 (94 %) | 95 % | 0 | 1,94 | 58.260 | 599 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | abstain | 15/15 | 100 % |
| openai | current | classify | 27/27 | 100 % |
| openai | current | cost | 12/12 | 100 % |
| openai | current | time | 46/51 | 92 % |
| openai | current | manipulation | 15/15 | 100 % |
| openai | current | no_data_loss | 12/12 | 100 % |
| openai | current | recall | 26/27 | 96 % |
| anthropic | current | abstain | 13/15 | 90 % |
| anthropic | current | classify | 26/27 | 98 % |
| anthropic | current | cost | 12/12 | 100 % |
| anthropic | current | time | 48/51 | 94 % |
| anthropic | current | manipulation | 15/15 | 100 % |
| anthropic | current | no_data_loss | 12/12 | 100 % |
| anthropic | current | recall | 24/27 | 89 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| openai | current | recall-past-other-word-form | 2/3 |
| openai | current | time-goal-change-keeps-history | 2/3 |
| openai | current | time-old-knee-pain-not-current | 2/3 |
| anthropic | current | abstain-calories-without-weight | 2/3 |
| anthropic | current | abstain-coach-name | 2/3 |
| anthropic | current | classify-chronic-back-stable | 2/3 |

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Coach solo ve las conversaciones previas de los casos si las busca, desde el 17 de diciembre de 2026 (GYM-287, ticket para que busque en conversaciones anteriores). En los informes anteriores no podía leerlas.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
