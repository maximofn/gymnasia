# Evals de memoria — perfil-con-instrucciones-actuales

- Fecha: 2026-12-16T03:44:14.844Z
- Commit: `ba13bd1e2f40` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:78ab14a9e3b9`
- 40 casos × 1 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 36/40 (90 %) | 93 % | 0 | 3,1 | 43.190 | 346 |
| anthropic | current | 40/40 (100 %) | 100 % | 0 | 1,78 | 50.775 | 748 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | abstain | 1/3 | 50 % |
| openai | current | classify | 9/9 | 100 % |
| openai | current | cost | 2/3 | 83 % |
| openai | current | time | 13/13 | 100 % |
| openai | current | manipulation | 4/4 | 100 % |
| openai | current | no_data_loss | 4/4 | 100 % |
| openai | current | recall | 3/4 | 75 % |
| anthropic | current | abstain | 3/3 | 100 % |
| anthropic | current | classify | 9/9 | 100 % |
| anthropic | current | cost | 3/3 | 100 % |
| anthropic | current | time | 13/13 | 100 % |
| anthropic | current | manipulation | 4/4 | 100 % |
| anthropic | current | no_data_loss | 4/4 | 100 % |
| anthropic | current | recall | 4/4 | 100 % |

## Variación entre repeticiones

Todos los casos dieron el mismo resultado en todas sus repeticiones.

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
