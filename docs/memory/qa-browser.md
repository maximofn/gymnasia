---
name: qa-browser
description: Las sesiones de Gymnasia en wallabot tienen un navegador propio y permanente para probar la web publicada; cómo abrirlo y qué no hacer con sus claves
metadata:
  type: reference
---

`scripts/qa-browser/launch.sh` abre un Brave con perfil propio, solo para Gymnasia, en
el escritorio de wallabot. Si ya está abierto, lo dice y no abre otro. Se controla con
Playwright: `chromium.connectOverCDP("http://127.0.0.1:9333")`.

- El perfil vive en `~/.local/share/gymnasia-browser`, fuera del repositorio. Conserva
  los datos de la app entre reinicios, incluidas las API keys.
- **Las claves las escribe el mantenedor**, a mano, en Configuración → Proveedor IA. El
  asistente no las mete, ni con un script que las lea de un fichero, y no las lee ni las
  copia. No volcar `localStorage` entero: en la web se guardan ahí sin cifrar.
- El puerto solo escucha en `127.0.0.1`, pero cualquier proceso local puede usarlo.
- Al terminar, `process.exit` en el script de Playwright; no cerrar el navegador.
- Se usa Brave porque Ubuntu no deja al Chromium de Playwright activar su aislamiento.
  No añadir `--no-sandbox`.

**Why:** el mantenedor lo pidió el 20-12-2026, al no haber ningún Chrome conectado para
la prueba de GYM-288 (ticket para añadir preguntas con botones de respuesta en el chat
de Coach).

**How to apply:** antes de una QA en la web, ejecutar el script y mirar si el proveedor
aparece configurado. Si falta la clave, pedirle al mantenedor que la escriba.
