/**
 * Frontera de forma de los datos personales locales (GYM-139, ticket para
 * impedir que la memoria persistente altere el system prompt).
 *
 * Los campos de "Memoria del coach" son datos que el agente consulta mediante
 * tools; nunca son texto que se anexe al system prompt. Esa garantía NO vive
 * aquí: la da `sendMessage` en `App.tsx`, que ya no lee este almacén al
 * construir la petición, y la prueban `personalData.contract.test.ts` (sobre el
 * fuente de `App.tsx`) y el E2E (sobre el payload real enviado al proveedor).
 *
 * Lo que aporta este módulo es higiene de forma, no seguridad: convierte un
 * valor arbitrario —JSON del almacén, argumento de tool escrito por el modelo,
 * fichero de backup ajeno— en un array bien formado. Sin esto, un
 * `[{"key": 5}]` o un `["hola"]` se persisten tal cual y acaban pintados en un
 * `TextInput` de la pestaña Memoria.
 *
 * No hay lista de claves prohibidas a propósito. Una vez eliminada la
 * concatenación, `debug` es un nombre de campo corriente y sin ningún poder;
 * bloquearlo sería arbitrario y sugeriría que el mecanismo sigue existiendo.
 */

import {
  appendToolOperationReceipt,
  hasToolOperationReceipt,
  isToolOperationReceipt,
  normalizeToolOperationReceipts,
  type ToolOperationReceipt,
} from "./toolOperationReceipts";
import {
  appendToolUndoEntry,
  diffPersonalData,
  normalizeToolUndoJournal,
  removeToolUndoEntry,
  revertPersonalDataUndoEntry,
  type ToolUndoEntry,
} from "./toolUndoJournal";

export type PersonalDataField = {
  key: string;
  description: string;
  value: string;
};

/**
 * Campo tal como vive en el almacén. El `id` no cambia al renombrar la `key`, y
 * la `revision` cambia cada vez que cambia el contenido: con ambos, la pantalla
 * sabe si el dato que está editando sigue siendo el que cargó.
 */
export type StoredPersonalDataField = PersonalDataField & {
  id: string;
  revision: number;
};

export type PersonalDataStore = {
  // `revision` y los `id` son añadidos compatibles: un lector anterior los
  // ignora y un almacén sin ellos los recibe al leerse, así que la versión del
  // esquema no cambia.
  schemaVersion: 2;
  /** Contador que solo crece; de él salen los `id` y las revisiones. */
  revision: number;
  fields: StoredPersonalDataField[];
  toolOperationReceipts: ToolOperationReceipt[];
  /**
   * Historial para deshacer los cambios que Coach hizo en la memoria. Vive aquí,
   * y no en el almacén principal, para guardarse en la misma escritura.
   */
  toolUndoJournal: ToolUndoEntry[];
};

function coerceText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return String(value);
  return null;
}

/**
 * Normaliza la FORMA de un array de campos sin reescribir su CONTENIDO.
 *
 * Descarta elementos que no son objetos y los que no tienen una `key` con algo
 * más que espacios. Coacciona números y booleanos a texto, porque el modelo
 * escribe `"value": 75` con frecuencia.
 *
 * PRESERVA la `key` literal: no la recorta ni la normaliza. Las tools de
 * lectura casan por igualdad exacta (`readFieldValue`, `readFieldDescription`),
 * así que reescribirla dejaría inaccesible la memoria real del usuario — un
 * campo `Objetivo` guardado como `objetivo` ya no se encuentra.
 *
 * Tampoco deduplica ni limita longitudes. Total (nunca lanza) e idempotente.
 */
export function sanitizePersonalDataFields(input: unknown): PersonalDataField[] {
  if (!Array.isArray(input)) return [];
  const sanitized: PersonalDataField[] = [];
  for (const entry of input) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const candidate = entry as Record<string, unknown>;
    const key = coerceText(candidate.key);
    if (key === null || key.trim().length === 0) continue;
    sanitized.push({
      key,
      description: coerceText(candidate.description) ?? "",
      value: coerceText(candidate.value) ?? "",
    });
  }
  return sanitized;
}

/**
 * Lo que Coach quiere guardar de un dato. Lo que no manda queda ausente, para
 * conservar lo que ya hubiera en vez de vaciarlo.
 */
export type PersonalDataPatch = { key: string; description?: string; value?: string };

export function sanitizePersonalDataPatches(input: unknown): PersonalDataPatch[] {
  return (Array.isArray(input) ? input : []).flatMap((entry) => (
    sanitizePersonalDataFields([entry]).map(({ key }) => {
      const candidate = entry as Record<string, unknown>;
      const description = coerceText(candidate.description);
      const value = coerceText(candidate.value);
      return {
        key,
        // Una descripción en blanco no aporta nada y dejaría el dato sin explicar.
        ...(description?.trim() ? { description } : {}),
        ...(value === null ? {} : { value }),
      };
    })
  ));
}

/**
 * Cuántos elementos se descartaron al sanear. Se usa para avisar al modelo: un
 * descarte silencioso le haría creer que guardó un campo que no existe.
 */
export function countDiscardedPersonalDataFields(input: unknown): number {
  const total = Array.isArray(input) ? input.length : 0;
  return total - sanitizePersonalDataFields(input).length;
}

/** Solo lo que ven Coach, las copias de seguridad y el historial. */
export function plainPersonalDataFields(fields: readonly PersonalDataField[]): PersonalDataField[] {
  return fields.map(({ key, description, value }) => ({ key, description, value }));
}

export function samePersonalDataField(left: PersonalDataField, right: PersonalDataField): boolean {
  return left.key === right.key && left.description === right.description && left.value === right.value;
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function fieldId(revision: number): string {
  return `field_${revision}`;
}

/**
 * Da identidad a los campos leídos. Determinista: leer dos veces el mismo
 * almacén antiguo produce los mismos `id`, aunque todavía no se haya reescrito.
 */
function identifyStoredFields(
  input: unknown,
  storedRevision: unknown,
): { fields: StoredPersonalDataField[]; revision: number } {
  const entries = (Array.isArray(input) ? input : []).flatMap((entry) => (
    sanitizePersonalDataFields([entry]).map((field) => ({
      field,
      id: (entry as Record<string, unknown>).id,
      revision: (entry as Record<string, unknown>).revision,
    }))
  ));
  let revision = isRevision(storedRevision) ? storedRevision : 0;
  for (const entry of entries) {
    if (isRevision(entry.revision)) revision = Math.max(revision, entry.revision);
    const idNumber = typeof entry.id === "string" ? Number(/^field_(\d+)$/.exec(entry.id)?.[1]) : NaN;
    if (isRevision(idNumber)) revision = Math.max(revision, idNumber);
  }
  const usedIds = new Set<string>();
  const fields = entries.map((entry) => {
    if (typeof entry.id === "string" && entry.id && !usedIds.has(entry.id) && isRevision(entry.revision)) {
      usedIds.add(entry.id);
      return { ...entry.field, id: entry.id, revision: entry.revision };
    }
    revision += 1;
    usedIds.add(fieldId(revision));
    return { ...entry.field, id: fieldId(revision), revision };
  });
  return { fields, revision };
}

function emptyPersonalDataStore(): PersonalDataStore {
  return { schemaVersion: 2, revision: 0, fields: [], toolOperationReceipts: [], toolUndoJournal: [] };
}

/** Solo dónde y qué falla: nunca el contenido, que es personal. */
export type PersonalDataIssue = {
  path: string;
  code:
    | "invalid_json"
    | "invalid_root"
    | "unknown_version"
    | "invalid_fields"
    | "invalid_field"
    | "missing_key"
    | "invalid_text"
    | "invalid_receipts";
};

export type PersonalDataInspection =
  | { status: "empty" | "ready"; store: PersonalDataStore }
  /** Se conserva intacta hasta que el usuario decida. `fields` son los datos sanos. */
  | { status: "damaged"; issues: PersonalDataIssue[]; fields: PersonalDataField[]; version: number | null }
  /** La escribió una versión posterior de la app: no está rota, pero no se entiende. */
  | { status: "future"; version: number };

/** La memoria existe, pero no se puede usar. Garantiza que no se ha escrito nada. */
export class PersonalDataUnavailableError extends Error {
  constructor() {
    super("La memoria del coach no se puede leer. No se ha cambiado nada.");
    this.name = "PersonalDataUnavailableError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Separa los datos sanos de los que no lo son. El formato antiguo (`legacy`)
 * admitía números y descripciones ausentes, que se convierten sin perder nada;
 * el actual siempre escribe los tres textos.
 */
export function inspectPersonalDataFields(
  input: unknown,
  legacy: boolean,
): { fields: PersonalDataField[]; issues: PersonalDataIssue[] } {
  if (!Array.isArray(input)) return { fields: [], issues: [{ path: "fields", code: "invalid_fields" }] };
  const fields: PersonalDataField[] = [];
  const issues: PersonalDataIssue[] = [];
  const text = (value: unknown): string | null => {
    if (!legacy) return typeof value === "string" ? value : null;
    return value === undefined || value === null ? "" : coerceText(value);
  };
  input.forEach((entry: unknown, index) => {
    const path = `fields[${index}]`;
    if (!isRecord(entry)) {
      issues.push({ path, code: "invalid_field" });
      return;
    }
    const key = text(entry.key);
    const description = text(entry.description);
    const value = text(entry.value);
    if (key === null || key.trim().length === 0) issues.push({ path: `${path}.key`, code: "missing_key" });
    else if (description === null) issues.push({ path: `${path}.description`, code: "invalid_text" });
    else if (value === null) issues.push({ path: `${path}.value`, code: "invalid_text" });
    else fields.push({ key, description, value });
  });
  return { fields, issues };
}

/**
 * Distingue una memoria vacía de una que no se puede leer. Basta un dato mal
 * formado para darla por dañada: guardar encima lo borraría sin avisar.
 */
export function inspectPersonalDataStore(raw: string | null, now = Date.now()): PersonalDataInspection {
  if (raw === null) return { status: "empty", store: emptyPersonalDataStore() };
  const damaged = (
    issues: PersonalDataIssue[], fields: PersonalDataField[] = [], version: number | null = null,
  ): PersonalDataInspection => ({ status: "damaged", issues, fields, version });
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return damaged([{ path: "$", code: "invalid_json" }]);
  }
  if (Array.isArray(parsed)) {
    const { fields, issues } = inspectPersonalDataFields(parsed, true);
    return issues.length > 0
      ? damaged(issues, fields, 1)
      : { status: "ready", store: parsePersonalDataStore(raw, now) };
  }
  if (!isRecord(parsed)) return damaged([{ path: "$", code: "invalid_root" }]);
  const version = parsed.schemaVersion;
  if (version !== 2) {
    return typeof version === "number" && version > 2
      ? { status: "future", version }
      : damaged([{ path: "schemaVersion", code: "unknown_version" }]);
  }
  const { fields, issues } = inspectPersonalDataFields(parsed.fields, false);
  const receipts = parsed.toolOperationReceipts;
  if (!Array.isArray(receipts) || !receipts.every(isToolOperationReceipt)) {
    issues.push({ path: "toolOperationReceipts", code: "invalid_receipts" });
  }
  return issues.length > 0
    ? damaged(issues, fields, 2)
    : { status: "ready", store: parsePersonalDataStore(raw, now) };
}

/**
 * Punto de partida al sustituir una memoria dañada. Conserva los recibos sanos
 * para no repetir una escritura de Coach que ya se hizo.
 */
export function personalDataStoreAfterDamage(raw: string): PersonalDataStore {
  const store = emptyPersonalDataStore();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return store;
    return { ...store, toolOperationReceipts: normalizeToolOperationReceipts(parsed.toolOperationReceipts) };
  } catch {
    return store;
  }
}

export function parsePersonalDataStore(raw: string | null, now = Date.now()): PersonalDataStore {
  if (!raw) return emptyPersonalDataStore();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return { ...emptyPersonalDataStore(), ...identifyStoredFields(parsed, 0) };
    }
    if (!parsed || typeof parsed !== "object") return emptyPersonalDataStore();
    const candidate = parsed as Record<string, unknown>;
    if (candidate.schemaVersion !== 2) return emptyPersonalDataStore();
    return {
      schemaVersion: 2,
      ...identifyStoredFields(candidate.fields, candidate.revision),
      toolOperationReceipts: normalizeToolOperationReceipts(
        candidate.toolOperationReceipts,
      ),
      toolUndoJournal: normalizeToolUndoJournal(candidate.toolUndoJournal, now),
    };
  } catch {
    return emptyPersonalDataStore();
  }
}

/**
 * Sustituye los campos conservando la identidad de los que siguen: mismo nombre,
 * mismo `id`; y misma revisión si su contenido no ha cambiado.
 */
function replaceStoredFields(
  current: Pick<PersonalDataStore, "fields" | "revision">,
  nextFields: readonly PersonalDataField[],
): { fields: StoredPersonalDataField[]; revision: number } {
  let revision = current.revision;
  const available = [...current.fields];
  const fields = nextFields.map((field) => {
    const plain = { key: field.key, description: field.description, value: field.value };
    const index = available.findIndex((candidate) => candidate.key === field.key);
    if (index === -1) {
      revision += 1;
      return { ...plain, id: fieldId(revision), revision };
    }
    const [previous] = available.splice(index, 1);
    if (samePersonalDataField(previous, plain)) return previous;
    revision += 1;
    return { ...plain, id: previous.id, revision };
  });
  return { fields, revision };
}

export type PersonalDataMutation =
  | { type: "create"; field: PersonalDataField }
  /** Solo se aplica si el campo sigue como lo vio quien lo edita. */
  | { type: "update"; id: string; expectedRevision: number; field: PersonalDataField }
  | { type: "delete"; id: string }
  | { type: "clear" };

export type PersonalDataMutationOutcome =
  /** `field` es el campo resultante; falta al borrar. */
  | { status: "applied"; field?: StoredPersonalDataField }
  /** El campo cambió (o se borró, `current: null`) desde que se cargó. */
  | { status: "conflict"; current: StoredPersonalDataField | null }
  | { status: "duplicate_key" }
  | { status: "invalid_key" };

// Solo iguala formas Unicode y espacios de los extremos: «Peso» y «peso» pueden
// ser dos recuerdos distintos y no se funden por parecido.
function comparableKey(key: string): string {
  return key.trim().normalize("NFC");
}

/**
 * Aplica una edición de la pantalla sobre el último estado guardado, tocando un
 * único campo. Si no hay nada que escribir devuelve el mismo almacén.
 */
export function applyPersonalDataMutation(
  current: PersonalDataStore,
  mutation: PersonalDataMutation,
  now = Date.now(),
): { store: PersonalDataStore; outcome: PersonalDataMutationOutcome } {
  const write = (fields: StoredPersonalDataField[], revision: number): PersonalDataStore => ({
    ...current,
    revision,
    fields,
    // Una memoria vaciada no debe sobrevivir en las copias del historial.
    toolUndoJournal: fields.length === 0 ? [] : normalizeToolUndoJournal(current.toolUndoJournal, now),
    toolOperationReceipts: normalizeToolOperationReceipts(current.toolOperationReceipts, now),
  });
  const keyTaken = (key: string, exceptId?: string): boolean => current.fields.some((field) => (
    field.id !== exceptId && comparableKey(field.key) === comparableKey(key)
  ));

  if (mutation.type === "clear") {
    return { store: write([], current.revision), outcome: { status: "applied" } };
  }
  if (mutation.type === "delete") {
    const fields = current.fields.filter((field) => field.id !== mutation.id);
    if (fields.length === current.fields.length) return { store: current, outcome: { status: "applied" } };
    return { store: write(fields, current.revision), outcome: { status: "applied" } };
  }

  const { key, description, value } = mutation.field;
  if (key.trim().length === 0) return { store: current, outcome: { status: "invalid_key" } };
  const revision = current.revision + 1;

  if (mutation.type === "create") {
    if (keyTaken(key)) return { store: current, outcome: { status: "duplicate_key" } };
    const field = { key, description, value, id: fieldId(revision), revision };
    return { store: write([...current.fields, field], revision), outcome: { status: "applied", field } };
  }

  const existing = current.fields.find((field) => field.id === mutation.id);
  if (!existing) return { store: current, outcome: { status: "conflict", current: null } };
  if (samePersonalDataField(existing, mutation.field)) {
    return { store: current, outcome: { status: "applied", field: existing } };
  }
  if (existing.revision !== mutation.expectedRevision) {
    return { store: current, outcome: { status: "conflict", current: existing } };
  }
  // Los duplicados heredados se pueden seguir editando; solo se impide crear otro.
  if (key !== existing.key && keyTaken(key, existing.id)) {
    return { store: current, outcome: { status: "duplicate_key" } };
  }
  const field = { key, description, value, id: existing.id, revision };
  return {
    store: write(current.fields.map((item) => (item.id === field.id ? field : item)), revision),
    outcome: { status: "applied", field },
  };
}

export type PersonalDataUndoUpdate =
  /** Escritura de Coach: se apunta el antes y el después. */
  | { mode: "record"; id: string; toolName: string; threadId: string; committedAt: number }
  /** Borrado de toda la memoria o importación: el historial no debe sobrevivir. */
  | { mode: "clear" }
  /** Edición desde la pantalla: el historial se conserva y detectará el conflicto. */
  | { mode: "keep" };

const SAVE_TOOL_NAME = "save_personal_data";
const DELETE_TOOL_NAME = "delete_personal_data";

/** Sustituye la memoria entera. Coach no la usa: escribe dato a dato. */
export function buildPersonalDataStore(
  fields: unknown,
  currentReceipts: unknown,
  operationId?: string,
  journal?: { current: PersonalDataStore; update: PersonalDataUndoUpdate; now?: number },
  toolName = SAVE_TOOL_NAME,
): PersonalDataStore {
  const nextFields = sanitizePersonalDataFields(fields);
  return {
    schemaVersion: 2,
    ...replaceStoredFields(journal?.current ?? { fields: [], revision: 0 }, nextFields),
    toolUndoJournal: nextPersonalDataUndoJournal(nextFields, journal),
    toolOperationReceipts: operationId
      ? appendToolOperationReceipt(
          currentReceipts,
          operationId,
          toolName,
        )
      : normalizeToolOperationReceipts(currentReceipts),
  };
}

type PersonalDataToolWrite = { operationId?: string; update: PersonalDataUndoUpdate; now?: number };

/** Nombre exacto primero; si no existe, el mismo con otra forma Unicode o espacios. */
function matchesKey(fields: readonly PersonalDataField[], key: string): (field: PersonalDataField) => boolean {
  return fields.some((field) => field.key === key)
    ? (field) => field.key === key
    : (field) => comparableKey(field.key) === comparableKey(key);
}

/**
 * Añade o actualiza los datos que manda Coach. Los que no menciona se conservan,
 * y uno ya guardado mantiene el nombre con el que se guardó.
 */
export function applyPersonalDataUpsert(
  current: PersonalDataStore,
  patches: readonly PersonalDataPatch[],
  { operationId, update, now = Date.now() }: PersonalDataToolWrite,
): PersonalDataStore {
  if (operationId && hasToolOperationReceipt(current.toolOperationReceipts, operationId, SAVE_TOOL_NAME, now)) {
    return current;
  }
  const fields = plainPersonalDataFields(current.fields);
  for (const patch of patches) {
    const index = fields.findIndex(matchesKey(fields, patch.key));
    const previous = fields[index];
    const next = {
      key: previous?.key ?? patch.key,
      description: patch.description ?? previous?.description ?? "",
      value: patch.value ?? previous?.value ?? "",
    };
    if (previous) fields[index] = next;
    else fields.push(next);
  }
  return buildPersonalDataStore(fields, current.toolOperationReceipts, operationId, { current, update, now });
}

export type PersonalDataDeletionOutcome = "deleted" | "replayed" | "missing";

/** Borra solo el dato que nombra Coach. Si no existe, devuelve el mismo almacén. */
export function applyPersonalDataDeletion(
  current: PersonalDataStore,
  key: string,
  { operationId, update, now = Date.now() }: PersonalDataToolWrite,
): { store: PersonalDataStore; outcome: PersonalDataDeletionOutcome } {
  if (operationId && hasToolOperationReceipt(current.toolOperationReceipts, operationId, DELETE_TOOL_NAME, now)) {
    return { store: current, outcome: "replayed" };
  }
  const matches = matchesKey(current.fields, key);
  const fields = current.fields.filter((field) => !matches(field));
  if (fields.length === current.fields.length) return { store: current, outcome: "missing" };
  return {
    store: buildPersonalDataStore(
      fields, current.toolOperationReceipts, operationId, { current, update, now }, DELETE_TOOL_NAME,
    ),
    outcome: "deleted",
  };
}

function nextPersonalDataUndoJournal(
  nextFields: PersonalDataField[],
  journal: { current: PersonalDataStore; update: PersonalDataUndoUpdate; now?: number } | undefined,
): ToolUndoEntry[] {
  if (!journal) return [];
  const now = journal.now ?? Date.now();
  const { current, update } = journal;
  if (update.mode === "clear") return [];
  if (update.mode === "keep") return normalizeToolUndoJournal(current.toolUndoJournal, now);
  return appendToolUndoEntry(
    current.toolUndoJournal,
    {
      id: update.id,
      toolName: update.toolName,
      threadId: update.threadId,
      committedAt: update.committedAt,
      slices: diffPersonalData(plainPersonalDataFields(current.fields), nextFields),
    },
    now,
  );
}

export type PersonalDataUndoOutcome =
  | { kind: "undone"; entry: ToolUndoEntry }
  | { kind: "replayed" }
  | { kind: "missing" }
  | { kind: "conflict"; entry: ToolUndoEntry };

/**
 * Deshace un cambio de Coach en la memoria, en una sola escritura: restaura los
 * campos, retira la entrada del historial y apunta el recibo de la operación.
 */
export function applyPersonalDataUndo(
  current: PersonalDataStore,
  input: { entryId: string; operationId?: string; now?: number },
): { store: PersonalDataStore; outcome: PersonalDataUndoOutcome } {
  const now = input.now ?? Date.now();
  if (input.operationId && hasToolOperationReceipt(current.toolOperationReceipts, input.operationId, "undo_change", now)) {
    return { store: current, outcome: { kind: "replayed" } };
  }
  const entry = normalizeToolUndoJournal(current.toolUndoJournal, now)
    .find((candidate) => candidate.id === input.entryId);
  if (!entry) return { store: current, outcome: { kind: "missing" } };
  const reverted = revertPersonalDataUndoEntry(current.fields, entry);
  if (!reverted.ok) return { store: current, outcome: { kind: "conflict", entry } };
  return {
    store: {
      schemaVersion: 2,
      ...replaceStoredFields(current, sanitizePersonalDataFields(reverted.fields)),
      toolUndoJournal: removeToolUndoEntry(current.toolUndoJournal, entry.id, now),
      toolOperationReceipts: input.operationId
        ? appendToolOperationReceipt(current.toolOperationReceipts, input.operationId, "undo_change", now)
        : normalizeToolOperationReceipts(current.toolOperationReceipts, now),
    },
    outcome: { kind: "undone", entry },
  };
}
