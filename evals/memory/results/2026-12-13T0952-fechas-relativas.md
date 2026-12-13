# Evals de memoria — fechas-relativas

- Fecha: 2026-12-13T09:52:59.373Z
- Commit: `c9e7c58183cd` (con cambios sin commitear)
- Modelos: openai `gpt-6-luna`, anthropic `claude-haiku-5-5`
- Instrucciones: current `sha256:5960c03e8124`
- 6 casos × 3 repeticiones

## Resultado global

| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |
|---|---|---|---|---|---|---|---|
| openai | current | 18/18 (100 %) | 100 % | 0 | 2,22 | 26.875 | 248 |
| anthropic | current | 18/18 (100 %) | 100 % | 0 | 1,83 | 45.510 | 188 |

## Por categoría

| Proveedor | Configuración | Categoría | Aprobados | Nota media |
|---|---|---|---|---|
| openai | current | time | 18/18 | 100 % |
| anthropic | current | time | 18/18 | 100 % |

## Variación entre repeticiones

Todos los casos dieron el mismo resultado en todas sus repeticiones.

## Limitaciones

- El filtro sanitario de la app no participa: se mide cómo usa Coach la memoria, no el filtro. Varios casos tratan lesiones, así que en la app real algunas respuestas pueden diferir.
- La memoria actual no guarda fechas: `recordedAt` de los casos no llega a Coach en las configuraciones `none` y `current`.
- Las conversaciones previas de los casos no llegan a Coach en estas configuraciones: hoy no puede leer otros hilos.
- Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.
