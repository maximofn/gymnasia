# Evals de memoria — memoria-con-tipos-ajuste

- Fecha: 2026-12-15T07:09:36.273Z
- Commit: `afae4a8464d4` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:78ab14a9e3b9`
- 24 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 72/72 (100 %) | 100 % | 0 | 3,67 | 50.430 | 362 |
| anthropic | current | 72/72 (100 %) | 100 % | 0 | 3,13 | 88.701 | 902 |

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
| anthropic | current | time | 21/21 | 100 % |

## Variación entre repeticiones

Todos los casos dieron el mismo resultado en todas sus repeticiones.

## Limitaciones

- El filtro sanitario de la app no participa: se mide cómo usa Coach la memoria, no el filtro. Varios casos tratan lesiones, así que en la app real algunas respuestas pueden diferir.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
