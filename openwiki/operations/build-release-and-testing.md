---
type: guía operativa
title: Build, release y estrategia de pruebas
description: Guía para elegir y operar las comprobaciones deterministas, E2E web, contratos nativos Android, verificación de artefactos y validación en dispositivo de Gymnasia.
tags: [android, expo, release, testing]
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
  - id: openwiki-source-27a8b5e6b4a4ada3c2dd8308
    resource: repo://apps/mobile/platform/alertSound.test.ts
  - id: openwiki-source-24f6532ac4ba8d7b256b82fb
    resource: repo://apps/mobile/platform/alertSound.ts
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
  - id: openwiki-source-eabbb9df6bf2993bf11b4c2d
    resource: repo://scripts/android-native-config/native-config.mjs
  - id: openwiki-source-f216a5859a78da7068bbbf84
    resource: repo://scripts/android-native-config/policy.json
  - id: openwiki-source-c657bdb933b7ed64c860ab05
    resource: repo://scripts/android-permissions/permissions.test.mjs
  - id: openwiki-source-64cfb10f64bc60a5e55e4ded
    resource: repo://scripts/android-permissions/policy.json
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
  - id: openwiki-source-f7d9b2cc46546182bad70d3f
    resource: repo://scripts/production-release/google-play-receipt.mjs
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
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Build, release y estrategia de pruebas

## Principio: cada puerta produce una evidencia distinta

No interprete un resultado verde como evidencia genérica de calidad. El repositorio separa la lógica determinista, los recorridos de cliente en web, la configuración Android que genera Expo, los bytes de un AAB/APK y el comportamiento de una instalación real. Cada comprobación reduce un riesgo diferente; ninguna sustituye a otra.

```mermaid
flowchart TD
    Change["Cambio candidato"] --> Deterministic["Pruebas deterministas"]
    Deterministic --> Decision{"¿Cambia un flujo web?"}
    Decision -->|"Sí"| Web["E2E web con Chromium"]
    Decision -->|"No"| NativeDecision{"¿Cambia Android?"}
    Web --> NativeDecision
    NativeDecision -->|"Sí"| Native["Permisos y prebuild Android"]
    NativeDecision -->|"No"| Review["Revisión del cambio"]
    Native --> Review
    Review --> ReleaseDecision{"¿Es una release Production?"}
    ReleaseDecision -->|"No"| Done["Evidencia suficiente para el cambio"]
    ReleaseDecision -->|"Sí"| Source["Gates y evidencia de fuente"]
    Source --> Build["Build local AAB y APK"]
    Build --> Artifact["Verificación independiente"]
    Artifact --> Device["Instalación y prueba en dispositivo"]
```

*Puertas acumulativas: la E2E web no acredita APIs nativas, y un artefacto válido no acredita una actualización o migración en un teléfono.*

## Entradas locales y selección mínima de pruebas

Después de `npm ci`, el monorepo expone la app mediante el workspace `apps/mobile`. Los comandos de desarrollo fijan `APP_ENV=development`; `build:web` conserva un `APP_ENV` ya definido o usa desarrollo. `app.config.ts` exige que `APP_ENV` sea `development`, `staging` o `production`, y deriva de esa variante el identificador de paquete, nombre, canal de política y espacio de almacenamiento. No use una exportación web como prueba de la variante Android de producción.

```bash
npm ci
npm run dev:mobile
npm --workspace apps/mobile run build:web
npm --workspace apps/mobile exec tsc --noEmit
```

| Si cambia | Ejecutar como mínimo | Qué demuestra y qué no |
| --- | --- | --- |
| Lógica móvil importable | `npm test` | Suite reproducible de lógica, dev store, límites móviles y *memory evals*. No abre navegador ni instala Android. |
| Tipos o integración TypeScript | `npm --workspace apps/mobile exec tsc --noEmit` | Compatibilidad estática; no ejecuta la aplicación. |
| Un flujo que se representa en web | La E2E específica, por ejemplo `npm run test:agent:e2e`, `npm run test:train:e2e` o `npm run test:storage-recovery:e2e` | DOM y estado del cliente con fixtures; no proveedor real ni APIs Expo/Android. |
| Recuperación mediante la utilidad Node | `npm run test:recovery-cli` | Contrato de la CLI; no la pantalla ni un selector de archivos nativo. |
| Plugin, permiso, notificación, aviso sonoro o dependencia Android | Los cuatro comandos de contrato nativo siguientes y `npm --workspace apps/mobile run test:deterministic` si cambia `platform/alertSound.ts` | Política, ciclo lógico del reproductor y resultado de `prebuild`; completar con artefacto y dispositivo si se publica o cambia el comportamiento. |
| Controlador, transacción o verificador de release | `npm run test:production-release` | Contratos simulados de release; no firma, build o publicación reales. |

`npm test` encadena `test:deterministic`, `test:dev-store`, `test:mobile-boundaries` y `test:memory-evals`. La parte determinista móvil ejecuta Vitest en Node y solo incluye los patrones declarados en `apps/mobile/vitest.config.mts`; una prueba nueva fuera de esos directorios no se ejecutará hasta que se incorpore al patrón adecuado.

Para copias portables, Vitest incluye `backup/**/*.test.ts`. Las pruebas cubren compatibilidad de formatos v3/v2/v1, límites y validación de medios, y el vector, fragmentos autenticados y fallos de integridad del sobre v3. No ejercitan navegador, descarga, CLI ni fronteras nativas. Si cambia la recuperación web, ejecute además `npm run test:storage-recovery:e2e`; si cambia la utilidad, añada `npm run test:recovery-cli`.

## E2E web: recorrido de cliente controlado

Las E2E son scripts explícitos de Playwright, no una consecuencia de `npm test`. Los scripts exportan la app para web, sirven el resultado localmente y usan Chromium. Para mantenerlas deterministas, los recorridos de agente y catálogos controlan o interceptan las respuestas que consumen. Una E2E verde es evidencia del flujo web y de sus fixtures, no de la disponibilidad de un proveedor externo, de una publicación remota ni de capacidades nativas como permisos, SecureStore, alarmas, selector de documentos o compartir.

Para el tablero de arquitectura, `npm run test:board` comprueba los datos y `npm run test:board:e2e` sirve el sitio estático localmente y usa Chromium para contrastar `board.json` con sus vistas, interacciones, búsqueda y anchura móvil. La E2E intercepta GitHub con PR y revisiones ficticias, comprueba su presentación y simula un error HTTP 403 sin perder los tickets. No verifica la publicación en Vercel ni la disponibilidad real de GitHub o Linear. Puede usar `npm run test:board:e2e:headed` para observar el navegador; `BOARD_E2E_PORT` cambia el puerto local, cuyo valor predeterminado es 8123. Véase [Tablero de arquitectura](../services/architecture-board.md).

El workflow `.github/workflows/agent-tests.yml` ejecuta en PR y `main` solo cuando cambian las rutas declaradas. Su job `deterministic` instala con `npm ci` sobre Node 22, comprueba snapshots y política, ejecuta `npm test`, límites móviles, la E2E Metro del dev store, tests del *feedback worker*, automatización OpenWiki, tests de release y el typecheck. Los tests del controlador Android y del proxy Python viven en jobs separados. Que este workflow no se active por un filtro de rutas no implica que otro job haya validado el cambio.

## Frontera Android: política, prebuild y artefacto

Antes de compilar Android, ejecute los dos contratos complementarios:

```bash
npm run check:android-permissions
npm run test:android-permissions
npm run check:android-native-config
npm run test:android-native-config
```

`check:android-permissions` contrasta `apps/mobile/app.json` con la política y examina los `AndroidManifest.xml` de las dependencias instaladas para detectar aportes del *manifest merger*. Por tanto `npm ci` es un prerrequisito: sin los manifests no hay cobertura real de dependencias. La política declara exactamente `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED` y `SCHEDULE_EXACT_ALARM`; bloquea `USE_EXACT_ALARM`, `REQUEST_INSTALL_PACKAGES`, `RECORD_AUDIO`, `SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE` y `FOREGROUND_SERVICE_MEDIA_PLAYBACK`. Las pruebas comprueban el contrato del repositorio, cada clase de infracción y que el escáner realmente lee manifests. Esto detecta deriva declarativa y contribuciones de dependencias; no acredita que el usuario haya concedido `SCHEDULE_EXACT_ALARM`, que Play acepte el envío ni que una alarma se ejecute en un teléfono.

El contrato parte de `app.json`: `expo-audio` deshabilita el micrófono, la grabación y la reproducción y grabación en segundo plano; además se bloquean los permisos asociados. `app.config.ts` conserva los plugins base, sustituye únicamente `expo-notifications` por una entrada que deriva sus archivos de `notifications/notificationSounds.json` y aplica la variante exigida por `APP_ENV`. El evaluador del prebuild rechaza servicios declarados con tipo de primer plano; no depende de un plugin propio de retirada de servicios.

`check:android-native-config` copia el proyecto móvil a un temporal, omite los directorios nativos generados y ejecuta `expo prebuild --platform android --clean --no-install` con `APP_ENV=production`. Después compara el manifest de origen generado —incluidas declaraciones y directivas de retirada—, propiedades Gradle, atributos y marcadores de `MainActivity`, servicios de primer plano declarados, sonidos `.wav` y advertencias con `policy.json`; el temporal se limpia salvo que se solicite conservarlo. Es un contrato del resultado que puede generar el prebuild, no un AAB firmado, permisos concedidos, reproducción de audio ni ejecución en hardware. Las pruebas unitarias verifican que el evaluador rechaza, entre otros, pérdida de la cuota AsyncStorage o R8, permisos/directivas/servicios divergentes, sonidos, `MainActivity` y advertencias inesperadas. Para el detalle de permisos, consulte [Validación de permisos Android publicables](android-permissions.md).

### Avisos sonoros: prueba lógica y prueba física

`alertSound.test.ts` inyecta el reproductor y las operaciones de audio, por lo que verifica la coordinación sin invocar `expo-audio` ni Android: activa y configura el audio antes de crear/reproducir, libera suscripción, pausa, eliminación y memoria una sola vez al terminar, reemplazar o fallar, y desactiva el audio si el aviso no finaliza antes de 15 segundos. También evita que una solicitud sustituida durante la preparación llegue a crear o reproducir un aviso. Esta suite acredita orden, cancelación y liberación de la lógica; no acredita foco de audio real, volumen, el archivo empaquetado ni audibilidad en dispositivo.

Al cambiar esa integración, ejecute también los contratos de permisos y prebuild. El prebuild acredita que los cinco sonidos de notificación esperados se generan como recursos nativos, pero no los reproduce. La comprobación del AAB/APK inspecciona los sonidos compilados y permisos fusionados; la instalación en dispositivo sigue siendo necesaria para validar foco, interrupción de otra app y audibilidad.

## Release Production: fuente, bytes y promoción

Los perfiles EAS usan `appVersionSource: remote`. `production` crea el AAB con `APP_ENV=production` y `autoIncrement`; `production-apk` lo extiende, desactiva el incremento y fuerza APK. Ambos perfiles deben representar la misma variante Production y el mismo `versionCode`; el perfil de submit declara el track `production` y el estado `completed`.

El workflow `build-apk.yml` se inicia manualmente o por cambios empaquetables bajo `apps/mobile/**` en `main`, serializa la cadena con el grupo `android-production-release` y conserva la ejecución activa. La transacción selecciona el destino `play` o `github-apk` y soporta reconciliación, reintento, adopción de una submission conocida o sustitución auditada de una fallida.

1. **Fuente.** `validate-production` hace checkout del commit seleccionado y `verify:production-source` exige la fuente autorizada para los perfiles `production`/AAB y `production-apk`/APK. Sus gates incluyen política de prompt, permisos y configuración nativa, salud, inventario, legales, prompt integrado, `npm test`, OpenWiki, tests de release, TypeScript, exportación Android y las E2E de agente y entrenamiento. Un gate que falle, o que ensucie el checkout, invalida la evidencia.
2. **Build.** Tras la aprobación del environment `Production`, `compile-android` hace checkout del SHA ya validado en el runner exclusivo y construye primero AAB y después APK con `eas build --local` dentro de la VM desechable. Los binarios y sus metadatos se tratan como entradas no confiables para el siguiente job.
3. **Artefacto.** `verify-artifacts` descarga los resultados a cuarentena y ejecuta `verify:production-artifact` para cada pata. Para AAB verifica el hash y versión fijados de `bundletool`, valida el bundle, extrae manifest y comprueba la firma JAR; para APK usa `apkanalyzer`, `apksigner` y `aapt2`. El verificador enlaza el artefacto con la evidencia de fuente y revisa tipo, tamaño, SHA-256, MIME, nombre publicado, package, SDK, versión, certificado, permisos fusionados, sonidos, snapshot de política, R8 en AAB y alineación de bibliotecas nativas. Además, la transacción exige que AAB y APK validados tengan el mismo `versionCode`.
4. **Promoción.** Solo un resultado de artefacto aprobado puede continuar. Para `play`, la transacción persiste la intención antes de contactar EAS; un estado incierto exige adoptar el `submissionId` correcto en vez de volver a subir bytes desconocidos. Tras terminar EAS, `google-play-receipt.mjs` consulta con la cuenta de servicio auditada el AAB de ese `versionCode`, su SHA-256 y la versión `completed` del track esperado; crea un *receipt* antes de publicar la release de GitHub. Para `github-apk`, se validan ambos formatos pero se publica únicamente el APK y no se contacta Google Play.

En wallabot, el controlador root vuelve a comprobar la elegibilidad del `compile-android` canónico antes de reservar un runner exclusivo en una VM desechable. El hook de admisión valida la identidad del job antes del checkout; el controlador vigila la asignación y detiene la VM si pierde las garantías. La limpieza local y la retirada de la identidad reservada también se reconcilian tras una interrupción. Si el listener termina sin recibir trabajo, emite solo etiquetas y códigos sanitizados, no diagnósticos crudos que podrían contener credenciales.

El recibo de Google Play acredita que el AAB exacto se observa en el track configurado, no que Google lo haya revisado, que sea público o que funcione en un teléfono. La verificación de artefacto tampoco instala ni actualiza la app: es una comprobación de bytes y de contrato de publicación. Tras una release —y siempre que cambien permisos, alarmas, notificaciones, audio, persistencia, migraciones o intercambio de archivos— instale o actualice en un dispositivo representativo. Compruebe versión, conservación y migración de datos, solicitudes de permisos y comportamiento de sistema. Esa prueba en dispositivo es la evidencia que falta a los tests, al prebuild, al análisis del AAB/APK y al recibo del proveedor.

Para gobierno de política consulte [Gobierno de cambios sensibles y política de prompt](prompt-policy-governance.md); para iniciar el entorno local, [Inicio rápido](../quickstart.md); y para el contexto de la aplicación, [Shell de aplicación móvil](../mobile/application-shell.md).
