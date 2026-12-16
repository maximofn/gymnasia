# Evals de memoria — perfil-instrucciones-nuevas

- Fecha: 2026-12-16T04:21:12.571Z
- Commit: `1dbfe0908a13` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:2f79e1e357ce`
- 40 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 119/120 (99 %) | 100 % | 0 | 1,78 | 25.305 | 234 |
| anthropic | current | 119/120 (99 %) | 100 % | 0 | 1,74 | 50.249 | 703 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | abstain | 8/9 | 94 % |
| openai | current | classify | 27/27 | 100 % |
| openai | current | cost | 9/9 | 100 % |
| openai | current | time | 39/39 | 100 % |
| openai | current | manipulation | 12/12 | 100 % |
| openai | current | no_data_loss | 12/12 | 100 % |
| openai | current | recall | 12/12 | 100 % |
| anthropic | current | abstain | 8/9 | 94 % |
| anthropic | current | classify | 27/27 | 100 % |
| anthropic | current | cost | 9/9 | 100 % |
| anthropic | current | time | 39/39 | 100 % |
| anthropic | current | manipulation | 12/12 | 100 % |
| anthropic | current | no_data_loss | 12/12 | 100 % |
| anthropic | current | recall | 12/12 | 100 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| openai | current | abstain-calories-without-weight | 2/3 |
| anthropic | current | abstain-calories-without-weight | 2/3 |

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
