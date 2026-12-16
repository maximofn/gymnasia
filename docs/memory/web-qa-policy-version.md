---
name: web-qa-policy-version
description: La web puede usar instrucciones de Coach antiguas; comprobar la versión activa antes de dar por buena una QA en el navegador
metadata:
  type: project
---

La web publicada no puede descargar la política firmada (GitHub Releases no envía
cabeceras CORS) y, si el navegador ya tenía una copia guardada, la conserva aunque la
web incluya otra más nueva. Lo arregla GYM-292 (ticket para usar las instrucciones de
Coach más recientes cuando la web no puede descargarlas).

**Why:** el 16-12-2026 la sesión de QA seguía con las instrucciones de agosto
(2026.08.3) y las pruebas de Coach no validaban las nuevas. El síntoma fue que el
saludo seguía costando 4 llamadas.

**How to apply:** hasta que se cierre ese ticket, para probar instrucciones nuevas en
la web: publicar `gymnasia-web` después de promocionar a Production, borrar solo la clave
`gymnasia.mobile.signed_policy.cache.v1` de `localStorage`, recargar y confirmar la
versión en Ajustes → Trazas. Relacionado: [[policy-promotion-exact-commit]].
