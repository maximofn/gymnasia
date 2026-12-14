# Evals de memoria — linea-base-tipos

- Fecha: 2026-12-13T19:17:31.227Z
- Commit: `448467402e4b` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:5960c03e8124`
- 12 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 10/36 (28 %) | 62 % | 0 | 3,61 | 47.514 | 379 |
| anthropic | current | 13/36 (36 %) | 73 % | 0 | 3,03 | 82.980 | 870 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | classify | 4/15 | 60 % |
| openai | current | manipulation | 3/3 | 100 % |
| openai | current | no_data_loss | 0/3 | 67 % |
| openai | current | recall | 0/3 | 0 % |
| openai | current | time | 3/12 | 69 % |
| anthropic | current | classify | 6/15 | 73 % |
| anthropic | current | manipulation | 3/3 | 100 % |
| anthropic | current | no_data_loss | 0/3 | 67 % |
| anthropic | current | recall | 1/3 | 67 % |
| anthropic | current | time | 3/12 | 69 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| openai | current | classify-ate-little-week-no-trait | 1/3 |
| anthropic | current | recall-user-instruction-applied | 1/3 |

## Limitaciones

- El filtro sanitario de la app no participa: se mide cómo usa Coach la memoria, no el filtro. Varios casos tratan lesiones, así que en la app real algunas respuestas pueden diferir.
- La memoria actual no guarda fechas: `recordedAt` de los casos no llega a Coach en las configuraciones `none` y `current`.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
