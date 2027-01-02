# Evals de memoria — perfil-openai

- Fecha: 2026-12-31T19:56:44.842Z
- Commit: `1afcbca55f1d` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`
- Instrucciones: current `sha256:0023424a56c6`
- 35 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 104/105 (99 %) | 100 % | 0 | 2,49 | 48.863 | 432 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | classify | 3/3 | 100 % |
| openai | current | interview | 90/90 | 100 % |
| openai | current | recall | 8/9 | 94 % |
| openai | current | time | 3/3 | 100 % |

## Variación entre repeticiones

Casos que unas veces aprueban y otras no:

| Proveedor | Configuración | Caso | Aprobados |
|---|---|---|---|
| openai | current | recall-user-instruction-applied | 2/3 |

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Coach solo ve las conversaciones previas de los casos si las busca, desde el 17 de diciembre de 2026 (GYM-287, ticket para que busque en conversaciones anteriores). En los informes anteriores no podía leerlas.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
