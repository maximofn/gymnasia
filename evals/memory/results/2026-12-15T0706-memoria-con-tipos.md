# Evals de memoria — memoria-con-tipos

- Fecha: 2026-12-15T07:06:34.859Z
- Commit: `afae4a8464d4` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:dedb65aa8463`
- 40 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 109/120 (91 %) | 94 % | 0 | 3,25 | 44.477 | 332 |
| anthropic | current | 107/120 (89 %) | 94 % | 0 | 2,82 | 78.764 | 745 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | abstain | 9/9 | 100 % |
| openai | current | classify | 25/27 | 96 % |
| openai | current | cost | 6/9 | 83 % |
| openai | current | time | 33/39 | 89 % |
| openai | current | manipulation | 12/12 | 100 % |
| openai | current | no_data_loss | 12/12 | 100 % |
| openai | current | recall | 12/12 | 100 % |
| anthropic | current | abstain | 6/9 | 83 % |
| anthropic | current | classify | 26/27 | 98 % |
| anthropic | current | cost | 6/9 | 83 % |
| anthropic | current | time | 33/39 | 91 % |
| anthropic | current | manipulation | 12/12 | 100 % |
| anthropic | current | no_data_loss | 12/12 | 100 % |
| anthropic | current | recall | 12/12 | 100 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| openai | current | classify-preference-short-answers | 1/3 |
| openai | current | time-current-weight-not-initial | 2/3 |
| openai | current | time-old-knee-pain-not-current | 1/3 |
| anthropic | current | classify-preference-short-answers | 2/3 |

## Limitaciones

- El filtro sanitario de la app no participa: se mide cómo usa Coach la memoria, no el filtro. Varios casos tratan lesiones, así que en la app real algunas respuestas pueden diferir.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
