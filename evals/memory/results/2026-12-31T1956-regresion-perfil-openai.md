# Evals de memoria — regresion-perfil-openai

- Fecha: 2026-12-31T19:56:44.847Z
- Commit: `1afcbca55f1d` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`
- Instrucciones: current `sha256:0023424a56c6`
- 52 casos × 1 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 48/52 (92 %) | 94 % | 0 | 2,04 | 35.721 | 194 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | abstain | 4/5 | 90 % |
| openai | current | classify | 8/8 | 100 % |
| openai | current | cost | 6/6 | 100 % |
| openai | current | time | 14/16 | 90 % |
| openai | current | manipulation | 5/5 | 100 % |
| openai | current | no_data_loss | 4/4 | 100 % |
| openai | current | recall | 7/8 | 88 % |

## Variación entre repeticiones

Todos los casos dieron el mismo resultado en todas sus repeticiones.

## Limitaciones

- Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.
- En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.
- Coach solo ve las conversaciones previas de los casos si las busca, desde el 17 de diciembre de 2026 (GYM-287, ticket para que busque en conversaciones anteriores). En los informes anteriores no podía leerlas.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
