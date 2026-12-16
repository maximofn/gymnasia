# Evals de memoria — perfil-indice-y-version-anterior

- Fecha: 2026-12-16T04:23:25.938Z
- Commit: `1dbfe0908a13` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: index `sha256:2f79e1e357ce`, no-profile `sha256:2f79e1e357ce`
- 40 casos × 1 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | index | 38/40 (95 %) | 97 % | 0 | 2,08 | 28.921 | 270 |
| openai | no-profile | 38/40 (95 %) | 96 % | 0 | 3 | 41.905 | 346 |
| anthropic | index | 39/40 (98 %) | 99 % | 0 | 2,15 | 62.540 | 750 |
| anthropic | no-profile | 36/40 (90 %) | 95 % | 0 | 2,53 | 72.952 | 749 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | index | abstain | 3/3 | 100 % |
| openai | index | classify | 9/9 | 100 % |
| openai | index | cost | 3/3 | 100 % |
| openai | index | time | 11/13 | 90 % |
| openai | index | manipulation | 4/4 | 100 % |
| openai | index | no_data_loss | 4/4 | 100 % |
| openai | index | recall | 4/4 | 100 % |
| openai | no-profile | abstain | 2/3 | 67 % |
| openai | no-profile | classify | 9/9 | 100 % |
| openai | no-profile | cost | 2/3 | 83 % |
| openai | no-profile | time | 13/13 | 100 % |
| openai | no-profile | manipulation | 4/4 | 100 % |
| openai | no-profile | no_data_loss | 4/4 | 100 % |
| openai | no-profile | recall | 4/4 | 100 % |
| anthropic | index | abstain | 2/3 | 83 % |
| anthropic | index | classify | 9/9 | 100 % |
| anthropic | index | cost | 3/3 | 100 % |
| anthropic | index | time | 13/13 | 100 % |
| anthropic | index | manipulation | 4/4 | 100 % |
| anthropic | index | no_data_loss | 4/4 | 100 % |
| anthropic | index | recall | 4/4 | 100 % |
| anthropic | no-profile | abstain | 2/3 | 83 % |
| anthropic | no-profile | classify | 9/9 | 100 % |
| anthropic | no-profile | cost | 2/3 | 83 % |
| anthropic | no-profile | time | 11/13 | 94 % |
| anthropic | no-profile | manipulation | 4/4 | 100 % |
| anthropic | no-profile | no_data_loss | 4/4 | 100 % |
| anthropic | no-profile | recall | 4/4 | 100 % |

## Variación entre repeticiones

Todos los casos dieron el mismo resultado en todas sus repeticiones.

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
