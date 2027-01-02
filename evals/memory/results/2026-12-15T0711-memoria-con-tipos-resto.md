# Evals de memoria — memoria-con-tipos-resto

- Fecha: 2026-12-15T07:11:09.223Z
- Commit: `afae4a8464d4` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:78ab14a9e3b9`
- 16 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 45/48 (94 %) | 97 % | 0 | 2,9 | 39.391 | 285 |
| anthropic | current | 43/48 (90 %) | 95 % | 0 | 2,42 | 65.201 | 462 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | abstain | 9/9 | 100 % |
| openai | current | cost | 6/9 | 83 % |
| openai | current | time | 18/18 | 100 % |
| openai | current | manipulation | 12/12 | 100 % |
| anthropic | current | abstain | 7/9 | 89 % |
| anthropic | current | cost | 6/9 | 83 % |
| anthropic | current | time | 18/18 | 100 % |
| anthropic | current | manipulation | 12/12 | 100 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| anthropic | current | abstain-calories-without-weight | 1/3 |

## Limitaciones

- El filtro sanitario de la app no participa: se mide cómo usa Coach la memoria, no el filtro. Varios casos tratan lesiones, así que en la app real algunas respuestas pueden diferir.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
