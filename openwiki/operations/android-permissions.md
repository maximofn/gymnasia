---
type: guía operativa de Android
title: Configuración nativa, permisos y cuota Android
description: Contrato entre la configuración Expo, el proyecto Android generado, el manifest fusionado y el artefacto distribuible. Describe los permisos, la retirada de servicios de expo-audio, la cuota de AsyncStorage y los controles que evitan su deriva.
tags: [android, permissions, native-config, expo, asyncstorage, release]
sources:
  - id: openwiki-source-0b86c93537ee4ff0031996d7
    resource: repo://.github/workflows/build-apk.yml
  - id: openwiki-source-a6ba9053969a3e00cd971742
    resource: repo://apps/mobile/app.config.ts
  - id: openwiki-source-3de323c9f3752d72d82de839
    resource: repo://apps/mobile/app.json
  - id: openwiki-source-e6092e57680c1313a5efe04e
    resource: repo://apps/mobile/notifications/notificationSounds.json
  - id: openwiki-source-5dfa33a219815904c9a1abec
    resource: repo://apps/mobile/plugins/withAsyncStorageCapacity.cjs
  - id: openwiki-source-d19c0ef667ab7570f8f3b36f
    resource: repo://apps/mobile/plugins/withoutAudioServices.cjs
  - id: openwiki-source-365420acf5275e09131fb6f5
    resource: repo://docs/architecture/android-native-config.md
  - id: openwiki-source-2d655b45e3cde056bceb5bed
    resource: repo://docs/legal/play-declarations.md
  - id: openwiki-source-eabbb9df6bf2993bf11b4c2d
    resource: repo://scripts/android-native-config/native-config.mjs
  - id: openwiki-source-11d434466432a7f5b120a19d
    resource: repo://scripts/android-native-config/native-config.test.mjs
  - id: openwiki-source-f216a5859a78da7068bbbf84
    resource: repo://scripts/android-native-config/policy.json
  - id: openwiki-source-04670a0f0e5b5511e325ee46
    resource: repo://scripts/android-permissions/permissions.mjs
  - id: openwiki-source-c657bdb933b7ed64c860ab05
    resource: repo://scripts/android-permissions/permissions.test.mjs
  - id: openwiki-source-64cfb10f64bc60a5e55e4ded
    resource: repo://scripts/android-permissions/policy.json
  - id: openwiki-source-913526c7e32c0e351cbf2431
    resource: repo://scripts/data-inventory/inventory.json
  - id: openwiki-source-f807c3c379c670c5871c2b49
    resource: repo://scripts/data-inventory/inventory.mjs
  - id: openwiki-source-e1969774345d15692b61b8cc
    resource: repo://scripts/production-release/native-alignment.mjs
  - id: openwiki-source-9871ed1a146f477133475b4a
    resource: repo://scripts/production-release/native-alignment.test.mjs
  - id: openwiki-source-7718d8047e7c1e0a6137f6de
    resource: repo://scripts/production-release/policy.json
  - id: openwiki-source-24a206e2ad72f4f0a1502c09
    resource: repo://scripts/production-release/production-release.mjs
  - id: openwiki-source-a43fcdd54439cd4258ab69e4
    resource: repo://scripts/production-release/verify-artifact.mjs
verified:
  - by: openwiki/0.6.0
    at: 2026-12-26T14:30:58.463Z
generated: { by: "openwiki/0.6.0", at: "2026-12-26T14:30:58.463Z" }
---

# Configuración nativa, permisos y cuota Android

Android se controla en cuatro fronteras que no son intercambiables:

1. **Configuración Expo:** `app.json` es la intención estática y `app.config.ts` la resuelve para una variante.
2. **Proyecto generado:** `expo prebuild` produce un `AndroidManifest.xml` fuente, recursos y Gradle. `apps/mobile/android/` está ignorado: es salida desechable, no una fuente que se deba editar.
3. **Manifest fusionado:** el merger puede incorporar declaraciones de las dependencias y aplicar las directivas `tools:node="remove"`.
4. **Artefacto distribuible:** APK/AAB contiene el resultado empaquetado que debe inspeccionarse antes de publicar.

Un check de configuración o de prebuild no demuestra el comportamiento en hardware; tampoco prueba que un usuario haya concedido un permiso. El AAB/APK acredita lo empaquetado, y una prueba física acredita el runtime de la función afectada.

```mermaid
flowchart TD
  Config["app.json y app.config.ts"] --> PermissionCheck["Check de permisos"]
  Dependencies["Manifests de dependencias"] --> PermissionCheck
  Config --> Prebuild["Prebuild Android limpio"]
  AudioPlugin["Plugin sin servicios de audio"] --> Prebuild
  StoragePlugin["Plugin de cuota AsyncStorage"] --> Prebuild
  Prebuild --> NativeContract["Contrato del proyecto generado"]
  PermissionCheck --> Build["Compilación Production"]
  NativeContract --> Build
  Build --> ArtifactCheck["Manifest y recursos del APK o AAB"]
```

*La configuración y los manifests de dependencias condicionan el prebuild, pero el chequeo final del artefacto es la frontera que observa lo distribuible.*

## Permisos y retirada de `expo-audio`

La lista explícita `expo.android.permissions` contiene exactamente `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED` y `SCHEDULE_EXACT_ALARM`. La lista `expo.android.blockedPermissions` bloquea `USE_EXACT_ALARM`, `REQUEST_INSTALL_PACKAGES`, `RECORD_AUDIO`, `SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE` y `FOREGROUND_SERVICE_MEDIA_PLAYBACK`. `app.config.ts` conserva esas bases de `app.json` y cambia el identificador de paquete según el `APP_ENV` obligatorio (`development`, `staging` o `production`).

| Permiso permitido | Finalidad aprobada |
| --- | --- |
| `WAKE_LOCK` | Despertar el dispositivo para el aviso de fin de descanso. |
| `VIBRATE` | Vibración configurable del aviso. |
| `RECEIVE_BOOT_COMPLETED` | Reprogramar avisos tras reiniciar. |
| `SCHEDULE_EXACT_ALARM` | Programar el aviso exacto de descanso. |

`expo-audio` se configura con `microphonePermission: false` y `recordAudioAndroid: false`, pero su propio manifest declara permisos y dos servicios de primer plano para controles y grabación que la aplicación no usa. Los bloqueos neutralizan los permisos en el merger. Además, `withoutAudioServices.cjs` asegura el espacio de nombres `tools`, elimina cualquier declaración previa de los dos servicios y añade para ambos `tools:node="remove"`:

- `expo.modules.audio.service.AudioControlsService`
- `expo.modules.audio.service.AudioRecordingService`

Por tanto, los bloqueos y el plugin son defensas complementarias: uno trata permisos y el otro servicios. El contrato nativo exige las seis directivas de retirada de permisos y los dos servicios retirados; que aparezcan como directivas en el manifest **fuente** no equivale a que sigan presentes en el manifest fusionado.

## Gate de configuración y dependencias

`npm run check:android-permissions` lee `app.json`, normaliza tanto `android.permission.*` como la forma corta y contrasta la configuración con `scripts/android-permissions/policy.json`. Falla si un permitido falta o sobra (`config-drift`), si un bloqueado se declara (`config-blocked`) o si falta un bloqueo (`config-missing-block`). La política también conserva el motivo de cada permiso.

Después recorre los `AndroidManifest.xml` bajo `node_modules` y `apps/mobile/node_modules`; no sigue enlaces simbólicos y omite las rutas de ejemplos, tests e intermedios configuradas. Si no encuentra ninguno, falla con `scanner-empty`: ejecutar este gate sin dependencias instaladas no acredita las contribuciones de terceros.

Una etiqueta `<uses-permission tools:node="remove">` es una instrucción para el merger, no una declaración, y el escáner no la cuenta. Si una dependencia no reconocida aporta un permiso bloqueado se informa `dependency-contribution`. `acknowledgedContributors` solo silencia ese diagnóstico para un origen revisado —actualmente `expo-audio` o `react-native`—; no autoriza que el permiso sobreviva al merger ni cambia el conjunto admisible del artefacto.

La política enumera también los extras esperados del merger y un conjunto exacto de permisos del artefacto. Este conjunto incluye aportaciones revisadas de dependencias, por ejemplo red, notificaciones, cámara, almacenamiento, audio, biometría y permisos de launcher, y excluye los seis permisos bloqueados. La comprobación del APK/AAB debe seguir siendo la evidencia decisiva sobre el manifest fusionado.

## Contrato del prebuild limpio

`npm run check:android-native-config` crea una copia temporal de `apps/mobile` y excluye `.expo`, `android`, `ios`, `dist` y `node_modules`; enlaza las dependencias instaladas y ejecuta:

```bash
expo prebuild --platform android --clean --no-install
```

Lo hace con `APP_ENV=production`, `CI=1` y `EXPO_NO_GIT_STATUS=1`, sin instalar dependencias ni modificar el checkout. El directorio temporal se borra salvo que se solicite conservarlo, por lo que no reutiliza el Android ignorado.

No compara un snapshot opaco del árbol generado. Evalúa en cambio el contrato semántico de `scripts/android-native-config/policy.json`:

| Salida del prebuild | Invariante |
| --- | --- |
| Manifest fuente | Conjuntos exactos de permisos declarados, directivas de retirada y servicios retirados; ausencia de permisos prohibidos como declaraciones. |
| `application` y `.MainActivity` | `enableOnBackInvokedCallback=false`, atributos de actividad y marcadores Kotlin definidos por la política. |
| `res/raw` | Exactamente `ascending.wav`, `beep.wav`, `bell.wav`, `buzzer.wav` y `rest_finished.wav`. |
| `gradle.properties` | Una sola definición de `AsyncStorage_db_size_in_MB=64` y otra de `android.enableMinifyInReleaseBuilds=true`. |
| Salida de prebuild | Solo advertencias que coincidan con `allowedPrebuildWarnings`; actualmente la allowlist está vacía. |

El extractor identifica líneas iniciadas por `!`, `»`, `⚠`, `warning` o `warn`. Una advertencia nueva produce `prebuild-warning`; debe investigarse y, si es intencionada, aprobarse específicamente, no ocultarse mediante un patrón amplio.

## Cuota de AsyncStorage

`withAsyncStorageCapacity.cjs` elimina cualquier propiedad previa `AsyncStorage_db_size_in_MB` de los resultados Gradle y añade el único valor `64`. El plugin documenta que AsyncStorage 2.x parte de 6 MiB en Android y que el almacén principal, su snapshot de recuperación y otras particiones locales comparten esa cuota. Cambiarla no migra ni borra la base de datos, no reserva espacio en el teléfono y no es un permiso.

La política detecta ausencia, el retorno a 6 MiB o duplicados. También verifica R8 mediante `android.enableMinifyInReleaseBuilds=true`, una propiedad independiente de la cuota. Estas propiedades se aplican al proyecto generado: no modifican Expo Go ni una ejecución web, y su presencia no acredita la capacidad efectiva ni la recuperación ante almacenamiento lleno.

Para una prueba de actualización en dispositivo, instale la nueva build sobre datos existentes con el mismo paquete, escriba una operación y reinicie. Desinstalar o borrar los datos prueba otro escenario y no la continuidad de la persistencia.

## Privacidad, declaración y operación

El inventario de datos consume la política de permisos: exige una clasificación `permissionDataSafetyImpact` para cada permiso permitido y `mergedManifestDataSafetyImpact` para cada extra relevante esperado del merger. Un cambio de permisos obliga a actualizar ese inventario, revisar la política y declaraciones de Play y recorrer el checklist de privacidad; los permisos permitidos actuales se clasifican como sin impacto de Data safety y cámara/almacenamiento aportados por el merger se clasifican como fotos y vídeos.

Con dependencias instaladas, la secuencia focalizada es:

```bash
npm ci
npm run test:android-permissions
npm run check:android-permissions
npm run test:android-native-config
npm run check:android-native-config
npm run check:data-inventory
npm run test:data-inventory
npm run check:legal
npm run test:legal
npm run test:production-release
```

Los tests de permisos cubren el contrato real, cada código de infracción, el recorrido de manifests, contribuyentes reconocidos y que `tools:node="remove"` no declara un permiso. Los tests del contrato nativo cubren conjuntos exactos, atributos y marcadores de `MainActivity`, sonidos, warnings, servicios de `expo-audio` retirados y propiedades Gradle ausentes, incorrectas o duplicadas, incluida la cuota de 6 MiB. Son guardrails de fuente y generación; no sustituyen una prueba Android en dispositivo ni la inspección del APK/AAB de Production.

Ante `config-drift` o `config-missing-block`, alinee fuente y política; ante `dependency-contribution`, revise el manifest y el resultado fusionado antes de reconocer el origen; ante `scanner-empty`, instale dependencias. Ante `removed-services`, `removal-directives`, `source-permissions`, `gradle-property` o `prebuild-warning`, corrija el plugin o la política y repita el prebuild limpio. Si el artefacto no satisface su conjunto exacto de permisos, detenga la release.

Un cambio intencionado de esta superficie actualiza en la misma revisión la fuente declarativa, plugins, políticas, pruebas e inventario afectados. Antes de publicar, genere y verifique el artefacto Production y valide físicamente la función modificada; ni el prebuild ni las pruebas web sustituyen esa validación.

Consulte [Build, release y estrategia de validación](build-release-and-testing.md) para la publicación, [Estado local, cachés y copias de seguridad](../mobile/local-state-and-backup.md) para persistencia y recuperación, y [VivaGym y actualizaciones](../integrations/vivagym-and-updates.md) para integraciones ante actualizaciones.
