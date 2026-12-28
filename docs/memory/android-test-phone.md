---
name: android-test-phone
description: Hay dos móviles Android conectados por USB a wallabot (OnePlus 5 con Android 10 y OnePlus One con Android 6.0.1) para pruebas; cómo usarlos y qué trampas tienen
metadata:
  type: reference
---

Hay **dos móviles Android conectados por USB a wallabot**, ambos con la depuración
autorizada y sin bloqueo de pantalla. El mantenedor los deja para probar la app: úsalos tú
antes de pedirle pruebas nativas a él.

**Dispositivos disponibles:**
- **OnePlus 5** (`model:ONEPLUS_A5000`, Android 10 / API 29, `arm64-v8a`), conectado desde
  el 25 de diciembre de 2026. Tiene instalada `com.maximofn.gymnasia.staging` («Gymnasia
  Staging»), con las claves de OpenAI, Anthropic y Google puestas por el mantenedor. Sus
  datos son de prueba. No desinstales la app ni borres sus datos: se perderían las claves y
  tendría que volver a escribirlas. Actualiza con `adb -s <serial> install -r` y un APK
  firmado con la misma clave.
- **OnePlus One** (`model:A0001` / `bacon`, Android 6.0.1 / API 23, `armeabi-v7a`), añadido
  el 28 de diciembre de 2026. Sin Gymnasia instalada. Configurado en «Sin seguridad» (sin
  pantalla de bloqueo ni PIN) para poder despertarlo siempre con `KEYCODE_WAKEUP`.

**Cómo conectar:** `adb` no está en el `PATH`; está en
`~/.local/share/gymnasia-android/sdk/platform-tools/adb`. Comprueba primero `adb devices -l`
para identificar cada equipo por su `model:` (`ONEPLUS_A5000` o `A0001`) y **pasa siempre
`-s <serial>`** a cada comando `adb`, porque con dos dispositivos conectados `adb` sin
`-s` falla. Si alguno no aparece, está apagado o desconectado y hay que pedírselo al
mantenedor.

**Límites:**
- Aplica la misma precaución a ambos móviles: no abras otras aplicaciones personales, no
  captures su contenido y no borres nada sin permiso.
- Nunca leas, copies ni registres las claves. En Configuración → Proveedor IA no hagas
  capturas ni vuelques el texto de los campos.
- Haz capturas solo con Gymnasia en primer plano.
- Las llamadas a los proveedores gastan saldo real: las justas.

**Trampas del OnePlus 5:**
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

**Trampas del OnePlus One:**
- La pantalla también se apaga a los 30 segundos (`screen_off_timeout=30000`) y no tiene
  bloqueo de pantalla («Sin seguridad»), así que al enviar `KEYCODE_WAKEUP` entra directo sin
  deslizar ni introducir PIN.
- `uiautomator dump` se queda colgado en Android 6.0.1; para inspeccionar la pantalla usa
  `screencap -p` o `dumpsys window`.
- Al estar en Android 6.0.1 (API 23) y 32 bits (`armeabi-v7a`), queda por debajo del
  `minSdkVersion` actual de Expo/React Native (API 24+), por lo que no admite instalar el
  APK actual de Gymnasia tal cual mientras mantenga esa versión de Android.

**Qué no cubren:** ninguno de los dos sirve para comprobar lo que cambia en versiones nuevas
de Android, como el permiso de notificaciones (13), las alarmas exactas (12 y 14) o el borde
a borde obligatorio (15). Para la app de Google Play y para escuchar sonidos, hace falta el
móvil del mantenedor.

Para lo que se pueda probar en web, sigue siendo preferible [[qa-browser]].
