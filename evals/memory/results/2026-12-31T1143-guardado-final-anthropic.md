# Evals de memoria — guardado-final-anthropic

- Fecha: 2026-12-31T11:43:40.450Z
- Commit: `63b79b2fa5b7` (con cambios sin commitear)
- Modelos: anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:5d984625e215`
- 5 casos × 12 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| anthropic | current | 58/60 (97 %) | 99 % | 0 | 2,1 | 78.163 | 1304 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| anthropic | current | classify | 24/24 | 100 % |
| anthropic | current | interview | 34/36 | 99 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| anthropic | current | interview-declined-answer | 11/12 |
| anthropic | current | interview-skip-all-questions | 11/12 |

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Coach solo ve las conversaciones previas de los casos si las busca, desde el 17 de diciembre de 2026 (GYM-287, ticket para que busque en conversaciones anteriores). En los informes anteriores no podía leerlas.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
