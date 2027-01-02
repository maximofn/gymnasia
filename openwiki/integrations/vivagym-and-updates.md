---
type: integración y entrega móvil
title: Integraciones retiradas y actualizaciones
description: Delimita la retirada verificable de VivaGym y del actualizador interno frente a la entrega Android externa. Describe la publicación Production en Google Play o como APK en GitHub y la cadena de evidencias que la protege.
tags: [integrations, vivagym, updates, android, releases]
sources:
  - id: openwiki-source-0b86c93537ee4ff0031996d7
    resource: repo://.github/workflows/build-apk.yml
  - id: openwiki-source-8292afec235c8b63d1a0a115
    resource: repo://apps/mobile/agent/updateRemoval.contract.test.ts
  - id: openwiki-source-ac69c94e01acd0bdc64c4541
    resource: repo://apps/mobile/agent/vivagymRemoval.contract.test.ts
  - id: openwiki-source-3de323c9f3752d72d82de839
    resource: repo://apps/mobile/app.json
  - id: openwiki-source-929e8e1df23628a3f3848ff8
    resource: repo://apps/mobile/App.tsx
  - id: openwiki-source-ee5b295fb9c3f0589728d747
    resource: repo://apps/mobile/eas.json
  - id: openwiki-source-7a047b00a95eb325eb147887
    resource: repo://apps/mobile/environment.ts
  - id: openwiki-source-0e92cb77fd176eeee493660d
    resource: repo://apps/mobile/legacySecureStorage.ts
  - id: openwiki-source-e86fe7b76c693666bc2cb828
    resource: repo://apps/mobile/package.json
  - id: openwiki-source-1d477406340582311e84da48
    resource: repo://apps/mobile/runtimeEnvironment.ts
  - id: openwiki-source-7076b31ce76630d526b14297
    resource: repo://apps/mobile/scripts/development-provider.e2e.mjs
  - id: openwiki-source-42d90c7041cc0394272827f7
    resource: repo://apps/mobile/scripts/update-removal.e2e.mjs
  - id: openwiki-source-3c944c63cf864826c8ed237d
    resource: repo://apps/mobile/storage/localDataDeletion.test.ts
  - id: openwiki-source-eb61d67eccd058343c908bca
    resource: repo://apps/mobile/storage/localDataDeletion.ts
  - id: openwiki-source-c657bdb933b7ed64c860ab05
    resource: repo://scripts/android-permissions/permissions.test.mjs
  - id: openwiki-source-64cfb10f64bc60a5e55e4ded
    resource: repo://scripts/android-permissions/policy.json
  - id: openwiki-source-d730cd5560bd2ccb2bd1328e
    resource: repo://scripts/production-release/eas-submit.mjs
  - id: openwiki-source-5bb7a7442c09c2e571325b53
    resource: repo://scripts/production-release/local-controller.mjs
  - id: openwiki-source-7718d8047e7c1e0a6137f6de
    resource: repo://scripts/production-release/policy.json
  - id: openwiki-source-eca432bcfe70b04e1d09e3d3
    resource: repo://scripts/production-release/release-transaction.mjs
  - id: openwiki-source-a403a8897dea191dee6aa309
    resource: repo://scripts/production-release/release-transaction.test.mjs
  - id: openwiki-source-71e03e0099e7b28d5a243456
    resource: repo://scripts/production-release/run-local-build.mjs
  - id: openwiki-source-a43fcdd54439cd4258ab69e4
    resource: repo://scripts/production-release/verify-artifact.mjs
  - id: openwiki-source-ccd3d9e4de4c353ab98fedd2
    resource: repo://scripts/production-release/verify-source.mjs
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Integraciones retiradas y actualizaciones

Gymnasia mantiene tres fronteras separadas: VivaGym no pertenece al runtime; las credenciales históricas solo se conservan como objetivo de borrado; y el cliente no consulta, descarga ni instala actualizaciones. La entrega Android ocurre fuera de la aplicación mediante una transacción durable y auditable. Para el estado local general, véase [Estado local, persistencia y copias](../mobile/local-state-and-backup.md); para permisos y operación, [Permisos Android](../operations/android-permissions.md) y [Build, release y pruebas](../operations/build-release-and-testing.md).

## VivaGym está retirado del runtime

El contrato `vivagymRemoval.contract.test.ts` inspecciona los fuentes TypeScript/TSX ejecutables y prohíbe la interfaz, el protocolo MyVitale, el host, las rutas de OAuth y QR, y `react-native-qrcode-svg`. También comprueba que esa dependencia no esté en `apps/mobile/package.json`. Por tanto, no hay pestaña, autenticación, lectura de QR ni tráfico activo hacia VivaGym/MyVitale.

La retirada es específica: `react-native-qrcode-svg` no figura entre las dependencias directas, pero siguen presentes `react-native-svg`, `expo-secure-store` y `@react-native-async-storage/async-storage`; su presencia no reactiva VivaGym. El contrato es una comprobación estática de cadenas en fuentes TS/TSX, con exclusiones para pruebas, scripts, archivos públicos y dependencias, no una auditoría general de todo el código o tráfico.

La documentación o las claves heredadas no son una especificación para reactivarlo. Una integración futura tendría que diseñar y probar de forma explícita autorización, privacidad, red, almacenamiento, borrado y la superficie de usuario; no debe reintroducirse eliminando las aserciones de retirada.

### Credenciales heredadas: conservación pasiva y borrado total

`RETAINED_LEGACY_SECURE_STORE_KEYS` es una lista cerrada con `vivagym.email` y `vivagym.password`. El runtime no las lee ni escribe: `legacySecureStorage.ts` las declara para migración y `LOCAL_SECURE_DATA_MANIFEST` es el único consumidor ejecutable. Se preservan en el borrado de actividad y se eliminan únicamente en el borrado `all-personal`.

```mermaid
flowchart TD
    OldInstall["Instalación anterior"] --> SecureStore["SecureStore con claves heredadas"]
    SecureStore --> NormalUse["Uso normal sin VivaGym"]
    SecureStore --> ActivityDelete["Borrado de actividad"]
    ActivityDelete --> Preserve["Conserva las claves"]
    SecureStore --> FullDelete["Borrado all-personal"]
    FullDelete --> DeleteVerify["Elimina y verifica cada clave"]
    DeleteVerify --> Outcome["Resultado complete o incomplete"]
```

*Las claves de VivaGym son datos de migración pasivos: solo el borrado personal total intenta eliminarlas.*

El ejecutor de borrado procesa los destinos en paralelo. Cada operación de borrado y de comprobación tiene timeout; si el borrado falla no intenta verificar ese destino y registra el fallo como `delete`, `verify` o `timeout`. El informe solo es `complete` si todos los destinos se borraron y verificaron, de modo que el llamador puede informar o reintentar un resultado `incomplete` sin declarar un borrado no comprobado.

Las claves de almacenamiento normal se adaptan al entorno mediante `scopedStorageKey` y las de SecureStore mediante `scopedSecureStoreKey`; Production usa la clave base y Development/Staging usan un espacio de nombres. Esto evita que los valores heredados de un entorno se confundan con los de otro.

## No existe actualizador dentro del cliente

`updateRemoval.contract.test.ts` prohíbe en `App.tsx` el servicio, estado, controles, navegación y endpoint `/releases/latest` del actualizador anterior. `gymnasia.mobile.lastUpdateCheck` es solo una marca histórica: el arranque la elimina de AsyncStorage y el manifiesto de borrado total también la incluye; no desencadena una consulta de versión.

La prueba E2E `update-removal.e2e.mjs` exporta la variante web de Production con almacenamiento vacío, vigila el endpoint de GitHub Releases y falla si Inicio o Ajustes muestran los controles retirados o si se produce esa solicitud. Los contratos complementarios impiden que Development conserve el flujo VivaGym/MyVitale.

`REQUEST_INSTALL_PACKAGES` figura en `blockedPermissions` de `app.json` y en la política de permisos. Las comprobaciones de configuración y dependencias, más la inspección del manifest fusionado del artefacto, evitan que una dependencia lo reintroduzca. Este bloqueo limita al proceso de la aplicación: no impide que una persona instale externamente `gymnasia.apk`, pero la app no puede descargar ni instalar paquetes por sí misma.

La justificación textual de esa política aún afirma que Production se actualiza «exclusivamente mediante Google Play». Es una nota desactualizada: el flujo ejecutable admite publicar un APK para instalación directa en GitHub. La distribución externa no modifica el límite de runtime ni habilita actualización automática.

## Entrega Android externa

El workflow `.github/workflows/build-apk.yml` recibe `publication_target` manual (`play`, predeterminado, o `github-apk`) y crea una transacción cuyo destino queda fijado. Para un candidato nuevo compila AAB con el perfil `production` y APK con `production-apk`: el primer perfil reserva el `versionCode` remoto y el segundo lo reutiliza. Una reanudación puede validar o publicar resultados durables existentes en vez de recompilarlos, pero nunca puede cambiar el destino ni sustituir bytes ya validados.

- **`play`** envía exclusivamente el AAB validado mediante EAS Submit, al track **`production`** con `releaseStatus: completed`. Después de comprobar el receipt de Google, publica una GitHub Release con `gymnasia.aab`, `gymnasia.apk` y las evidencias.
- **`github-apk`** no llama a EAS Submit ni requiere credenciales de Google Play. Sigue exigiendo compilar y validar ambos formatos del mismo candidato, pero la Release final publica solo el APK y las evidencias de fuente, AAB y APK; elimina o rechaza AAB y evidencia de Play como assets públicos.

`Play Internal` es el GitHub Environment que protege el job de submission, no el track de Play. La configuración de submit y la política actual usan `production`. El lector de transacciones admite `internal`, `alpha` y `production` para validar historial, sin que eso permita crear nuevas transacciones en tracks antiguos.

```mermaid
flowchart TD
    Trigger["Push elegible o workflow dispatch"] --> Select["Selecciona transacción durable más antigua"]
    Select --> Source["Valida fuente y gates Production"]
    Source --> Draft["Crea o reanuda draft con inputs inmutables"]
    Draft --> BuildAAB["Build local AAB en wallabot"]
    BuildAAB --> BuildAPK["Build local APK con versionCode reservado"]
    BuildAPK --> Verify["Cuarentena y validación independiente"]
    Verify --> Target{"Destino"}
    Target --> Play["Intención y submission AAB a Play Production"]
    Play --> Receipt["FINISHED y recibo Google"]
    Receipt --> PlayRelease["Release con AAB y APK"]
    Target --> ApkRelease["Release con APK y evidencias"]
    PlayRelease --> External["Distribución externa al cliente"]
    ApkRelease --> External
```

*Los dos destinos requieren dos artefactos validados; solo `play` requiere un submission terminado y evidencia de Google Play.*

### Entrada, cola y operaciones manuales

El workflow se activa por `workflow_dispatch` o por cambios elegibles bajo `apps/mobile/**` en `main`; excluye scripts, Markdown, `public` y pruebas TypeScript. Solo continúa en `maximofn/gymnasia` y `refs/heads/main`. La concurrencia `android-production-release` no cancela una ejecución ya iniciada.

El selector atiende la transacción pendiente con menor versión semántica. Si se indica `target_version`, debe ser precisamente esa versión, así que no se puede saltar la cola. Las operaciones son:

- `reconcile`: crea, reanuda o verifica una release ya publicada;
- `retry-failed`: exige una transacción fallida y un motivo;
- `supersede-failed`: exige fallo, motivo y que `main` declare una versión posterior;
- `adopt-submission`: asocia el `submission_id` exacto a una intención Play incierta.

Una transacción pendiente no admite cambiar `publicationTarget`. Tras una publicación Play satisfactoria o una sustitución, `enqueue-next` puede solicitar la reconciliación de una versión posterior que ya esté en `main`; la rama `github-apk` no encadena otra publicación.

### Fuente, compilación y cuarentena

`verify:production-source` produce una única `ProductionSourceEvidenceV2` para ambos perfiles. Comprueba commit, limpieza y versión del checkout, su relación con `main`, controles remotos, destino de publicación y gates de Production. Además captura si los gates mutaron el checkout: un gate fallido o una mutación invalida el candidato. El draft conserva evidencia de fuente, snapshot y bundle de política, y los inputs de versión; en una reanudación los restaura en vez de recalcularlos.

La compilación se permite únicamente en el job autoalojado `compile-android`, sujeto al environment `Production`, en el runner desechable `wallabot`. Antes se reservan intentos locales con hashes de los inputs inmutables. `run-local-build.mjs` ejecuta `eas build --local --non-interactive --freeze-credentials`, registra commit, perfil, toolchain, hash SHA-256 y tamaño, y elimina checkout, material temporal y registro privado al acabar. No se crean builds EAS cloud; los binarios se transfieren como no confiables al job de verificación.

`verify-artifacts` los descarga en `/tmp/quarantine`, asocia cada resultado al intento reservado y verifica AAB y APK por separado. `verify-artifact.mjs` inspecciona configuración embebida, manifest, firma/certificado, permisos, recursos, versión, tamaño, hash y MIME; para AAB también valida con la versión y suma de bundletool fijadas. Escribe `ProductionArtifactEvidenceV2` antes de rechazar violaciones de política, de modo que una inspección completada deja evidencia incluso si falla la evaluación. Un error previo de lectura o inspección puede impedir crearla. Ambos artefactos han de compartir `versionCode`, y el AAB debe superar el suelo configurado de Play.

### Transacción durable, Play y publicación

La transacción V2 conserva las patas `aab`, `apk` y `play`. Las patas binarias pasan por `prepared`, `building`, `built`, `validated` o `failed`. La pata Play no puede prepararse hasta que AAB y APK estén validados. Para `github-apk`, Play debe permanecer `prepared`, sin intentos ni submission; la transacción se valida solo después de validar ambos artefactos. Para `play`, el estado global validado requiere un submission `FINISHED` y evidencia Play ligada a él.

```mermaid
stateDiagram-v2
    [*] --> prepared
    prepared --> building: reservar intentos locales
    building --> artifactsValidated: validar AAB y APK
    building --> failed: build o validación falla
    artifactsValidated --> submitting: intención Play
    submitting --> validated: FINISHED y evidencia Play
    artifactsValidated --> validated: publicación github-apk
    submitting --> failed: fallo o estado incierto
    failed --> prepared: reintento autorizado
    failed --> superseded: sustitución autorizada
```

*La transacción distingue artefactos validados de una publicación Play verificada; `github-apk` no puede iniciar transiciones de Play.*

Antes de contactar EAS, la ruta Play persiste una intención ligada al hash del AAB validado y al `versionCode`, y sube solo ese archivo por `--path`. Conserva el submission ID, espera un estado terminal y verifica mediante una cuenta de servicio de Google el bundle y track recibidos antes de crear evidencia Play. Si EAS pudo aceptar la solicitud sin devolver ID, se marca `uncertain`: está prohibida la re-subida automática y se requiere `adopt-submission`. Si un submission conocido termina `ERRORED` o `CANCELED`, un reintento motivado reutiliza su ID sin cargar de nuevo el AAB.

Antes de hacer pública la Release, los validadores vuelven a comprobar draft, commit, tamaños, MIME, hashes y la cadena de evidencias. La ruta Play exige AAB, APK, evidencia de fuente y de ambos artefactos, evidencia Play, receipt de Google y transacción. La ruta GitHub APK exige las dos evidencias de artefacto para probar el candidato común, pero publica solo el APK y prohíbe assets de AAB y Play.

## Comprobaciones focalizadas

| Cambio o riesgo | Comprobación | Qué acredita |
| --- | --- | --- |
| Reaparición de VivaGym, MyVitale, QR o dependencia QR | `npm run test:deterministic` | Ausencia de protocolo e interfaz; lista de claves limitada al borrado. |
| Reaparición del actualizador | `npm run test:deterministic` | Ausencia de UI, servicio y endpoint, y limpieza de la marca heredada. |
| Superficie o peticiones del actualizador retirado | `npm run test:update-removal:e2e` | Production no muestra controles ni solicita GitHub Releases. |
| Permisos Android | `npm run check:android-permissions && npm run test:android-permissions` | Bloqueo de permisos, incluidos los aportados por dependencias. |
| Fuente y artefactos Production | `npm run verify:production-source` y `npm run verify:production-artifact` | Correspondencia de candidato, política, snapshot y binario. |
| Recuperación y publicación | `npm run test:production-release` | Cola, destino inmutable, transiciones, submission por path, incertidumbre y aislamiento de `github-apk`. |

Al cambiar recuperación o entrega, el foco son los tests de `release-transaction.mjs`, `publish-github-apk.mjs` y el workflow: cubren selección semver, no duplicar un submission incierto, reintentos por ID, assets permitidos y la separación de la ruta manual `github-apk` de credenciales y herramientas de Play.
