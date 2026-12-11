---
type: guía operativa de Android
title: Configuración nativa, permisos y cuota Android
description: Contrato entre la intención Expo, el prebuild Android limpio y la inspección de APK/AAB de Production. Documenta permisos, cuota de AsyncStorage, sonidos nativos y alineación ELF de 16 KiB.
tags: [android, permissions, native-config, expo, asyncstorage, release]
verified:
  - by: openwiki/0.6.0
    at: 2026-12-11T00:48:00.866Z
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
generated: { by: "openwiki/0.6.0", at: "2026-12-11T00:48:00.866Z" }
---

# Configuración nativa, permisos y cuota Android

La configuración Android se verifica en fronteras distintas. `app.json` expresa la intención declarativa de Expo; `app.config.ts` la resuelve para una variante; el contrato nativo crea un proyecto Android desechable desde esa configuración; y la release examina el APK o AAB que se distribuirá. Un resultado correcto en una frontera no acredita las demás.

`apps/mobile/android/` está ignorado y es salida de `expo prebuild`, no una fuente editable de verdad. Un cambio directo allí desaparecerá en el siguiente prebuild limpio. Para cambiar un permiso, un recurso generado o una propiedad Gradle hay que modificar la configuración o un config plugin y actualizar la política y pruebas que definen el contrato.

```mermaid
flowchart TD
  Intent["app.json y app.config.ts"] --> PermissionGate["Check de permisos"]
  Dependencies["Manifests de dependencias"] --> PermissionGate
  Intent --> Prebuild["Prebuild Android limpio"]
  CapacityPlugin["Plugin de cuota AsyncStorage"] --> Prebuild
  PermissionGate --> SourceGate["Gates de fuente"]
  Prebuild --> SourceGate
  SourceGate --> Build["Compilar AAB y APK"]
  Build --> ArtifactCheck["Verificar artefactos"]
  ArtifactCheck --> Publish["Publicar AAB validado"]
```

*La cadena separa configuración declarativa, código nativo generado y binario distribuible; el manifest fusionado del artefacto es la evidencia de lo que se entrega.*

## Permisos: intención, merger y binario

La allowlist de `expo.android.permissions` tiene exactamente `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED` y `SCHEDULE_EXACT_ALARM`. Los bloqueos de `expo.android.blockedPermissions` son `USE_EXACT_ALARM`, `REQUEST_INSTALL_PACKAGES`, `RECORD_AUDIO` y `SYSTEM_ALERT_WINDOW`. `FOREGROUND_SERVICE` no está aprobado ni puede aparecer en el conjunto esperado del artefacto. Además, `expo-av` recibe `microphonePermission: false`: el producto reproduce avisos, no graba audio.

| Permiso explícito | Finalidad aprobada |
| --- | --- |
| `WAKE_LOCK` | Despertar el dispositivo para el aviso de fin de descanso. |
| `VIBRATE` | Vibración configurable del aviso. |
| `RECEIVE_BOOT_COMPLETED` | Reprogramar avisos después de reiniciar. |
| `SCHEDULE_EXACT_ALARM` | Programar el aviso exacto de descanso; el usuario lo concede desde Alarmas y recordatorios. |

`npm run check:android-permissions` normaliza tanto `android.permission.*` como la forma corta. Exige que la configuración coincida con la allowlist y que incluya todos los bloqueos. Después recorre `AndroidManifest.xml` bajo `node_modules` raíz y `apps/mobile/node_modules`, no sigue symlinks y omite ejemplos, tests e intermedios indicados por la política. Si no encuentra manifests, produce `scanner-empty`: ejecutar el check sin `npm ci` no acredita las contribuciones de las dependencias.

Una entrada `<uses-permission tools:node="remove">` no declara el permiso: instruye al *manifest merger* para retirarlo. Por eso el scanner no la cuenta como contribución. `acknowledgedContributors` solo reconoce que se ha revisado un origen —ahora `react-native`— y evita el diagnóstico `dependency-contribution`; no autoriza el permiso resultante. En particular, el manifest debug de React Native puede aportar `SYSTEM_ALERT_WINDOW`, que sigue prohibido en Production.

El check de dependencias es preventivo, no evidencia del producto final. Durante la verificación de release, el manifest extraído de cada APK/AAB se rechaza si contiene un permiso bloqueado o si su conjunto completo no coincide exactamente con `expectedArtifactPermissions`. Este último conjunto es mayor que los cuatro permisos explícitos porque incluye aportaciones revisadas del merger, como permisos de red, notificaciones, biometría y launchers. La inspección acredita declaraciones empaquetadas, no que el usuario haya concedido un permiso ni que una alarma funcione en un dispositivo.

## De Expo al contrato de prebuild

`app.config.ts` parte de `app.json` y exige `APP_ENV` en `development`, `staging` o `production`. Para la variante resuelta fija nombre, identificador de paquete, canal de política y namespace de almacenamiento. También elimina la entrada estática de `expo-notifications` y la reinserta con los ficheros del catálogo `notifications/notificationSounds.json`. En Production el paquete es `com.maximofn.gymnasia`, el canal es `Production` y el modo de proveedor es `byok`; el verificador del binario contrasta esos valores empaquetados.

Cambiar un plugin, una dependencia con configuración nativa, un sonido o el configurador dinámico puede modificar Android aunque el diff sea TypeScript o JSON. El catálogo aprobado contiene exactamente `ascending.wav`, `beep.wav`, `bell.wav`, `buzzer.wav` y `rest_finished.wav`.

`npm run check:android-native-config` copia `apps/mobile` a un temporal, excluyendo `.expo`, `android`, `ios`, `dist` y `node_modules`; enlaza las dependencias instaladas y ejecuta allí:

```bash
expo prebuild --platform android --clean --no-install
```

El proceso usa `APP_ENV=production`, `CI=1` y `EXPO_NO_GIT_STATUS=1`. No instala dependencias ni escribe el checkout; borra el temporal, salvo al solicitar explícitamente conservarlo. Así no reutiliza un directorio Android residual.

No compara un snapshot completo del proyecto generado: compara decisiones semánticas en `scripts/android-native-config/policy.json`.

| Salida de prebuild | Invariante aplicada |
| --- | --- |
| `AndroidManifest.xml` fuente | Conjuntos exactos de permisos declarados y retiradas `tools:node="remove"`; ausencia de permisos fuente prohibidos. |
| `application` y `.MainActivity` | `enableOnBackInvokedCallback=false`, atributos de actividad y marcadores Kotlin revisados. |
| `res/raw` | Exactamente los cinco WAV aprobados. |
| `gradle.properties` | Una sola definición de `AsyncStorage_db_size_in_MB=64` y de `android.enableMinifyInReleaseBuilds=true`. |
| Salida de `expo prebuild` | Solo advertencias que satisfagan `allowedPrebuildWarnings`. |

El extractor considera advertencia una línea que empieza por `!`, `»`, `⚠`, `warning` o `warn`. La allowlist está vacía, de modo que cualquier advertencia detectada da `prebuild-warning`. Investigue la deriva concreta de Expo, Gradle o el plugin; no la oculte ampliando un patrón genérico.

## Cuota de AsyncStorage

El plugin `withAsyncStorageCapacity.cjs` elimina cualquier valor previo de `AsyncStorage_db_size_in_MB` de los resultados Gradle y añade `64`. Según su contrato, AsyncStorage 2.x usa por defecto 6 MiB en Android y el almacén principal, su snapshot de recuperación y otras particiones locales comparten esa cuota. El cambio eleva el límite generado a 64 MiB sin sustituir, migrar ni borrar la base de datos, y no reserva espacio libre en el teléfono.

Es una propiedad Gradle del proyecto Android generado: no es un permiso, no es una cuota web y no se aplica a Expo Go. La política exige una única aparición con el valor exacto, por lo que detecta ausencia, retorno a 6 MiB y duplicados. La segunda propiedad Gradle comprobada, `android.enableMinifyInReleaseBuilds=true`, corresponde a la reducción R8 de la build de release y es independiente de la cuota.

Para validar una actualización de cuota en un teléfono sin invalidar la evidencia de persistencia, instale la build nueva sobre una instalación existente con el mismo paquete, conserve sus datos, persista una operación y reinicie. Desinstalar o borrar datos formula otra prueba y no prueba continuidad. La propiedad configurada tampoco acredita capacidad efectiva, recuperación ante un almacenamiento lleno ni comportamiento de runtime.

## APK/AAB: verificación y alineación nativa

La release construye primero el AAB y después el APK en el runner de compilación. Sus binarios se transfieren a cuarentena y un runner independiente ejecuta `verify:production-artifact` para cada leg. Solo el AAB validado se usa para el envío a Play; el APK validado es el instalable directo. La verificación liga el resultado a evidencia de fuente y snapshot de política, y rechaza artefactos con tipo, tamaño, nombre, identidad Android, SDK, versión, firma o configuración empaquetada inesperados.

Para AAB el script verifica el SHA-256 y versión fijada de `bundletool`, ejecuta su validación, extrae el manifest y comprueba firma JAR/certificado. Para APK usa `apkanalyzer` para el manifest, `apksigner` para el certificado y `aapt2` para los recursos compilados. Ambos comprueban el conjunto exacto de sonidos; el AAB también detecta aliases `assets_` duplicados comparando sus bytes. El AAB debe incluir además el mapping de R8.

```mermaid
flowchart TD
  Candidate["SHA de Production validado"] --> Compile["AAB primero y APK después"]
  Compile --> Quarantine["Binarios en cuarentena"]
  Quarantine --> VerifyAAB["Verificar AAB"]
  Quarantine --> VerifyAPK["Verificar APK"]
  VerifyAAB --> AABChecks["Manifest firma sonidos ELF"]
  VerifyAPK --> APKChecks["Manifest firma sonidos ELF"]
  AABChecks --> Validated["Evidencia y assets validados"]
  APKChecks --> Validated
  Validated --> Play["Solo AAB a Play"]
```

*Los dos artefactos se inspeccionan independientemente antes de que el AAB pueda enviarse a Play.*

También se inspeccionan las `.so` de `arm64-v8a` y `x86_64` para páginas de 16 KiB. Todo segmento ELF `PT_LOAD` debe estar alineado a por lo menos 16 KiB. En el APK, que se instala directamente, una biblioteca además debe estar sin comprimir y su offset de datos ZIP debe ser múltiplo de 16 KiB; un AAB no requiere este layout ZIP porque Play genera los APK. La ausencia de bibliotecas de 64 bits, ELF ilegible o ZIP64 no admitido falla cerradamente, no aprueba por omisión.

## Operación y cambio seguro

Con dependencias instaladas, ejecute los controles focalizados desde la raíz:

```bash
npm ci
npm run test:android-permissions
npm run check:android-permissions
npm run test:android-native-config
npm run check:android-native-config
npm run test:production-release
```

Los tests de permisos ejercitan el contrato real, códigos de infracción, walker de manifests, contribuyentes reconocidos y la semántica de `tools:node="remove"`. Los de configuración nativa verifican conjuntos exactos, atributos y marcadores de `MainActivity`, sonidos, advertencias y las propiedades Gradle ausentes, incorrectas o duplicadas. `native-alignment.test.mjs` usa fixtures ZIP/ELF para distinguir AAB y APK, segmentos de 4 KiB, bibliotecas comprimidas, offsets no alineados y fallos cerrados. Son guardrails deterministas: no sustituyen las pruebas Android en dispositivo.

| Señal | Acción segura |
| --- | --- |
| `config-drift` o `config-missing-block` | Alinear `app.json` y la política; no retirar el gate. |
| `dependency-contribution` | Revisar el manifest de la dependencia; reconocer el contribuidor no autoriza el binario. |
| `scanner-empty` | Ejecutar `npm ci` y repetir el check. |
| `source-permissions`, `removal-directives` o `forbidden-source-permission` | Revisar configuración, plugin y semántica del merger. |
| `gradle-property` | Corregir plugin o política hasta tener una única cuota de 64 MiB y R8 habilitado. |
| `prebuild-warning`, `main-activity-*` o `notification-sounds` | Investigar la deriva específica, no ampliar una allowlist genérica. |
| `permission` o `artifact-permissions` | Detener la release: el manifest distribuible no satisface el contrato. |
| `native-alignment` o `native-alignment-missing` | Detener la release e investigar `.so` y empaquetado. |

Un cambio intencionado actualiza en la misma revisión la fuente declarativa, las políticas afectadas y sus tests. Si cambia permisos, revise el inventario de datos, privacidad y declaraciones de Play; después genere un artefacto Production y ejecute una prueba física dirigida de la función afectada. Esa prueba confirma runtime, pero no reemplaza los controles de configuración y binario.

Consulte [Build, release y estrategia de validación](build-release-and-testing.md) para el flujo de publicación, [Estado local, cachés y copias de seguridad](../mobile/local-state-and-backup.md) para persistencia y recuperación, y [VivaGym y actualizaciones](../integrations/vivagym-and-updates.md) para integraciones ante actualizaciones.
