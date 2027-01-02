---
type: referencia de persistencia
title: Estado local y copias
description: Contrato local-first para cargar, normalizar, recuperar, respaldar y borrar el estado local de Gymnasia Mobile sin sobrescribir datos no verificables.
tags: [local-first, persistence, backup, recovery, mobile]
openwiki_generated: true
sources:
  - id: openwiki-source-1120d27174dc5514893a227c
    resource: repo://apps/mobile/agent/personalData.contract.test.ts
  - id: openwiki-source-98e300a08b181f278443549a
    resource: repo://apps/mobile/agent/providerConfigurationPersistence.ts
  - id: openwiki-source-d3be928c369037f29888bc0b
    resource: repo://apps/mobile/agent/toolExecutor.ts
  - id: openwiki-source-87b29eb5813e0867475b958b
    resource: repo://apps/mobile/agent/toolOperationReceipts.ts
  - id: openwiki-source-acddccd2ac3211eac2efdd6f
    resource: repo://apps/mobile/agent/toolUndoJournal.ts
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
  - id: openwiki-source-8f1adfb78bfa21cdd364934d
    resource: repo://apps/mobile/catalogCache.ts
  - id: openwiki-source-997461d2f9cf061268adfc05
    resource: repo://apps/mobile/catalogs/exerciseCatalogRuntime.ts
  - id: openwiki-source-318f06e80876ecd0a060af5a
    resource: repo://apps/mobile/persistence/localStoreModel.ts
  - id: openwiki-source-7385ff07d119a125cc2d0f88
    resource: repo://apps/mobile/persistence/localStoreRecovery.test.ts
  - id: openwiki-source-f6b98cd46b889ff9fc8877c4
    resource: repo://apps/mobile/persistence/localStoreRecovery.ts
  - id: openwiki-source-2c7bb274ff3842d79f3b5fb9
    resource: repo://apps/mobile/persistence/localStoreRuntime.ts
  - id: openwiki-source-e31b724b23c1f9dfa27ee81d
    resource: repo://apps/mobile/platform/catalogArtifactStorage.test.ts
  - id: openwiki-source-7bb681db9716652e0e03a06b
    resource: repo://apps/mobile/platform/catalogArtifactStorage.ts
  - id: openwiki-source-566414ee4d2c02f464360b14
    resource: repo://apps/mobile/scripts/storage-recovery.e2e.mjs
  - id: openwiki-source-3c944c63cf864826c8ed237d
    resource: repo://apps/mobile/storage/localDataDeletion.test.ts
  - id: openwiki-source-eb61d67eccd058343c908bca
    resource: repo://apps/mobile/storage/localDataDeletion.ts
  - id: openwiki-source-b07bed6982772a253ff77116
    resource: repo://apps/mobile/storage/storageUsage.ts
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-d7297987d11526bafa6d5df8
    resource: repo://scripts/decrypt-recovery.ts
generated: { by: "openwiki/0.6.0", at: "2027-01-02T16:31:24.086Z" }
verified:
  - by: openwiki/0.6.0
    at: 2027-01-02T16:31:24.086Z
---

# Estado local y copias

Gymnasia Mobile es **local-first**: actividad, dieta, mediciones y conversaciones se mantienen localmente. Una exportación puede contener datos de salud y conversaciones; debe tratarse como información sensible. El principio que gobierna arranque y persistencia es **no reemplazar un estado que no se haya podido leer y validar**: un fallo de lectura no equivale a un almacén vacío.

## Límites de datos

| Clase | Propiedad y destino | Portabilidad y eliminación |
|---|---|---|
| Datos de producto | `LocalStore` contiene rutinas, historial, dieta, mediciones, hilos y mensajes, configuración no secreta de proveedores, recibos de tools y diario de deshacer. Se persiste como `gymnasia.mobile.local.v3`; el snapshot y la cuarentena son claves administradas separadas. | El backup lleva el agregado saneado salvo recibos y diario. El borrado de actividad lo reinicia; el total lo elimina. |
| Secretos | Las API keys no son autoridad del agregado: su serialización las elimina. La configuración de proveedores tiene su repositorio/journal; en nativo usa almacenamiento seguro y espejo sin claves, y en web `AsyncStorage`. | Nunca entran en el backup. Actividad los conserva; el borrado total elimina configuraciones y secretos inventariados. |
| Datos independientes | Preferencias, alimentos personales y memoria personal viven en particiones propias. La memoria también conserva recibos y entradas de deshacer para cambios de memoria. | Se exportan como datos de usuario normalizados. Actividad conserva preferencias y alimentos, pero limpia recibos y deshacer de memoria; el total los elimina. |
| Datos efímeros | La sesión activa, su snapshot de plantilla y su borrador son claves dependientes, no parte de una copia portable. | Recuperación y ambos borrados los descartan. Una importación cierra toda sesión activa. |
| Medios | En nativo las fotos de medición son JPEG del directorio privado `gymnasia_measurement_media_v1`, no valores de clave. | El backup puede asociarlas como assets; ambos alcances limpian el directorio propio. |
| Caché pública | Los metadatos de ejercicios y sus artefactos públicos verificados están fuera del agregado. | No se exportan. Actividad los conserva; el borrado total elimina cachés y artefactos, salvo la política firmada anti-retroceso. |

## Agregado, normalización y commit

El modelo inicial crea un hilo de Coach y valores por defecto. `createActivityResetStore()` conserva ajustes de dieta, selección y configuración de proveedores, pero vacía los datos de actividad, recibos y el diario de deshacer. Antes de escribir `LocalStore`, `serializeStoreForAsyncStorage()` quita las API keys; al hidratar, las credenciales seguras se vuelven a combinar con la configuración no secreta.

La migración completa contenedores raíz ausentes con colecciones vacías. La validación rechaza campos raíz desconocidos, tipos incompatibles, proveedores fuera de `openai`, `anthropic`, `google` y `custom_openai`, y recibos no verificables. Sus diagnósticos usan rutas generalizadas —por ejemplo, `$[unknown]`— para no exponer nombres o valores sensibles. En contraste, una entrada individual dañada del diario de deshacer se elimina al normalizar: perder la opción de deshacer es preferible a bloquear todo el agregado.

`useLocalStoreRuntime()` diferencia `update()` de `commit()`. El primero solo actualiza React; el segundo entra en una cola, persiste el siguiente valor y únicamente después lo publica. La cola también permite que una operación de borrado espere los commits previos y evita que una escritura vieja repueble datos eliminados.

### Recuperación conservadora

```mermaid
flowchart TD
  Start["Arranque"] --> Inspect["Inspeccionar primario snapshot y cuarentena"]
  Inspect -->|"vacío"| Initial["Crear estado inicial"]
  Inspect -->|"válido"| Normalize["Normalizar agregado"]
  Inspect -->|"corrupto o recuperable"| Recovery["Pantalla de recuperación"]
  Normalize -->|"falla"| Quarantine["Poner payload en cuarentena"]
  Quarantine --> Recovery
  Initial --> Providers["Hidratar proveedores"]
  Normalize --> Providers
  Providers --> Commit["Commit y snapshot"]
  Commit --> Ready["isHydrated verdadero"]
  Recovery -->|"restaurar reintentar o descartar"| Inspect
```

*El arranque no habilita el runtime persistente hasta inspeccionar, normalizar y resolver el resultado.*

`runLocalStoreHydration()` llama a `LocalStoreRecoveryRepository.inspect()` y puede usar el espejo de desarrollo como fallback. Un resultado `recoverable` o `corrupt` mantiene `isHydrated` en falso y muestra recuperación; una excepción de normalización pone en cuarentena el payload original. Solo un almacén realmente ausente permite crear el estado inicial.

El repositorio serializa inspecciones, commits y resoluciones. Un snapshot incorpora versión, fecha, payload y SHA-256, y se acepta solo si hash, JSON y forma siguen siendo válidos. La cuarentena conserva, si está disponible, el payload exacto, su hash y causas saneadas; incluso si no puede persistirse, bloquea la instancia en memoria. Una cuarentena existente sigue bloqueando un primario que parezca válido hasta que el usuario el resuelva explícitamente.

Antes de un commit normal, el repositorio relee el primario: rehúsa sobrescribir una cuarentena, un primario inválido o un primario ausente cuando hay snapshot. Tras escribir, relee y compara el texto; solo entonces actualiza el snapshot. Un resultado ambiguo se pone en cuarentena. Si falla exclusivamente la escritura del snapshot, el primario ya puede estar guardado, pero se informa que la protección no se actualizó. Una falta de capacidad como `SQLITE_FULL`, en cambio, propaga el fallo antes de verificar y deja primario y snapshot anteriores para reintentar.

Las salidas son deliberadas:

- **Restaurar** hace commit verificado del snapshot y después elimina cuarentena.
- **Reintentar** permite aceptar un primario reparado externamente y actualizar el snapshot.
- **Descartar** elimina la familia administrada y claves de sesión dependientes, crea un estado inicial con la configuración actual de proveedores y conserva las particiones independientes.
- **Guardar copia dañada** cifra el registro de cuarentena como `local-store-recovery`; no es un backup importable. Para inspeccionarlo fuera de la app, `npm run decrypt:recovery -- --input <archivo.gymnasia> --output <destino.json>` solicita la contraseña sin eco (o usa `--password-stdin` solo en automatización), rechaza sobrescribir el destino y lo crea con permisos `0600`. La herramienta admite exportaciones de recuperación de almacén local y de memoria personal, no paquetes de backup normales.

## Recibos de tools y diario de deshacer

Los recibos son una prueba acotada de que una operación identificada por SHA-256 se confirmó: se deduplican por `operationId`, vencen a los siete días y se conservan como máximo 256. La reconciliación solo declara ausente una operación preparada recientemente cuando la ventana y la capacidad del conjunto lo permiten; de otro modo queda indeterminada, para no repetir una escritura ambigua.

El diario tiene una finalidad distinta. Cada escritura local de Coach que cambia rutinas, comidas o mediciones registra, en el **mismo commit**, fotografías de los fragmentos antes y después, ligadas al hilo y vigentes siete días (máximo 100 entradas). Para deshacer el agregado, todos los fragmentos actuales deben coincidir con su foto posterior; ante un conflicto no restaura ninguno. Así una edición posterior de pantalla u otra tool no se pisa. La memoria personal mantiene un diario separado: comprueba los campos afectados frente al estado posterior y solo restaura esos campos si siguen coincidiendo.

```mermaid
flowchart TD
  Tool["Tool de escritura de Coach"] --> Commit["Commit local"]
  Commit --> Receipt["Añadir recibo de operación"]
  Commit --> Diff["Calcular fragmentos antes y después"]
  Diff --> Journal["Añadir diario ligado al hilo"]
  Journal --> Undo["Solicitar deshacer"]
  Undo --> Match{"Coincide cada después"}
  Match -->|"sí"| Restore["Restaurar todos los antes"]
  Match -->|"no"| Conflict["No modificar datos"]
```

*El recibo evita repetir una operación; el diario permite deshacerla sin sobrescribir cambios posteriores.*

Los dos mecanismos no son portables: `buildBackupData()` los omite. Durante una restauración, la aplicación conserva los **recibos locales** para que no se repita una operación ambigua anterior sobre datos restaurados, pero vacía el diario del agregado y el de memoria, porque sus estados “después” describían datos previos a la importación. El borrado de actividad también limpia ambos, tanto en el agregado como en memoria.

## Copias portables y medios

Una exportación nueva es `.gymnasia`, MIME `application/vnd.gymnasia.encrypted`: un sobre cifrado y autenticado de esquema 3 que contiene un ZIP con `manifest.json` v3 y JPEG opcionales bajo `media/`. La importación mantiene lectores explícitos para ZIP v2 y JSON v1, pero no vuelve a producir esos formatos. Seleccionar, descifrar y validar prepara `PendingBackupImport`; la escritura empieza solamente tras confirmación. Al cancelar o finalizar, se sobrescriben buffers de medios cuando es posible y se borra la copia temporal nativa.

Las `photo_uri` se sustituyen por `null` en el manifiesto. Los JPEG se deduplican por SHA-256, se enlazan a mediciones y se priorizan por fecha reciente. Los límites son 500 enlaces/assets, 5 MiB por foto, 200 MiB de medios, 8 MiB de manifiesto y 220 MiB de paquete. Al leer, se validan aplicación, versión, rutas internas, tamaños, enlaces y hashes; un asset inválido se omite con advertencia sin perder la medición numérica. En nativo las fotos comprobadas se guardan en el directorio propio; en web quedan sin URI persistente.

La aplicación valida y normaliza estrictamente el agregado importado antes de cambiar React, conserva las API keys locales y el `workspace_id` local de Anthropic, y exige un commit vigente del repositorio de proveedores antes de reemplazar el estado. Luego normaliza preferencias, reemplaza alimentos y, si la copia la incluye, memoria; invalida el runtime de memoria y termina la sesión activa. Si no se pudo leer la memoria al exportar, se omite con advertencia y la restauración conserva la memoria actual. No es una transacción entre React, almacenamiento de claves, archivos de medios y particiones independientes: un error posterior puede dejar cambios ya realizados, por lo que el flujo no promete rollback.

Las fotos seleccionadas se convierten a JPEG con calidad 0,8, borde máximo de 2048 px y sin metadatos; se rechazan si aún superan 5 MiB. En nativo se guardan con nombre SHA-256 en el directorio propio. En web la normalización conserva la URI de origen, pero no crea almacenamiento persistente propio; una foto importada devuelve URI nula. La limpieza oportunista solo elimina archivos propios sin referencias y no bloquea la app si falla.

## Caché del catálogo de ejercicios

`exerciseCatalogRuntime` mantiene los metadatos de versiones activa y anterior separados de los artefactos públicos. Al abrir, valida el manifiesto remoto y la primera página, incluidos sus hashes, antes de activar la versión; si falla la red conserva el catálogo activo y comunica la advertencia. Al arrancar puede usar la versión anterior si la activa no es válida. La primera página debe estar guardada y los metadatos releídos correctamente antes de sustituir la referencia durable: si falla la escritura, la versión descargada aún puede utilizarse durante la sesión con `cache_write_failed`. Solo tras verificar la persistencia se podan artefactos de otras versiones. La migración de artefactos antiguos verifica la copia antes de retirar el original. Véase también [Repositorios de contenido](/openwiki/content/repositories.md).

## Borrado verificable y uso de almacenamiento

- **Borrar actividad y conversaciones** reescribe el agregado y su snapshot con un reinicio de actividad, elimina cuarentena, sesiones y borradores, limpia recibos y diarios de memoria y el ledger del agente, y elimina fotos propias en nativo. Conserva preferencias, alimentos, memoria personal y cachés.
- **Borrar todos mis datos** elimina la familia administrada, configuración y secretos de proveedores, memoria, preferencias, alimentos, trazas, consentimiento, cachés y claves heredadas del namespace. También limpia el backend separado de artefactos públicos, fotos y notificaciones nativas. Conserva intencionalmente `gymnasia.mobile.signed_policy.cache.v1`, caché pública firmada de protección anti-retroceso, no dato de usuario.

```mermaid
flowchart TD
  Request["Confirmar alcance"] --> Drain["Esperar cola de persistencia"]
  Drain --> Build["Construir tareas desde manifiesto"]
  Build --> Delete["Borrar o reescribir cada destino"]
  Delete --> Verify["Verificar ausencia o valor esperado"]
  Verify -->|"correcto"| Complete["Informe complete y reinicio"]
  Verify -->|"fallo"| Incomplete["Informe incomplete y reinicio"]
```

*Un destino solo cuenta como eliminado tras su verificación; los fallidos quedan identificados para reintento.*

Cada tarea tiene fases `delete` y `verify`, timeout de cinco segundos y ejecución paralela: un fallo no cancela las demás. El informe es `complete` o `incomplete`, con destino y etapa del fallo; después se reinicia el runtime para que referencias de React no reintroduzcan datos. Ningún borrado local puede revocar archivos exportados, datos fuera del directorio propio, registros del sistema o información enviada antes a un proveedor externo.

`measureStorageUsage()` es diagnóstico parcial, no inventario de recuperación: cuenta valores conocidos, fotos, SQLite y artefactos públicos por separado, sin leer journals de proveedores, cuarentenas, almacenes heredados ni claves desconocidas. El informe expone tamaños y contadores, no valores, rutas ni errores nativos.

## Pruebas y cambios seguros

Las pruebas de recuperación cubren migración idempotente, rutas sin secretos, cuarentena byte a byte, snapshots con hash, bloqueos persistentes, commits ambiguos, restauración, descarte selectivo y `SQLITE_FULL`. `storage-recovery.e2e.mjs` verifica en web que JSON roto no se sobrescribe ni llama a proveedores, puede exportarse cifrado y permite reintentar, restaurar snapshot o descartar selectivamente. Las pruebas de modelo fijan el saneamiento de API keys y el reinicio de actividad; las de backup cubren paquetes, hashes, límites y medios.

Al añadir persistencia, decidir primero si es dato de producto, secreto, caché pública, dato efímero o copia portable. Después definir validación y migración, recuperación, ambos manifiestos de borrado, inclusión en backup y pruebas. No añadir un campo raíz de `LocalStore` sin actualizar el validador: por diseño, un campo desconocido bloquea escritura para proteger datos de una versión incompatible.
