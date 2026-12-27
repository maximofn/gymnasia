---
name: android-test-phone
description: Hay un OnePlus 5 conectado por USB a wallabot para probar la app en Android real; cómo usarlo y qué trampas tiene
metadata:
  type: reference
---

Desde el 25 de diciembre de 2026 hay un **OnePlus 5 con Android 10** conectado por USB a
wallabot, con la depuración autorizada. El mantenedor lo deja para probar la app: úsalo tú
antes de pedirle pruebas nativas a él.

**Qué hay instalado:** `com.maximofn.gymnasia.staging` («Gymnasia Staging»), con las claves
de OpenAI, Anthropic y Google puestas por el mantenedor. Sus datos son de prueba. No
desinstales la app ni borres sus datos: se perderían las claves y tendría que volver a
escribirlas. Actualiza con `adb install -r` y un APK firmado con la misma clave.

**Cómo conectar:** `adb` no está en el `PATH`; está en
`~/.local/share/gymnasia-android/sdk/platform-tools/adb`. Comprueba primero `adb devices`:
si no aparece, está apagado o desconectado, y hay que pedírselo al mantenedor.

**Límites:**
- Es un móvil personal, con sus cuentas y aplicaciones. No abras otras aplicaciones, no
  captures su contenido y no borres nada sin permiso.
- Nunca leas, copies ni registres las claves. En Configuración → Proveedor IA no hagas
  capturas ni vuelques el texto de los campos.
- Haz capturas solo con Gymnasia en primer plano.
- Las llamadas a los proveedores gastan saldo real: las justas.

**Trampas de este móvil:**
- La pantalla se apaga a los 30 segundos y no tiene PIN. Para una prueba larga, sube
  `settings put system screen_off_timeout` y al terminar déjalo otra vez en `30000`.
- `uiautomator dump` lee la interfaz por `testID` (`resource-id`) y evita calcular posiciones.
  Con el teclado abierto, los botones cambian de sitio: vuelve a leer antes de tocar.
- En Ajustes, un gesto de desplazamiento que empieza sobre un campo de texto no mueve la
  pantalla: empieza en el borde (`x=20`).
- En el selector de archivos del sistema los toques simulados no funcionan; hay que moverse
  con las teclas de dirección e Intro. En el selector de fotos sí funcionan.
- Casi todas las aplicaciones están en el «Espacio oculto» del escritorio de OnePlus
  (lista de aplicaciones, deslizar de izquierda a derecha). Que no se vean no significa que
  no estén instaladas.
- Se apagaba solo a medianoche por el apagado programado (Ajustes → Utilidades), desactivado
  el 27 de diciembre de 2026.
- El sonido suele estar en silencio: se puede comprobar que llega un aviso, no que suene.

**Qué no cubre:** Android 10 no sirve para comprobar lo que cambia en versiones nuevas, como
el permiso de notificaciones (13), las alarmas exactas (12 y 14) o el borde a borde
obligatorio (15). Para la app de Google Play y para escuchar sonidos, hace falta el móvil del
mantenedor.

Para lo que se pueda probar en web, sigue siendo preferible [[qa-browser]].
