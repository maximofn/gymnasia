# Archivos

- [Proxy Anthropic y frontera de transporte](anthropic-proxy.md) - Proxy FastAPI local y opcional para depurar en web la API Messages de Anthropic. Delimita el reenvío de credenciales y SSE frente al runtime publicado, que no lo usa.
- [Tablero de arquitectura y sincronización con Linear](architecture-board.md) - Documenta el tablero estático versionado que refleja Linear, su consulta auxiliar a GitHub y la conciliación y publicación revisables. Distingue el espejo editorial y los planes históricos de los contratos y el runtime ejecutable actuales.
- [Worker de feedback e incidencias verificables](feedback-worker.md) - Worker opcional de Cloudflare que recibe feedback confirmado, aplica validación, privacidad, límites de abuso e idempotencia, y crea incidencias de GitHub verificables. La aplicación local-first sigue funcionando si el canal no está configurado o falla.
