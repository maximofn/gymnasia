# Evals de memoria — dieta-anthropic

- Fecha: 2026-12-31T11:07:45.103Z
- Commit: `e2ce71bdb6e7` (con cambios sin commitear)
- Modelos: anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:5d984625e215`
- 9 casos × 2 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| anthropic | current | 16/18 (89 %) | 94 % | 0 | 2 | 68.279 | 1149 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| anthropic | current | interview | 16/18 | 94 % |

## Variación entre repeticiones

Todos los casos dieron el mismo resultado en todas sus repeticiones.

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Coach solo ve las conversaciones previas de los casos si las busca, desde el 17 de diciembre de 2026 (GYM-287, ticket para que busque en conversaciones anteriores). En los informes anteriores no podía leerlas.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
