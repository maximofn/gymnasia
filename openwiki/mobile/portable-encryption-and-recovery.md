---
type: referencia técnica
title: Cifrado portátil y recuperación
description: Formato del sobre cifrado portable, importación de copias y recuperación segura del almacenamiento local y la memoria personal. Explica las validaciones y los fallos que impiden reemplazar datos locales sin confirmación o verificación.
tags: [mobile, backup, encryption, recovery, privacy, local-storage]
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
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
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
---

# Cifrado portátil y recuperación

Gymnasia opera localmente estos flujos: la persona guarda y transporta copias, mientras que una cuarentena conserva datos que la aplicación no puede leer o reemplazar con seguridad. Los artefactos pueden contener actividad, mediciones, conversaciones, memoria personal y, en web, credenciales de IA. El código cifra y descifra localmente; no ofrece recuperación de una contraseña perdida, identidad del titular, sincronización ni garantía de que un destino de compartición conserve el archivo.

## Artefactos y compatibilidad

- La salida de copia actual es `.gymnasia`, con MIME `application/vnd.gymnasia.encrypted`. Su sobre v3 (`GYMENC03`) cifra un ZIP cuyo `manifest.json` es un backup v3; no se exporta el ZIP desnudo.
- La compatibilidad de entrada está separada: JSON de backup v1 y ZIP con manifiesto v2. Un ZIP v3 sin sobre no es una entrada compatible normal.
- Las exportaciones de recuperación usan el mismo sobre, pero su plaintext es un JSON de esquema 1 de tipo `local-store-recovery` o `personal-memory-recovery`, no una copia importable por el restaurador de backups.

```mermaid
flowchart TD
  Export["Exportar copia o recuperación"] --> Package["ZIP v3 o JSON de recuperación"]
  Package --> Encrypt["Sobre GYMENC03"]
  Encrypt --> Share["Archivo .gymnasia"]
  Pick["Seleccionar archivo"] --> Prefix{"Prefijo cifrado"}
  Prefix -->|"GYMENC03"| Password["Solicitar contraseña"]
  Password --> Decrypt["Autenticar y descifrar"]
  Decrypt --> VerifyV3["Verificar paquete v3"]
  Prefix -->|"ZIP"| VerifyV2["Leer manifiesto v2"]
  Prefix -->|"JSON"| VerifyV1["Validar payload v1"]
  VerifyV3 --> Pending["Importación pendiente"]
  VerifyV2 --> Pending
  VerifyV1 --> Pending
  Pending --> Confirm{"Confirmar reemplazo"}
  Confirm -->|"sí"| Apply["Aplicar efectos locales"]
  Confirm -->|"no"| Clean["Limpiar buffers y temporales"]
  Corrupt["Almacén ilegible"] --> Quarantine["Cuarentena sin sobrescribir"]
  Quarantine --> Snapshot["Restaurar snapshot verificado"]
  Quarantine --> ExportRecovery["Exportar JSON cifrado"]
  Quarantine --> Retry["Reintentar lectura"]
  Quarantine --> Discard["Descartar tras confirmar"]
```

*El diagrama distingue la importación confirmada de una copia y las rutas de recuperación que no sobrescriben datos ilegibles automáticamente.*

## Sobre portable v3

El formato, implementado en `apps/mobile/backup/portableEncryption.ts`, acepta un `PortableByteSource`: web, nativo y Node pueden leer por rangos sin cargar el ciphertext completo. El cifrador recibe el plaintext completo, pero produce header y ciphertext por fragmentos de 1 MiB.

La secuencia es: ocho bytes ASCII `GYMENC03`; longitud big-endian de 32 bits; header JSON UTF-8 canónico de hasta 4096 bytes; y ciphertext con tag de 16 bytes por fragmento. El header tiene exactamente `app`, `type`, `schemaVersion`, `kdf`, `aead` y `plaintextBytes`. Fija `app: "gymnasia"`, `type: "encrypted-portable"`, esquema 3, `scrypt` (`N=32768`, `r=8`, `p=3`, 32 bytes, salt de 16 bytes) y `xchacha20-poly1305` (fragmentos de 1048576 bytes y prefijo nonce de 16 bytes).

Cada nonce concatena el prefijo aleatorio con el índice big-endian de 64 bits; el AAD concatena el prefijo, la longitud y el header con ese índice. El lector exige parámetros y claves exactos, hex minúsculo de tamaño exacto, serialización canónica y tamaño total exacto. Rechaza truncamiento y bytes sobrantes antes de derivar la clave. Salvo `unsupported-version`, los defectos estructurales, una contraseña errónea y una etiqueta inválida se presentan como `invalid-password-or-corrupt`, evitando un oráculo de formato.

El límite de plaintext es 220 MiB. Aunque el ciphertext se procesa por fragmentos, el descifrador reserva un `Uint8Array` para todo el plaintext declarado. `scryptAsync` limita su memoria a 64 MiB; clave, contraseña codificada, salt, prefijo nonce, fragmentos y plaintext de error se ponen a cero cuando es posible. La interfaz exige para crear una contraseña de 12 a 128 puntos de código Unicode y no más de 512 bytes UTF-8; no recorta espacios. Al desbloquear solo exige una contraseña no vacía. El modal desactiva capitalización, autocorrección y autocompletado, y limpia su estado al cerrarse.

Esto proporciona confidencialidad e integridad del archivo frente a quien no conoce la contraseña. No protege el plaintext tras descifrarlo ni sustituye controles de acceso al dispositivo o directorio donde se guarda.

## Copia de usuario: construcción e importación

`runBackupExport` construye datos sin credenciales, normaliza preferencias y sustituye todas las `photo_uri` del manifiesto por `null`. Selecciona fotos de mediciones de más reciente a más antigua, deduplica bytes por SHA-256 y registra enlaces medición–asset. El ZIP contiene `manifest.json` y `media/<sha256>.jpg`; sus fechas son fijas. Una foto ausente, ilegible, inválida o fuera de límite se omite sin eliminar la medición numérica.

Antes de empaquetar, `measurementMedia` normaliza las fotos externas a JPEG, limita el borde mayor a 2048 píxeles y elimina metadatos. En nativo guarda los bytes por hash en el directorio propio; tras compartir la copia, exportar puede migrar las URI antiguas del store a esas rutas. Al importar comprueba el hash original, elimina metadatos y guarda con el hash de los bytes saneados. En web no crea una URI persistente. Véase también [Mediciones](measurements.md).

Si la memoria personal no se puede leer durante la exportación, se omite y se advierte: una copia sin ese campo conserva la memoria local al restaurarse, en vez de reemplazarla por una memoria vacía. Si la copia sí incluye memoria pero la memoria local es inaccesible, la importación se detiene antes del commit de proveedores, aunque ya podría haber escrito fotos.

Los límites son 500 fotos o enlaces, 5 MiB por JPEG, 200 MiB de medios, 8 MiB de manifiesto y 220 MiB de paquete. Al crear se exige que cada asset declarado tenga bytes y tamaño declarados. Al leer, el manifiesto verifica identidad, versión, IDs únicos, rutas internas exactas, MIME JPEG, presupuestos, hashes, enlaces no ambiguos y motivos de omisión conocidos. Solo se restaura una foto con tamaño, SHA-256 y estructura JPEG válidos; en web la foto no tiene URI persistente y queda `null`.

El selector no confía en extensión ni MIME: acepta MIME específico, ZIP, JSON, texto y genérico; primero inspecciona el prefijo. Para un sobre cifrado conserva temporalmente el archivo, pide contraseña y valida el ZIP v3 descifrado antes de crear `PendingBackupImport`. Sin prefijo, limita la carga no cifrada a 220 MiB e interpreta una firma ZIP solo como v2 y el resto solo como JSON v1. La selección no escribe el store. Cancelar contraseña o confirmación elimina el temporal nativo y borra buffers retenidos cuando es posible.

Al confirmar, v2 se vuelve a leer y verificar. La aplicación normaliza estrictamente el store antes de confirmar proveedores; conserva las API keys locales y el `workspace_id` local de Anthropic al fusionar proveedores. Conserva `toolOperationReceipts` locales para no repetir operaciones ambiguas y vacía `toolUndoJournal`, cuyos snapshots describen el estado anterior. Actualiza preferencias, alimentos y memoria si la copia la incluía, cierra la sesión de entrenamiento activa y programa una limpieza de fotos huérfanas.

### Efectos parciales

La restauración no es una transacción distribuida. Durante la aplicación, los JPEG válidos se escriben antes de la normalización estricta, del commit de proveedores y de los demás reemplazos de runtime. Un fallo posterior puede dejar una foto creada; la limpieza de huérfanos es oportunista. No hay rollback coordinado entre filesystem, `AsyncStorage`, configuración segura de proveedores, alimentos, memoria y estado React. Los cambios a este flujo deben conservar la validación previa y describir los efectos parciales en vez de prometer atomicidad.

## Cuarentena del LocalStore

`LocalStoreRecoveryRepository` serializa sus operaciones. Valida la forma del agregado y admite migraciones de campos faltantes; un snapshot solo es utilizable si tiene versión 1, SHA-256 coincidente y payload válido. Antes de un commit normal, comprueba que no exista cuarentena y que el primary sea seguro de reemplazar. Tras escribir, relee y valida el primary antes de crear el snapshot; una escritura no verificable crea cuarentena y bloquea futuras escrituras ordinarias.

Un primary inválido, ausente cuando existe snapshot, ilegible o ambiguo no se sobrescribe: se conserva un `rawPayload` cuando está disponible, su hash y problemas saneados. Una cuarentena válida persiste como bloqueo incluso si el primary parece válido tras reiniciar. La pantalla de recuperación no hidrata el runtime ni usa proveedores de IA y ofrece:

- restaurar el último snapshot verificado, eliminando la cuarentena solo después de un commit verificado;
- exportar el material dañado solo si hay `rawPayload`;
- reintentar una lectura reparada externamente, la única ruta que ignora temporalmente el bloqueo existente;
- descartar con confirmación, eliminar el agregado, snapshot, cuarentena y claves de sesión dependientes, y crear un estado inicial que conserva la configuración de proveedores y las particiones independientes.

La exportación `local-store-recovery` incluye metadatos, advertencia y el registro de cuarentena en JSON. La exportación de memoria dañada usa `personal-memory-recovery` y su original de memoria. Ambas se cifran con el sobre portable y se nombran como recuperación. Son salidas para inspección o intervención manual, no entradas del importador de backups.

## CLI de descifrado

En una máquina y directorio controlados, use:

```bash
npm run decrypt:recovery -- --input <archivo.gymnasia> --output <destino.json>
```

La CLI rechaza entrada y salida iguales, una entrada que no sea archivo o supere el límite del sobre, y un destino existente. En modo manual pide la contraseña en TTY sin eco; `--password-stdin` queda para automatización. Después de autenticar el sobre, exige UTF-8 y JSON con `app: "gymnasia"`, esquema 1, `recovery` y tipo `local-store-recovery` **o** `personal-memory-recovery`. Crea el destino exclusivamente con `0600`, vuelve a aplicar ese modo y borra un resultado parcial si falla la escritura; finalmente intenta borrar el plaintext en memoria. No valida ni reinyecta `recovery.rawPayload` en el almacenamiento local.

## Pruebas y cambios seguros

- `apps/mobile/backup/portableEncryption.test.ts` fija el vector del sobre, el round-trip multiframe, límites de contraseña, alteración, truncamiento y bytes extra.
- `apps/mobile/backup/backupFormat.test.ts` cubre producción v3, lectura explícita v1/v2, deduplicación, límites, hashes, rutas y enlaces de medios.
- `apps/mobile/persistence/localStoreRecovery.test.ts` cubre cuarentena byte a byte, snapshots verificables, bloqueo persistente, commits ambiguos y descarte aislado.
- `npm run test:storage-recovery:e2e` recorre la recuperación web: no sobrescribe JSON roto, cifra la exportación y no contacta proveedores. `npm run test:memory-recovery:e2e` cubre la memoria dañada. `npm run test:recovery-cli` comprueba descifrado, permisos y no sobrescritura de la CLI.

Consulte [Estado local, recuperación, borrado y copias](local-state-and-backup.md) para propiedad y borrado de particiones, y [Build, release y estrategia de validación](../operations/build-release-and-testing.md) para el conjunto de checks operativo.
