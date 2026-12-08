---
type: referencia técnica
title: Cifrado portátil y recuperación
description: Contrato del sobre cifrado portable v3 de Gymnasia, el empaquetado e importación de copias y la recuperación local desde cuarentena. Describe límites, fallos seguros y validaciones para operar o cambiar estos flujos sin exponer datos sensibles.
tags: [mobile, backup, encryption, recovery, privacy, local-storage]
sources:
  - id: openwiki-source-929e8e1df23628a3f3848ff8
    resource: repo://apps/mobile/App.tsx
  - id: openwiki-source-c369f04b4bd4848feade9def
    resource: repo://apps/mobile/backup/backupFormat.test.ts
  - id: openwiki-source-e0b23d15e51e3e1d52dd696a
    resource: repo://apps/mobile/backup/backupFormat.ts
  - id: openwiki-source-c13b295e970a1149f0f40cbd
    resource: repo://apps/mobile/backup/measurementMedia.ts
  - id: openwiki-source-cb3899d51b4f7908c2bcca38
    resource: repo://apps/mobile/backup/portableEncryption.test.ts
  - id: openwiki-source-8756ebcba5040e69bc188ab4
    resource: repo://apps/mobile/backup/portableEncryption.ts
  - id: openwiki-source-85f985fa223d29eb9c8b24fa
    resource: repo://apps/mobile/backup/PortablePasswordModal.tsx
  - id: openwiki-source-d84b62e4a597047843fbd320
    resource: repo://apps/mobile/LocalStoreRecoveryScreen.tsx
  - id: openwiki-source-7385ff07d119a125cc2d0f88
    resource: repo://apps/mobile/persistence/localStoreRecovery.test.ts
  - id: openwiki-source-f6b98cd46b889ff9fc8877c4
    resource: repo://apps/mobile/persistence/localStoreRecovery.ts
  - id: openwiki-source-566414ee4d2c02f464360b14
    resource: repo://apps/mobile/scripts/storage-recovery.e2e.mjs
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-3ab934c3755042efcadeb0bc
    resource: repo://scripts/decrypt-recovery.test.mjs
  - id: openwiki-source-d7297987d11526bafa6d5df8
    resource: repo://scripts/decrypt-recovery.ts
generated: { by: "openwiki/0.6.0", at: "2026-12-08T19:51:36.183Z" }
verified:
  - by: openwiki/0.6.0
    at: 2026-12-08T19:51:36.183Z
---

# Cifrado portátil y recuperación

Gymnasia es local-first: una copia portable la guarda y transporta la persona usuaria, y una cuarentena protege el almacenamiento local que no se puede leer o sustituir con seguridad. Ambos artefactos pueden contener datos de salud, conversaciones y, en web, credenciales de IA; ninguno se envía a un servicio para cifrar, descifrar o recuperar.

Hay que separar dos capas y sus versiones:

- **Sobre portable cifrado v3 (salida actual):** archivo `.gymnasia` con MIME `application/vnd.gymnasia.encrypted`, prefijo `GYMENC03`, KDF y AEAD. Es el contenedor que cifra tanto una copia de usuario como una exportación de cuarentena.
- **Contenido de la copia normal actual:** el plaintext del sobre es un ZIP con `manifest.json` de backup **v3** y JPEG opcionales. No se exporta como ZIP desnudo.
- **Compatibilidad solo de entrada:** JSON de backup **v1** y ZIP con manifiesto **v2**. El importador los identifica y lee en rutas deliberadamente distintas; no son salidas actuales y no tienen el sobre cifrado v3.
- **Exportación de recuperación:** usa el mismo sobre v3, pero su plaintext es JSON `local-store-recovery` de esquema 1, no un backup importable de usuario.

## Recorrido de exportación e importación

La acción de configuración abre `PortablePasswordModal`; la creación exige confirmación de contraseña y el desbloqueo pide una contraseña no vacía. El modal usa entrada secreta, desactiva autocapitalización, autocorrección y autocompletado, y vacía contraseña, confirmación y error local al cerrarse. La política para crear contraseñas es de 12 a 128 puntos de código Unicode y como máximo 512 bytes UTF-8; no recorta espacios. La aplicación advierte que no almacena la contraseña y que perderla hace irrecuperable el archivo.

```mermaid
sequenceDiagram
  participant Person as Persona usuaria
  participant App as App movil
  participant Media as Medios de mediciones
  participant Cipher as Sobre portable v3
  participant Picker as Selector de archivos
  Person->>App: Exportar y crear contraseña
  App->>Media: Leer fotos candidatas
  App->>App: Crear ZIP con manifiesto v3
  App->>Cipher: Cifrar ZIP localmente
  Cipher-->>Person: Descargar o compartir .gymnasia
  Person->>Picker: Elegir archivo
  Picker-->>App: Archivo temporal o File
  App->>App: Detectar prefijo
  alt Sobre GYMENC03
    App->>Person: Pedir contraseña para desbloquear
    App->>Cipher: Autenticar y descifrar
    Cipher-->>App: ZIP plaintext
    App->>App: Validar paquete v3
  else ZIP heredado
    App->>App: Leer manifiesto v2 explícitamente
  else JSON heredado
    App->>App: Analizar payload v1 explícitamente
  end
  App->>Person: Mostrar confirmación de reemplazo
  Person->>App: Confirmar
  App->>App: Aplicar importación y cerrar sesión activa
```

*La detección por bytes evita depender de extensión o MIME; el reemplazo ocurre solo después de preparar y confirmar una importación pendiente.*

### Salida de usuario

`runBackupExport` proyecta el `LocalStore`, preferencias, alimentos personales y memoria personal, sanea la proyección para no escribir credenciales y cambia todas las `photo_uri` del manifiesto a `null`. Lee las fotos como candidatos y crea un manifiesto v3 con una tabla de assets y enlaces `measurementId`–`assetId`. El ZIP contiene `manifest.json` y, para cada asset elegido, `media/<sha256>.jpg`; las fechas ZIP son fijas para una generación reproducible.

Los bytes idénticos se deduplican por SHA-256 y las candidatas se ordenan de más reciente a más antigua. Las mediciones numéricas siguen en el manifiesto aun si una foto falta, no se puede leer, no es válida o rebasa un límite; el manifiesto registra una omisión. Los límites del plaintext son 500 fotos/enlaces, 5 MiB por JPEG, 200 MiB de medios, 8 MiB de manifiesto y 220 MiB para el ZIP completo. Al crear el paquete, cada asset declarado debe tener bytes presentes y tamaño idéntico al declarado.

En web, el sobre se construye como `Blob` y se descarga; en nativo se escribe por fragmentos en un archivo de caché, se abre el diálogo de compartir y se borra el temporal en `finally`. Tras crear el archivo se actualiza `lastBackupAt`: señala que la app produjo la copia, no que el destino la haya conservado.

### Detección, validación y aplicación

El selector acepta MIME específico, ZIP, JSON, texto y genérico porque los gestores de archivos no garantizan el MIME. Primero lee solo el prefijo: si es `GYMENC03`, conserva temporalmente el origen, pide contraseña y aplica `decryptPortablePayload`. Si no, carga como máximo 220 MiB: una firma ZIP se interpreta **solo** como manifiesto v2 y lo demás se analiza **solo** como payload JSON v1. Así un ZIP v3 sin cifrar no es una entrada normal compatible.

Una entrada v3 se descifra y verifica antes de convertirse en `PendingBackupImport`; el plaintext se pone a cero después de analizarlo. Para ZIP v2 se vuelve a leer y verificar al confirmar. Cancelar la contraseña o la confirmación borra la copia temporal nativa y sobrescribe los buffers pendientes que conserva la app cuando es posible.

La comprobación ZIP limita la descompresión a entradas permitidas: valida identidad de Gymnasia y versión esperada, mediciones con IDs únicos, lista de medios, rutas exactas `media/<sha256>.jpg`, MIME JPEG, tamaños y presupuesto, hashes, enlaces sin ambigüedad y causas de omisión conocidas. Solo incorpora un JPEG cuyo tamaño y SHA-256 coinciden y cuya estructura es válida; un medio fallido queda fuera, con `photo_uri: null`, sin invalidar sus datos numéricos. En web no hay URI propia persistente para restaurar la foto; también queda en `null`. El JSON v1 conserva sus URI como ruta de migración y trata de normalizarlas en el dispositivo receptor.

### Qué se comprueba antes de escribir, y qué no es atómico

La confirmación no significa que toda la restauración sea una transacción. Antes de que exista una importación pendiente, v3 ya autenticó el sobre y verificó el ZIP; v1 validó su payload y v2 validó al menos su manifiesto. Al confirmar, v2 vuelve a leer y verificar el paquete completo. **Pero** durante la aplicación se escriben primero los JPEG válidos en el medio local y solo después se construye el agregado, se ejecuta `normalizeStore` en modo `strict` y se confirma la configuración de proveedores. Por tanto, una foto puede haberse creado aunque una validación o un commit posterior haga fallar la restauración; la barrida de huérfanos es oportunista, no un rollback de errores.

Una vez que el store importado pasa la normalización estricta, la app conserva las API keys locales y el `workspace_id` local de Anthropic al fusionar proveedores, y exige que el commit de esa configuración siga vigente. Publica el reemplazo del `LocalStore`, normaliza preferencias, reemplaza alimentos y memoria personal e invalida su caché. Conserva los recibos locales de operaciones del agente para no repetir una operación ambigua, pero vacía `toolUndoJournal`: sus snapshots describen el estado anterior y no pueden deshacer sobre datos restaurados. Por último cierra la sesión activa y barre fotos huérfanas.

Estas operaciones cruzan React, el runtime persistente basado en `AsyncStorage`, `SecureStore`, el almacenamiento de memoria/alimentos y el sistema de archivos: **no son atómicas entre sí**. Un fallo después de un paso ya realizado no activa rollback coordinado; el código limpia buffers y temporales de importación en `finally` y muestra el error, pero un cambio seguro debe conservar la validación previa, hacer explícitos los efectos parciales y no prometer reversión completa.

## Contrato interoperable del sobre v3

El formato es independiente de Expo: `PortableByteSource` aporta tamaño y lecturas por rango, lo que permite descifrar desde `File` web, archivo nativo o descriptor Node sin cargar el ciphertext entero. El writer recibe el plaintext completo, pero genera header y ciphertext por fragmentos de 1 MiB.

```mermaid
flowchart TD
  Plain["Plaintext hasta 220 MiB"] --> Split["Fragmentos de 1 MiB"]
  Password["Contraseña"] --> Scrypt["scrypt"]
  Salt["Salt aleatorio de 16 bytes"] --> Scrypt
  Scrypt --> Key["Clave de 32 bytes"]
  Prefix["GYMENC03 y longitud"] --> AAD["AAD por fragmento"]
  Header["JSON canónico"] --> AAD
  Nonce["Prefijo aleatorio de 16 bytes"] --> NonceIndex["Nonce con índice de 64 bits"]
  Split --> Seal["XChaCha20 Poly1305"]
  Key --> Seal
  NonceIndex --> Seal
  AAD --> Seal
  Seal --> Envelope["Prefijo más header más ciphertext y tag"]
```

*Cada fragmento usa un nonce y AAD derivados de su índice, y el header completo queda autenticado junto con cada fragmento.*

La secuencia de bytes es:

1. ocho bytes mágicos ASCII `GYMENC03`;
2. longitud big-endian de 32 bits del header;
3. header JSON UTF-8 canónico, de 1 a 4096 bytes;
4. ciphertext de cada fragmento seguido por su tag de 16 bytes.

El header tiene exactamente las claves `app`, `type`, `schemaVersion`, `kdf`, `aead` y `plaintextBytes`: `app` es `gymnasia`, `type` es `encrypted-portable`, y `schemaVersion` es 3. `kdf` fija `scrypt` con `N=32768`, `r=8`, `p=3`, salida de 32 bytes y `saltHex` de 16 bytes. `aead` fija `xchacha20-poly1305`, `chunkBytes=1048576` y `noncePrefixHex` de 16 bytes. El nonce final concatena ese prefijo con el índice big-endian de 64 bits; el AAD concatena todos los bytes de prefijo/header con el mismo índice.

El lector exige esas claves exactas, parámetros exactos, hex minúsculo con longitud exacta, `plaintextBytes` entero seguro positivo de hasta 220 MiB y serialización `JSON.stringify` idéntica al header recibido. Calcula el número de fragmentos y exige que el tamaño total sea exacto: no acepta header no canónico, truncamiento ni bytes sobrantes. Solo `unsupported-version` se muestra como necesidad de una app más reciente; cualquier otro fallo estructural, contraseña incorrecta, tag inválido o corrupción se colapsa en `invalid-password-or-corrupt`. Esto evita convertir los mensajes de error en un oráculo sobre el archivo.

`scryptAsync` limita su memoria a 64 MiB y cede periódicamente al runtime. Durante cifrado y descifrado se ponen a cero los buffers de contraseña codificada, clave, salt, prefijo nonce y fragmentos temporales cuando es posible. El descifrado debe reservar un `Uint8Array` del tamaño de plaintext declarado: el fragmentado reduce lecturas y procesamiento de ciphertext, **no** elimina el coste de memoria del plaintext final. El límite de 220 MiB y la comprobación del tamaño del archivo cifrado existen también para acotar esa asignación.

### Límites de seguridad que no cubre

El cifrado autentica confidencialidad e integridad del archivo frente a quien no conoce la contraseña; no recupera una contraseña perdida, no autentica identidad, no sincroniza ni conserva copias, y no protege el plaintext una vez abierto. La UI y la CLI deben evitar registrar contraseña, plaintext o `rawPayload`; los diagnósticos de estructura muestran rutas y códigos saneados, no valores ni nombres de campos desconocidos. Quien cambie parámetros o el orden JSON del sobre debe crear y soportar explícitamente una versión: el lector v3 no negocia variantes de algoritmo.

## Cuarentena local y descifrado seguro

`LocalStoreRecoveryRepository` inspecciona agregado primario, snapshot y cuarentena de forma serializada. Un snapshot aceptable tiene versión 1, payload JSON con forma válida y SHA-256 coincidente. Un primary inválido, ausente pese a snapshot, ilegible o no verificable tras escritura produce/respeta una cuarentena con payload bruto si está disponible, su hash y incidencias saneadas. Una cuarentena válida bloquea commits ordinarios incluso si el primary parece válido tras reiniciar; ello evita escribir encima de los datos que motivaron el bloqueo.

La pantalla de recuperación no hidrata el runtime ni llama a proveedores de IA. Presenta, según disponibilidad, restaurar el último snapshot verificado, guardar la copia dañada protegida, reintentar después de una reparación externa o descartar con confirmación. El reintento es el único recorrido que ignora una cuarentena existente para inspeccionar un primary reparado; si logra un commit verificado, la elimina. Restaurar también la elimina solo tras reescribir y verificar el snapshot. Descartar elimina el agregado, snapshot, cuarentena y claves de sesión dependientes, y crea un estado inicial que conserva la configuración actual de proveedores; no borra las particiones independientes.

La exportación de cuarentena solo se habilita si hay `rawPayload`. Serializa un documento con identidad Gymnasia, `type: "local-store-recovery"`, `schemaVersion: 1`, metadatos de exportación, advertencia de sensibilidad y el registro de cuarentena; lo cifra mediante el mismo flujo de contraseña y sobre v3. No debe enviarse al importador de backups ni tratarse como una copia regular.

### Límites y separación de responsabilidades

El **snapshot interno** y la **cuarentena interna** son registros de `AsyncStorage`, no copias portátiles ni artefactos cifrados por contraseña. El snapshot se crea únicamente después de que la escritura del primary se pueda leer de vuelta y validar; además, al inspeccionarlo se exige versión, SHA-256 y forma válida del payload. Por tanto, solo un snapshot que pasa esas comprobaciones es candidato a restauración automática.

La cuarentena tiene el objetivo opuesto: conservar el texto crudo y las incidencias cuando no es seguro interpretarlo o sustituirlo. Que tenga un hash permite detectar que el `rawPayload` almacenado ya no coincide, pero no convierte JSON roto, un fallo de lectura ni una escritura ambigua en datos restaurables. Si no hay snapshot verificado, la pantalla ofrece preservar el material para análisis, reintentar la lectura o descartarlo explícitamente; no promete reparar ni restaurar una corrupción no verificable.

La exportación portable de esa cuarentena es una **salida forense protegida**, no una ruta de importación. La app no la pasa al importador de backups, y la CLI solo autentica el sobre y comprueba el documento externo de recuperación antes de escribir un JSON para inspección manual. Ninguno de esos pasos valida ni reinyecta el `recovery.rawPayload` en el almacén local.

### Procedimiento con la CLI

Descifre la exportación únicamente en una máquina y directorio controlados, y trate el JSON resultante como información sensible:

```bash
npm run decrypt:recovery -- --input <archivo.gymnasia> --output <destino.json>
```

La CLI comprueba que entrada y salida sean distintas, que la entrada sea un archivo y no supere el máximo del sobre cifrado, y que el destino no exista. Pide la contraseña en un TTY sin eco; `--password-stdin` está reservado a automatización y no es el procedimiento manual recomendado. Después valida que el plaintext UTF-8 sea JSON con `app: "gymnasia"`, `type: "local-store-recovery"`, esquema 1 y campo `recovery`, antes de crear la salida exclusivamente con modo `0600`. Si una escritura falla, cierra y elimina el parcial; al final borra el buffer plaintext de memoria cuando es posible. La herramienta no repara ni reimporta el contenido: permite inspección o recuperación manual posterior sin sobrescribir el almacenamiento original.

## Cambio seguro y pruebas focalizadas

- Para tocar el envelope, conserve el vector determinista y las pruebas de round-trip por más de un fragmento, alteración, truncamiento, bytes sobrantes y contraseña. `apps/mobile/backup/portableEncryption.test.ts` es la especificación ejecutable del wire format.
- Para tocar paquetes o medios, pruebe producción v3, lectura v1/v2 explícita, límites, deduplicación/prioridad, validación de rutas y enlaces, SHA-256 y que una foto corrupta no descarte la medición. `apps/mobile/backup/backupFormat.test.ts` cubre esas fronteras.
- Para tocar la cuarentena, pruebe que el primary se conserva byte a byte, que snapshot y hash se verifican, que el lock persiste, que la escritura ambigua queda bloqueada y que el descarte no borra datos independientes. La unidad responsable es `apps/mobile/persistence/localStoreRecovery.test.ts`.
- Ejecute la integración web `npm run test:storage-recovery:e2e` al modificar la interfaz, persistencia o exportación de recuperación, y `npm run test:recovery-cli` al cambiar el procedimiento Node. La E2E comprueba que el JSON defectuoso no se sobrescribe, que la exportación se cifra y que el flujo de recuperación no contacta proveedores; no sustituye una prueba en iOS/Android.

Consulte [Estado local, recuperación, borrado y copias](local-state-and-backup.md) para propiedad de particiones y borrado, y [Build, release y estrategia de validación](../operations/build-release-and-testing.md) para la selección de checks y sus límites.
