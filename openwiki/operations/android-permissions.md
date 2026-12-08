---
type: guía operativa de Android
title: Configuración nativa, permisos y cuota Android
description: Contrato entre la configuración Expo, el prebuild Android y los artefactos APK/AAB de Production. Explica los permisos publicables, la cuota nativa de AsyncStorage, la alineación de librerías y los controles que detectan deriva en cada frontera.
tags: [android, permissions, native-config, expo, asyncstorage, release]
verified:
  - by: openwiki/0.6.0
    at: 2026-12-08T19:51:36.183Z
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
  - id: openwiki-source-7718d8047e7c1e0a6137f6de
    resource: repo://scripts/production-release/policy.json
  - id: openwiki-source-24a206e2ad72f4f0a1502c09
    resource: repo://scripts/production-release/production-release.mjs
  - id: openwiki-source-a43fcdd54439cd4258ab69e4
    resource: repo://scripts/production-release/verify-artifact.mjs
generated: { by: "openwiki/0.6.0", at: "2026-12-08T19:51:36.183Z" }
---

# Configuración nativa, permisos y cuota Android

La configuración Android tiene fronteras deliberadamente diferentes: `app.json` expresa la intención declarativa de Expo, `app.config.ts` la resuelve para una variante, el contrato nativo ejecuta un prebuild limpio y la release inspecciona el binario producido. Un check de fuente, un prebuild, la inspección de un artefacto y una prueba física responden preguntas distintas; ninguno sustituye a los demás.

`apps/mobile/android/` es salida ignorada de `expo prebuild`, no fuente de verdad. No se debe corregir allí un permiso ni la cuota: un prebuild limpio puede eliminar el cambio. La modificación debe ocurrir en la configuración o en un config plugin, acompañada por la política y los tests que correspondan.

```mermaid
flowchart TD
  Intent["app.json y app.config.ts"] --> PermissionCheck["Check de permisos"]
  Dependencies["Manifests de dependencias"] --> PermissionCheck
  Intent --> Prebuild["Prebuild Android limpio"]
  CapacityPlugin["Plugin de cuota AsyncStorage"] --> Prebuild
  PermissionCheck --> SourceGate["Gates de fuente"]
  Prebuild --> SourceGate
  SourceGate --> Build["Compilar AAB y APK"]
  Build --> ArtifactCheck["Verificación independiente"]
  ArtifactCheck --> Publish["Publicar AAB validado"]
```

*La cadena separa intención, generación y producto distribuible: el manifest del APK/AAB, no un manifest de checkout, determina lo que se entrega.*

## Permisos: mínimo privilegio y manifest merger

La allowlist de `expo.android.permissions` contiene exactamente `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED` y `SCHEDULE_EXACT_ALARM`. `expo.android.blockedPermissions` debe contener `USE_EXACT_ALARM`, `REQUEST_INSTALL_PACKAGES`, `RECORD_AUDIO` y `SYSTEM_ALERT_WINDOW`. `FOREGROUND_SERVICE` no está aprobado en la configuración, ni en el conjunto esperado del artefacto. Además, `expo-av` recibe `microphonePermission: false`: la aplicación reproduce avisos, no graba audio.

| Permiso explícito | Finalidad aprobada |
| --- | --- |
| `WAKE_LOCK` | Despertar el dispositivo para el aviso de fin de descanso. |
| `VIBRATE` | Vibración configurable del aviso. |
| `RECEIVE_BOOT_COMPLETED` | Reprogramar avisos tras reiniciar. |
| `SCHEDULE_EXACT_ALARM` | Programar el aviso exacto de descanso. |

`npm run check:android-permissions` normaliza las formas corta y `android.permission.*`, exige que la configuración coincida con la allowlist y que incluya todos los bloqueos. Después recorre los `AndroidManifest.xml` bajo `node_modules` raíz y `apps/mobile/node_modules`, sin seguir enlaces simbólicos y omitiendo ejemplos, tests e intermedios configurados en la política. Si no encuentra ningún manifest, falla con `scanner-empty`: ejecutar el check sin `npm ci` no acredita las contribuciones de las dependencias.

El diagnóstico `dependency-contribution` señala una dependencia no reconocida que aporta un permiso bloqueado. `acknowledgedContributors` solamente reconoce un origen ya revisado —actualmente `react-native`—; no autoriza el permiso en el binario. Una entrada `tools:node="remove"` tampoco es una declaración del permiso: ordena al *manifest merger* retirarlo. Por ello, el escaneo del checkout ni un `grep` del manifest generado son evidencia del manifest final.

La verificación de Production extrae el manifest de cada APK o AAB y rechaza tanto permisos bloqueados como cualquier conjunto distinto de `expectedArtifactPermissions`. Ese conjunto exacto incluye contribuciones revisadas de dependencias, por lo que es mayor que los cuatro permisos explícitos. Esta comprobación acredita las declaraciones empaquetadas; no demuestra que el usuario haya concedido permisos ni que una alarma se ejecute correctamente en un dispositivo.

## Configuración Expo y contrato de prebuild

`app.config.ts` toma `app.json` como base y requiere un `APP_ENV` conocido. Según la variante, fija nombre, `applicationId`, canal de política y espacio de nombres de almacenamiento; también vuelve a insertar `expo-notifications` con el catálogo de sonidos. Cambiar un plugin, una dependencia con configuración nativa, los sonidos o el configurador dinámico cambia el contrato Android aunque el diff sea TypeScript o JSON.

`npm run check:android-native-config` copia `apps/mobile` a un directorio temporal, excluyendo `.expo`, `android`, `ios`, `dist` y `node_modules`; enlaza las dependencias ya instaladas y ejecuta allí:

```bash
expo prebuild --platform android --clean --no-install
```

El proceso usa `APP_ENV=production`, `CI=1` y `EXPO_NO_GIT_STATUS=1`. No instala dependencias ni modifica el checkout, y elimina el temporal salvo que se solicite conservarlo. Así comprueba la salida presente de Expo y de los plugins, sin confiar en un árbol nativo residual.

La política contrasta productos semánticos, no un snapshot completo del árbol generado:

| Producto de prebuild | Invariante |
| --- | --- |
| Manifest fuente | Conjuntos exactos de permisos declarados y de directivas `tools:node="remove"`; ausencia de permisos fuente prohibidos. |
| `application` y `.MainActivity` | `enableOnBackInvokedCallback=false`, atributos de actividad y marcadores Kotlin revisados. |
| `res/raw` | Exactamente los WAV de notificación aprobados. |
| `gradle.properties` | Una sola propiedad `AsyncStorage_db_size_in_MB=64`. |
| Salida del comando | Solo advertencias que coincidan con `allowedPrebuildWarnings`. |

Las advertencias se identifican por líneas que empiezan por `!`, `»`, `⚠`, `warning` o `warn`. La allowlist actual está vacía: una advertencia detectada falla como `prebuild-warning`. No se debe resolver ampliando un patrón genérico; hay que investigar el cambio concreto de Expo, Gradle o del plugin.

## Cuota de AsyncStorage

El plugin `withAsyncStorageCapacity.cjs` elimina valores anteriores de `AsyncStorage_db_size_in_MB` y añade `64` durante el prebuild. El propio plugin documenta que AsyncStorage 2.x usa 6 MiB por defecto en Android y que el almacén principal, su snapshot de recuperación y las otras particiones locales comparten esa cuota. El ajuste eleva el máximo generado a 64 MiB sin migrar, reemplazar ni borrar la base de datos; no reserva espacio libre en el dispositivo.

Es una propiedad Gradle del binario Android generado, no un permiso ni una cuota web, y no aplica a Expo Go. Para comprobar una actualización de cuota sin invalidar la evidencia de persistencia, se debe instalar la build nueva sobre una instalación existente con el mismo paquete, conservar sus datos, persistir una operación y reiniciar. Desinstalar o borrar datos cambia la pregunta: ya no prueba la continuidad de la actualización.

La cuota configurada no prueba por sí sola capacidad efectiva, recuperación ante `SQLITE_FULL` ni comportamiento de la aplicación en un teléfono real. Esas pruebas físicas siguen siendo necesarias y no pueden usarse como sustituto de la inspección de `gradle.properties` que realiza el contrato de prebuild.

## Verificación de APK/AAB y límites de evidencia

Tras validar la fuente, el workflow compila primero el AAB y después el APK en el runner de compilación. Un runner distinto descarga los binarios en cuarentena y ejecuta `verify:production-artifact` por cada leg antes de exponerlos como assets. Para el canal Play se restaura y envía únicamente el AAB que ya fue validado; el APK es el artefacto de instalación directa.

Además del manifest fusionado, el verificador comprueba el tipo y tamaño del ZIP, identidad y versión Android, configuración empaquetada, snapshot de política, certificado, sonidos nativos y metadatos de la fuente/build. Para AAB exige `bundletool` con versión y SHA-256 establecidos por política, valida el bundle y obtiene su manifest; para APK usa `apkanalyzer`, `apksigner` y `aapt2`.

También se inspeccionan bibliotecas nativas de 64 bits para compatibilidad con páginas de 16 KiB. Cada segmento ELF `PT_LOAD` debe tener alineación de al menos 16 KiB. En un APK, que se instala directamente, cada `.so` además debe estar sin comprimir y su offset de datos ZIP debe estar alineado a 16 KiB; en un AAB no se exige ese layout ZIP porque Play genera los APK. La ausencia de bibliotecas de 64 bits o un ZIP64 no admitido no aprueban por omisión: la comprobación falla cerrada.

```mermaid
flowchart TD
  Candidate["SHA de Production validado"] --> Compile["AAB primero y APK después"]
  Compile --> Quarantine["Binarios en cuarentena"]
  Quarantine --> VerifyAAB["Verificar AAB"]
  Quarantine --> VerifyAPK["Verificar APK"]
  VerifyAAB --> AABChecks["Manifest firma sonidos y ELF"]
  VerifyAPK --> APKChecks["Manifest firma sonidos y ELF"]
  AABChecks --> Validated["Assets y evidencia validados"]
  APKChecks --> Validated
  Validated --> Play["Solo AAB a Play"]
```

*La verificación del binario es independiente de los gates de fuente y conserva evidencia de cada artefacto validado.*

## Operación, fallos y cambios intencionados

Ejecute desde la raíz con dependencias instaladas:

```bash
npm ci
npm run test:android-permissions
npm run check:android-permissions
npm run test:android-native-config
npm run check:android-native-config
npm run test:production-release
```

Los tests de permisos cubren configuración, walker de manifests, contribuyentes reconocidos y la semántica de `tools:node="remove"`. Los de configuración nativa ejercitan conjuntos exactos, atributos y marcadores de `MainActivity`, sonidos, advertencias y cuota ausente, de 6 MiB o duplicada. Los de release cubren la evaluación de artefactos; `native-alignment.test.mjs` construye fixtures ZIP/ELF para distinguir AAB y APK, bibliotecas comprimidas, offsets no alineados y fallos cerrados. Son guardrails deterministas, no ensayos en un dispositivo.

| Señal | Acción segura |
| --- | --- |
| `config-drift` o `config-missing-block` | Alinear `app.json` y la política; no retirar el gate. |
| `dependency-contribution` | Revisar el manifest de la dependencia. Reconocer el contribuidor no autoriza el artefacto. |
| `scanner-empty` | Ejecutar `npm ci` y repetir el check. |
| `source-permissions`, `removal-directives` o `forbidden-source-permission` | Revisar la configuración o plugin y la semántica del merger. |
| `gradle-property` | Corregir el plugin o política hasta tener una única cuota nativa de 64 MiB. |
| `prebuild-warning`, `main-activity-*` o `notification-sounds` | Investigar la deriva específica; no ampliar una allowlist genérica. |
| `permission` o `artifact-permissions` | Detener la release: el manifest distribuible no satisface el contrato. |
| `native-alignment` o `native-alignment-missing` | Detener la release e investigar las `.so` y el empaquetado; no omitir la comprobación. |

Un cambio intencionado debe actualizar en la misma revisión la configuración declarativa, las políticas afectadas y sus tests. Si modifica permisos, actualice también el inventario de datos, recorra la revisión de privacidad y Play, y ejecute los gates de producción pertinentes. Después genere un artefacto Production y haga una prueba física dirigida; esa prueba confirma comportamiento de runtime, no reemplaza la evidencia de configuración ni del binario.

Consulte [Build, release y estrategia de validación](build-release-and-testing.md) para la publicación, [Estado local, cachés y respaldo](../mobile/local-state-and-backup.md) para persistencia y recuperación, y [VivaGym y actualizaciones](../integrations/vivagym-and-updates.md) para el comportamiento de integraciones ante actualizaciones.
