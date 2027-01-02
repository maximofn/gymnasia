# Plan: sugerencias de memoria de Coach y fecha de fin de los hechos puntuales

Plan de implementación de GYM-299 (ticket para guardar las sugerencias de memoria
de Coach y la fecha de fin de los hechos puntuales), primer paso de GYM-289
(ticket para consolidar la memoria proponiendo cambios que aprueba el usuario).

Sin llamadas al proveedor y sin interfaz. No toca `prompts/` ni
`policy/health-safety/`. Las rutas son relativas a `apps/mobile/` salvo indicación.

## Decisiones aprobadas por el mantenedor (27 de diciembre de 2026)

1. **Qué puede tocar una sugerencia**
   - Hecho puntual (`event`): añadir, corregir, juntar y marcar como pasado.
   - Preferencia: añadir, corregir y juntar.
   - Rasgo permanente (`stable`, incluidos los datos antiguos sin tipo): juntar
     duplicados conservando uno de los textos tal cual, o rebajarlo a hecho
     puntual con su fecha. Nunca crear ni reescribir uno.
   - Instrucción del usuario: nada.
2. **Copias y borrado.** Las sugerencias no se exportan. «Borrar actividad» y el
   borrado total las eliminan. Al importar una copia, la bandeja queda vacía y sus
   conversaciones se dan por revisadas. Al borrar toda la memoria, las pendientes
   caducan.
3. **Cierre a medias.** La memoria guarda, en la misma escritura que el cambio, un
   resguardo de que la sugerencia ya se aplicó.
4. **Deshacer «idéntico».** Mismo contenido (texto, tipo, fechas, origen, historial)
   y orden. Los `id` y revisiones internos pueden cambiar. La sugerencia sigue como
   aceptada.
5. **No insistir.** No se repite una sugerencia igual, ni otra del mismo tipo,
   sobre los mismos datos y del mismo mensaje. De las resueltas solo queda la huella.

## 1. Memoria, versión 4

`agent/personalData.ts`

- `PersonalDataMetadata.endedOn?: string`: fecha civil, solo en `event`, nunca
  anterior a `occurredOn`. Validarlo en `readPersonalDataMetadata` y añadirlo a
  `canonicalField`.
- Sustituir los `schemaVersion: 3` escritos a mano por una constante. `isKnownVersion`
  admite 2, 3 y 4; «futura» pasa a ser mayor que 4.
- `endedOn` se quita cuando cambia el valor (Coach o edición a mano) y cuando el
  dato deja de ser `event` (`patchedField`, `applyPersonalDataMutation`).

`agent/personalDataClassification.ts`: `personalDataForCoach` y
`personalDataListEntry` devuelven `ended_on`.

Pruebas: una memoria de la 3 se lee igual y se escribe como 4; la 5 es «futura».
La prueba de `personalDataRepository.test.ts` que usa la 4 como futura pasa a la 5.

## 2. Bandeja de sugerencias

Ficheros nuevos `agent/memorySuggestions.ts` (tipos y lectura) y
`agent/memorySuggestionRepository.ts` (escrituras en cola y verificadas, como
`personalDataRepository.ts`). Clave `gymnasia.mobile.memory_suggestions.v1`.

```
{ schemaVersion: 1,
  cursors: { <threadId>: <último messageId revisado> },
  suggestions: [ pendiente | resuelta ] }

pendiente: { id, type: add|correct|mark_past|merge, targets: [{id, revision}],
             change, origin: {threadId, messageId, date, quote},
             status: pending, acceptingIn?, fingerprints, createdAt }
resuelta:  { id, status: accepted|rejected|expired, resolvedAt, resolvedIn?, fingerprints }
```

- `id` aleatorio, nunca un contador: el resguardo de la memoria sobrevive a una
  importación y un contador reiniciado lo reutilizaría.
- Sugerencias nuevas y cursores se guardan **en la misma escritura**.
- Si el almacén está dañado o es de una versión futura, no se sobrescribe: las
  sugerencias quedan desactivadas y la memoria sigue funcionando.
- Huellas (SHA-256): **contenido** (tipo, nombres de los datos, cambio
  normalizado) y **origen** (tipo, nombres de los datos, mensaje). En `add`, la de
  origen usa la cita normalizada en lugar del nombre, que el modelo puede variar.

## 3. Filtro

`agent/memorySuggestionFilter.ts`, función pura: recibe sugerencia, memoria,
conversaciones y bandeja; devuelve aceptada o el motivo del rechazo.

- Conversación y mensaje existen, el mensaje es del usuario y es recuperable.
  Exportar `recoverableMessages` de `agent/conversationSearch.ts` para excluir lo
  que detuvo el filtro sanitario.
- La cita pasa `isUserQuote`.
- La tabla de la decisión 1, sobre el tipo de cada dato afectado **y** el
  resultante. Los datos afectados conservan la revisión vista.
- `add`: el nombre no existe. `correct`: no cambia el nombre.
- `mark_past`: solo `event` sin `endedOn`; fecha no anterior a `occurredOn` ni futura.
- `merge`: mismo tipo; los `event`, además, mismas fechas. En `stable`, el valor
  resultante es literalmente uno de los existentes.
- Ninguna huella coincide con una pendiente o resuelta.

## 4. Aceptar, rechazar y deshacer

`applyMemorySuggestion` en `agent/personalData.ts`: un solo almacén de entrada y
salida, con historial de deshacer y recibo en la misma escritura. Las mutaciones
actuales no sirven: al crear fijan `origin: "user"` y sin enlace.

| Tipo | Efecto |
|---|---|
| `add` | Dato nuevo, `origin: consolidation`, enlazado al mensaje. |
| `correct` | Valor y fechas nuevos; en preferencias el valor anterior va al historial. Rebajar `stable` a `event` sin cambiar el valor conserva su origen. |
| `mark_past` | Pone `endedOn`. |
| `merge` | Queda un dato, con los historiales unidos (máximo 20); se quitan los demás. |

El origen y el mensaje solo se reescriben **cuando cambia el valor**, porque
describen quién escribió ese valor. `mark_past` y un `merge` sin texto nuevo los
conservan.

Orden al aceptar:

1. Volver a pasar el filtro; si no pasa, `expired`.
2. Apuntar `acceptingIn` en la bandeja.
3. Escribir la memoria: cambio, entrada de deshacer (`toolName: accept_suggestion`,
   `threadId` del origen) y recibo con el `id` de la sugerencia.
4. Marcar `accepted`.

Al cargar: una pendiente con `acceptingIn` y recibo pasa a `accepted`; sin recibo
sigue pendiente. El recibo dura siete días; después la paran la revisión cambiada
o el nombre ya usado.

Rechazar solo escribe en la bandeja. Deshacer usa `applyPersonalDataUndo` sin
cambios. Comprobar que `list_recent_changes` y `undo_change` de Coach admiten
estas entradas.

## 5. Borrado, importación y privacidad

- `storage/localDataDeletion.ts`: la clave nueva, `activity: "delete"`,
  `full: "delete"`.
- `App.tsx`: tarea de borrado y verificación en «Borrar actividad»; etiqueta en la
  lista de datos; instancia del repositorio.
- `storage/storageUsage.ts`: contarla como memoria.
- Importar una copia: vaciar la bandeja y poner cada cursor en el último mensaje.
- «Borrar toda la memoria»: las pendientes caducan (un `add` no tiene revisión que
  lo pare).
- La copia `.gymnasia` no cambia de contenido salvo `endedOn` dentro de la memoria.
- `scripts/data-inventory/inventory.json`: clave nueva y descripción de la memoria
  (`endedOn`, deshacer de sugerencias aceptadas).
- Recorrer `docs/legal/privacy-change-checklist.md`. No se prevé cambiar la
  política: no sale nada nuevo del dispositivo salvo `ended_on` junto al resto de
  fechas de la memoria.

## Orden de trabajo

Una PR, un commit por bloque (1 a 5), cada uno con sus pruebas.

## Pruebas

- **Unitarias:** cada regla del filtro; las dos huellas; los cuatro tipos al
  aceptar; rechazar; deshacer; corte entre cada par de pasos al aceptar; cursores;
  almacén dañado o futuro; borrado e importación.
- **Contrato:** formato de la bandeja; migración 3 → 4; inventario de datos.
- **Regresión:** «esta semana he comido poco» propuesta como rasgo permanente se
  rechaza.
- **Propiedades (fast-check):** la memoria no cambia sin aceptar; aceptar y
  deshacer devuelve el mismo contenido; repasar dos veces no añade nada.
- **E2E y proveedor falso:** no aplican en este paso. Sí se ejecuta
  `npm run test:memory-recovery:e2e` porque cambia la versión de la memoria.

```bash
npm test
npm --workspace apps/mobile exec tsc --noEmit
npm run check:data-inventory && npm run test:data-inventory
npm run check:legal
npm run test:memory-recovery:e2e
```

QA en web: cargar una memoria existente, comprobar que se conserva tras recargar y
que exportar e importar una copia funciona.

## Riesgos y publicación

- Una versión anterior de la app verá la memoria 4 como «futura» y no la tocará.
  Al importar una copia nueva en una versión antigua se pierden las fechas de fin.
- Fusionar la PR de código lanza la compilación de Android y publica en Google
  Play: hay que subir la versión en `app.json` y pedir confirmación antes.
