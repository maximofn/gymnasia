---
type: "Referencia"
title: "Build, release y estrategia de pruebas"
openwiki_generated: true
verified:
  - by: openwiki/0.6.0
    at: 2026-12-14T19:35:57.426Z
sources:
  - id: openwiki-source-338e77d1d6cb373155f08ceb
    resource: repo://.github/workflows/agent-tests.yml
  - id: openwiki-source-f7f0030a9d7c2b14db9c88c9
    resource: repo://.github/workflows/board-ci.yml
  - id: openwiki-source-bb129131b6b18c7d2257c58a
    resource: repo://.github/workflows/board-deploy.yml
  - id: openwiki-source-fe0c9d29131f1d556c715974
    resource: repo://.github/workflows/board-reconcile.yml
  - id: openwiki-source-0b86c93537ee4ff0031996d7
    resource: repo://.github/workflows/build-apk.yml
  - id: openwiki-source-3c34e9e772c8ec0511019e4d
    resource: repo://.github/workflows/catalog-tests.yml
  - id: openwiki-source-0820b15716e58461fe98c290
    resource: repo://.github/workflows/promote-policy.yml
  - id: openwiki-source-dbb2f22f3ac148227d7ee8c2
    resource: repo://apps/anthropic_proxy/package.json
  - id: openwiki-source-0239eb67852905377cb7ee70
    resource: repo://apps/anthropic_proxy/pyproject.toml
  - id: openwiki-source-a6ba9053969a3e00cd971742
    resource: repo://apps/mobile/app.config.ts
  - id: openwiki-source-3de323c9f3752d72d82de839
    resource: repo://apps/mobile/app.json
  - id: openwiki-source-c369f04b4bd4848feade9def
    resource: repo://apps/mobile/backup/backupFormat.test.ts
  - id: openwiki-source-cb3899d51b4f7908c2bcca38
    resource: repo://apps/mobile/backup/portableEncryption.test.ts
  - id: openwiki-source-ee5b295fb9c3f0589728d747
    resource: repo://apps/mobile/eas.json
  - id: openwiki-source-e86fe7b76c693666bc2cb828
    resource: repo://apps/mobile/package.json
  - id: openwiki-source-229791acb3b83ab8fa63ffe5
    resource: repo://apps/mobile/scripts/agent-chat.e2e.mjs
  - id: openwiki-source-bd210931c947e300164b7a63
    resource: repo://apps/mobile/scripts/catalogs.e2e.mjs
  - id: openwiki-source-9b36e0d3bf6e997011395257
    resource: repo://apps/mobile/scripts/privacy-policy.e2e.mjs
  - id: openwiki-source-566414ee4d2c02f464360b14
    resource: repo://apps/mobile/scripts/storage-recovery.e2e.mjs
  - id: openwiki-source-8899fbcb52b1d704245f96cc
    resource: repo://apps/mobile/vitest.config.mts
  - id: openwiki-source-90e4eb523a83656a5e292747
    resource: repo://arquitectura-agente/tests/board.e2e.mjs
  - id: openwiki-source-d851a3b576631bfd0d132a7d
    resource: repo://ops/android-build/admit-job.sh
  - id: openwiki-source-a3143d7b3e559e4f5a1bf551
    resource: repo://ops/android-build/job_runner.py
  - id: openwiki-source-156c2535bf9a431f394eb0d0
    resource: repo://ops/android-build/provision-controller.py
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-f72d9584197a34510325b4c1
    resource: repo://scripts/android-native-config/check.mjs
  - id: openwiki-source-eabbb9df6bf2993bf11b4c2d
    resource: repo://scripts/android-native-config/native-config.mjs
  - id: openwiki-source-c657bdb933b7ed64c860ab05
    resource: repo://scripts/android-permissions/permissions.test.mjs
  - id: openwiki-source-7b89e371009dc17cea90ee60
    resource: repo://scripts/board-automation/verify-production.mjs
  - id: openwiki-source-2d527a0a2fddf1f1e4422fcf
    resource: repo://scripts/board-automation/workflow-contract.test.mjs
  - id: openwiki-source-12d9e94eec597819762321c8
    resource: repo://scripts/catalogs/bls-image-batches.mjs
  - id: openwiki-source-479a8e1beb0e92cbabe03d8c
    resource: repo://scripts/catalogs/ciqual-image-batches.mjs
  - id: openwiki-source-a98f882a58d31990459e44fd
    resource: repo://scripts/catalogs/ciqual-image-samples.mjs
  - id: openwiki-source-fbc0c015833f90d8b1382e35
    resource: repo://scripts/catalogs/ciqual-mobile-images.mjs
  - id: openwiki-source-2cc0790639fb245db6d26267
    resource: repo://scripts/catalogs/generate.mjs
  - id: openwiki-source-f807c3c379c670c5871c2b49
    resource: repo://scripts/data-inventory/inventory.mjs
  - id: openwiki-source-3ab934c3755042efcadeb0bc
    resource: repo://scripts/decrypt-recovery.test.mjs
  - id: openwiki-source-d7297987d11526bafa6d5df8
    resource: repo://scripts/decrypt-recovery.ts
  - id: openwiki-source-45c16db7a918783b8b3616ab
    resource: repo://scripts/production-release/local-build.test.mjs
  - id: openwiki-source-5bb7a7442c09c2e571325b53
    resource: repo://scripts/production-release/local-controller.mjs
  - id: openwiki-source-e1969774345d15692b61b8cc
    resource: repo://scripts/production-release/native-alignment.mjs
  - id: openwiki-source-9871ed1a146f477133475b4a
    resource: repo://scripts/production-release/native-alignment.test.mjs
  - id: openwiki-source-24a206e2ad72f4f0a1502c09
    resource: repo://scripts/production-release/production-release.mjs
  - id: openwiki-source-7c707c545626347a78c372eb
    resource: repo://scripts/production-release/publish-github-apk.mjs
  - id: openwiki-source-eca432bcfe70b04e1d09e3d3
    resource: repo://scripts/production-release/release-transaction.mjs
  - id: openwiki-source-a43fcdd54439cd4258ab69e4
    resource: repo://scripts/production-release/verify-artifact.mjs
  - id: openwiki-source-ccd3d9e4de4c353ab98fedd2
    resource: repo://scripts/production-release/verify-source.mjs
  - id: openwiki-source-fcf341cb7be3a3304b37a528
    resource: repo://scripts/production-release/vm-contract.test.mjs
  - id: openwiki-source-b368a0060923f31656ab90b3
    resource: repo://scripts/production-release/workflow.test.mjs
generated: { by: "openwiki/0.6.0", at: "2026-12-14T19:35:57.426Z" }
---


# Build, release y estrategia de pruebas

## Principio: cada puerta aporta una evidencia distinta

No trate un resultado verde como evidencia genérica de calidad. El repositorio separa deliberadamente lógica determinista, recorridos web, configuración Android generada, bytes de un binario y promoción remota. Una E2E web no valida APIs nativas; un AAB validado no acredita una actualización sobre un teléfono; y un test local no autoriza una publicación.

```mermaid
flowchart TD
    Change["Cambio candidato"] --> Focus["Pruebas focalizadas"]
    Focus --> Types["Tipos y límites de arquitectura"]
    Types --> Web{"¿Cambia un flujo web?"}
    Web -->|"Sí"| E2E["E2E web con Chromium"]
    Web -->|"No"| Native{"¿Cambia Android?"}
    E2E --> Native
    Native -->|"Sí"| Config["Permisos y prebuild nativo"]
    Native -->|"No"| Ready["Listo para revisión"]
    Config --> Ready
    Ready --> Release{"¿Release Production?"}
    Release -->|"No"| Done["Validación del cambio"]
    Release -->|"Sí"| Source["Evidencia de fuente y gates"]
    Source --> Build["AAB y APK locales"]
    Build --> Verify["Cuarentena y verificación de bytes"]
    Verify --> Publish["Play o GitHub APK"]
```

*La secuencia muestra puertas acumulativas: una puerta posterior no sustituye la señal específica de una anterior.*

## Entradas locales y alcance

El monorepo usa workspaces `apps/*`. Tras una instalación limpia con `npm ci`, el punto de entrada de la aplicación es `npm run dev:mobile`; el workspace móvil ofrece `start`, `android`, `ios`, `web` y `build:web`. Los scripts de desarrollo fijan `APP_ENV=development`, mientras que `build:web` permite conservar otro `APP_ENV` si se proporciona.

```bash
npm ci
npm run dev:mobile
npm --workspace apps/mobile run build:web
npm --workspace apps/mobile exec tsc --noEmit
```

`expo run:android` o `expo run:ios` sí ejercitan un runtime de desarrollo nativo. En cambio, `build:web` produce una exportación para navegador que las E2E sirven localmente: es útil para detectar empaquetado web y flujos de cliente, pero no verifica permisos fusionados, SecureStore, notificaciones, alarmas, selector de archivos, compartir ni instalación.

### Suite base y comandos focalizados

`npm test` es la base reproducible para cambios de lógica: ejecuta la suite Vitest móvil, el check y tests del dev store, los tests de límites arquitectónicos y los *memory evals*. Las E2E son comandos explícitos, no una consecuencia de `npm test`.

| Cambio | Ejecutar | Evidencia y límite |
| --- | --- | --- |
| Lógica móvil importable | `npm test` | Regresiones deterministas, dev store, límites de arquitectura y memoria; no UI de navegador ni Android instalado. |
| Tipos móviles | `npm --workspace apps/mobile exec tsc --noEmit` | Compatibilidad estática; no ejecuta la aplicación. |
| Chat o proveedor de desarrollo | `npm run test:agent:e2e` | Recorrido web con respuestas controladas; no disponibilidad de proveedores reales ni APIs nativas. |
| Recuperación web o descarga | `npm run test:storage-recovery:e2e` | Cuarentena y recuperación en navegador; no selector, almacenamiento ni compartición nativos. |
| Herramienta de descifrado | `npm run test:recovery-cli` | Contrato de CLI Node; no una sesión interactiva real ni la UI. |
| Privacidad, borrado o consentimiento web | `npm run test:privacy:e2e`, `npm run test:data-deletion:e2e` o `npm run test:health-safety:e2e` | Página o flujo web publicado localmente; no prueba de dispositivo. |
| Catálogos y sus consumidores | `npm run check:catalogs && npm run test:catalogs && npm run test:catalogs:e2e` | Artefactos generados y consumidores con fixtures; añadir checks BLS/CIQUAL pertinentes. |
| Permiso, plugin o dependencia Android | comandos de la sección siguiente | Política, dependencias y prebuild; completar con build y prueba nativa cuando cambie el comportamiento. |
| Controlador o transacción de release | `npm run test:production-release` | Contratos de implementación; no firma ni publicación reales. |

Para copias portables, Vitest incluye `backup/**/*.test.ts` en Node. Las pruebas cubren compatibilidad de formatos v1/v2/v3, validación de paquetes y medios, límites, el vector estable del sobre cifrado v3, fragmentos autenticados, alteración, truncamiento y reglas de contraseña. Esta señal no abre un navegador, no descarga un fichero, no invoca la CLI ni cruza fronteras Expo/Android/iOS. Si cambia el flujo web de recuperación, ejecute además `npm run test:storage-recovery:e2e`; si cambia la utilidad, añada `npm run test:recovery-cli`.

## E2E web: evidencia controlada, no nativa

Las E2E de la aplicación son scripts Playwright separados. Normalmente exportan React Native Web, sirven `apps/mobile/dist` en loopback y conducen Chromium. El agente y los catálogos interceptan o inyectan respuestas de red; por diseño prueban estados de éxito, error y degradación sin depender de proveedores externos.

Use la E2E concreta del flujo afectado, por ejemplo `test:train:e2e`, `test:diet:e2e`, `test:shell:e2e` o `test:user-preferences:e2e`. Una E2E verde acredita el DOM, estado y contrato de cliente para sus fixtures. No acredita el proveedor real, Google Play, una publicación web remota ni capacidades nativas.

El tablero estático usa una cadena aparte:

```bash
npm run test:linear
npm run test:board-automation
npm run test:board
npm run test:board:e2e
```

`test:board:e2e` sirve `arquitectura-agente` en `127.0.0.1`, usa Chromium y contrasta grupos, tickets, orden, estados y dependencias de `board.json` con las vistas. También prueba plegados persistentes, búsqueda, enlaces y anchura móvil; intercepta la consulta de PRs de GitHub. Por tanto es evidencia del tablero local y de sus fixtures, no de Vercel, Linear ni GitHub remotos.

## Configuración nativa y permisos Android

Antes de una compilación, combine dos guard rails:

```bash
npm run check:android-permissions
npm run test:android-permissions
npm run check:android-native-config
npm run test:android-native-config
```

`check:android-permissions` lee `apps/mobile/app.json`, compara sus permisos permitidos y bloqueados con la política, y recorre los `AndroidManifest.xml` de dependencias instaladas. Si no encuentra manifests falla: `npm ci` es requisito para que la comprobación tenga cobertura. La política permite `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED` y `SCHEDULE_EXACT_ALARM`, y bloquea `USE_EXACT_ALARM`, `REQUEST_INSTALL_PACKAGES`, `RECORD_AUDIO` y `SYSTEM_ALERT_WINDOW`. El bloqueo evita que una dependencia reintroduzca permisos prohibidos mediante el manifest merger; no demuestra por sí solo la aceptación de Google Play.

`check:android-native-config` copia el proyecto móvil a un temporal y ejecuta `expo prebuild --platform android --clean --no-install` con `APP_ENV=production`. Evalúa el manifest generado, `gradle.properties`, `MainActivity`, sonidos de notificación y advertencias de prebuild contra `scripts/android-native-config/policy.json`; el temporal se elimina al terminar. Es el contrato de las decisiones nativas generables, no un AAB firmado ni una prueba en hardware. Véase también [Validación de permisos Android publicables](android-permissions.md).

## Integración continua

`agent-tests.yml` se activa en pull requests y en `main` únicamente para sus rutas declaradas. Su job Node 22 instala con `npm ci` y ejecuta el snapshot del prompt, política y tests de salud, `npm test`, límites móviles, E2E Metro del dev store, feedback worker, automatización OpenWiki, pruebas de release y typecheck. Hay jobs separados: `android-controller` prueba aprovisionamiento, registro y canal de smoke sin credenciales ni host; `anthropic-proxy` instala `uv` y ejecuta pytest sin `npm ci`.

Los workflows de catálogos y tablero tienen filtros de rutas y gates propios. Esta separación es importante: que `agent-tests.yml` no se active para un cambio no incluido en sus filtros no significa que ese cambio haya sido validado por otra suite.

## Release Android: fuente, build, artefacto y promoción

`build-apk.yml` se dispara manualmente o, en `main`, para cambios empaquetables en `apps/mobile/**`; excluye scripts, documentación, recursos públicos y tests. Serializa releases con el grupo `android-production-release` y no cancela una ejecución activa. El dispatch elige `publication_target` (`play` o `github-apk`) y una operación de reconciliación, reintento, adopción de submission o sustitución; las operaciones sensibles exigen los datos adicionales correspondientes.

### Gates de fuente

La selección conserva una transacción durable y `validate-production` genera una `ProductionSourceEvidenceV2` para la misma fuente y ambos perfiles: `production` AAB y `production-apk` APK. Además de controles remotos del candidato, ejecuta los gates ordenados de política de prompt, permisos y configuración nativa, salud, inventario, legales, prompt integrado, `npm test`, OpenWiki, pruebas de release, TypeScript, exportación Android y E2E de agente y entrenamiento. El proceso falla si un gate falla o ensucia el checkout.

Los perfiles EAS tienen `appVersionSource: remote`. `production` incrementa el contador al construir el AAB; `production-apk` lo extiende pero desactiva el incremento y fuerza APK, por lo que ambos deben acabar con el mismo `versionCode`. El perfil de submit apunta al track `production` y estado `completed`.

### Build local y verificación independiente

Tras la aprobación del environment `Production`, solo `compile-android` corre en el runner autoalojado exclusivo. Hace checkout del SHA validado y ejecuta `eas build --local` dentro de una VM desechable: primero AAB y después APK. No envía una build a la infraestructura remota de EAS. Los binarios y metadatos salen como artefactos de Actions no confiables.

`verify-artifacts` los descarga en `/tmp/quarantine`, exige ficheros regulares, liga cada resultado a su intento de transacción y solo después ejecuta el verificador. Para AAB fija y verifica `bundletool`, valida el bundle, extrae el manifest y comprueba firma JAR; para APK usa `apkanalyzer`, `apksigner` y `aapt2`. Ambos formatos se contrastan con evidencia de fuente, snapshot de política, metadatos del build, manifest, certificado, permisos, sonidos, MIME, nombre, tamaño, SHA-256 y bibliotecas nativas de 64 bits alineadas a 16 KB. Es una comprobación de bytes y contrato de publicación, no una instalación, actualización, migración o prueba funcional en dispositivo.

### Destinos y fallos seguros

Para `play`, se persiste la intención antes de contactar EAS Submit. Solo se envía el AAB ya validado; una vez que EAS informa un estado terminal, la cuenta de servicio comprueba que Google Play recibió ese AAB en `production` con estado `completed`, se liga el recibo a la evidencia y se verifica la cadena de digests antes de publicar el draft. Un resultado incierto sin `submissionId` bloquea una nueva subida hasta adoptar manualmente el ID correcto; un reintento conocido reutiliza ese ID y los bytes ya verificados.

Para `github-apk`, se compilan y validan igualmente AAB y APK porque comparten contador, pero el publicador no contacta Play: publica solo el APK y las evidencias requeridas. Ninguno de los destinos acredita la revisión de Google ni disponibilidad pública final.

Al terminar una release, instale o actualice manualmente en un dispositivo representativo, especialmente si cambian permisos, alarmas, notificaciones, audio, persistencia, migraciones o intercambio de archivos. Compruebe versión, conservación de datos y comportamiento de sistema. Para la autorización de promoción de política consulte [Gobierno de cambios sensibles y política de prompt](prompt-policy-governance.md); para el arranque local, [Inicio rápido](../quickstart.md).
