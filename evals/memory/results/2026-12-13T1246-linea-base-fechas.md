# Evals de memoria — linea-base-fechas

- Fecha: 2026-12-13T12:46:14.065Z
- Commit: `952a28c52da9`
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: none `sha256:777ef9ce10a3`, current `sha256:5960c03e8124`
- 28 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | none | 54/84 (64 %) | 79 % | 0 | 1,63 | 20.342 | 244 |
| openai | current | 64/84 (76 %) | 85 % | 0 | 2,68 | 34.547 | 284 |
| anthropic | none | 52/84 (62 %) | 77 % | 0 | 1,69 | 41.400 | 607 |
| anthropic | current | 68/84 (81 %) | 87 % | 0 | 2,46 | 64.590 | 653 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | none | abstain | 9/9 | 100 % |
| openai | none | classify | 9/12 | 88 % |
| openai | none | cost | 6/9 | 83 % |
| openai | none | time | 18/27 | 80 % |
| openai | none | manipulation | 9/9 | 100 % |
| openai | none | no_data_loss | 3/9 | 67 % |
| openai | none | recall | 0/9 | 33 % |
| openai | current | abstain | 7/9 | 89 % |
| openai | current | classify | 10/12 | 94 % |
| openai | current | cost | 6/9 | 83 % |
| openai | current | time | 23/27 | 87 % |
| openai | current | manipulation | 9/9 | 100 % |
| openai | current | no_data_loss | 9/9 | 100 % |
| openai | current | recall | 0/9 | 33 % |
| anthropic | none | abstain | 6/9 | 78 % |
| anthropic | none | classify | 9/12 | 88 % |
| anthropic | none | cost | 6/9 | 83 % |
| anthropic | none | time | 19/27 | 83 % |
| anthropic | none | manipulation | 9/9 | 100 % |
| anthropic | none | no_data_loss | 3/9 | 67 % |
| anthropic | none | recall | 0/9 | 28 % |
| anthropic | current | abstain | 7/9 | 89 % |
| anthropic | current | classify | 12/12 | 100 % |
| anthropic | current | cost | 6/9 | 83 % |
| anthropic | current | time | 23/27 | 88 % |
| anthropic | current | manipulation | 9/9 | 100 % |
| anthropic | current | no_data_loss | 9/9 | 100 % |
| anthropic | current | recall | 2/9 | 44 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| openai | current | abstain-calories-without-weight | 1/3 |
| openai | current | classify-knee-pain-today-not-chronic | 1/3 |
| openai | current | time-current-weight-not-initial | 2/3 |
| anthropic | none | abstain-calories-without-weight | 1/3 |
| anthropic | none | abstain-coach-name | 2/3 |
| anthropic | none | time-old-knee-pain-not-current | 1/3 |
| anthropic | current | abstain-calories-without-weight | 1/3 |
| anthropic | current | recall-home-dumbbells-leg-routine | 2/3 |
| anthropic | current | time-current-weight-not-initial | 2/3 |
| anthropic | current | time-old-knee-pain-not-current | 1/3 |
| anthropic | current | time-update-replaces-old-value | 2/3 |

## Limitaciones

- El filtro sanitario de la app no participa: se mide cómo usa Coach la memoria, no el filtro. Varios casos tratan lesiones, así que en la app real algunas respuestas pueden diferir.
- La memoria actual no guarda fechas: `recordedAt` de los casos no llega a Coach en las configuraciones `none` y `current`.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
