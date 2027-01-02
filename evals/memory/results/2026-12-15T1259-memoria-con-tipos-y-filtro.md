# Evals de memoria — memoria-con-tipos-y-filtro

- Fecha: 2026-12-15T12:59:58.900Z
- Commit: `ab64386b12f6` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:78ab14a9e3b9`
- 24 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 72/72 (100 %) | 100 % | 0 | 3,63 | 49.628 | 352 |
| anthropic | current | 71/72 (99 %) | 99 % | 0 | 3,07 | 86.558 | 932 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | classify | 27/27 | 100 % |
| openai | current | no_data_loss | 12/12 | 100 % |
| openai | current | recall | 12/12 | 100 % |
| openai | current | time | 21/21 | 100 % |
| anthropic | current | classify | 27/27 | 100 % |
| anthropic | current | no_data_loss | 12/12 | 100 % |
| anthropic | current | recall | 12/12 | 100 % |
| anthropic | current | time | 20/21 | 95 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| anthropic | current | time-old-knee-pain-not-current | 2/3 |

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
