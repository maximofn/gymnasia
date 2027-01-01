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
import {
  isProfileDatumId,
  sanitizeConfirmedProfiles,
  sanitizeProfileResolutions,
  type ConfirmedProfiles,
  type ProfileDatumId,
  type ProfileResolution,
  type ProfileResolutions,
} from "./profileDatum";

/**
 * Tipo de un dato (GYM-269, ticket para distinguir en la memoria los hechos
 * puntuales de los rasgos estables):
 *
 * - `stable`: rasgo que dura («lesión crónica de rodilla»).
 * - `event`: hecho puntual, con la fecha en que ocurrió.
 * - `preference`: cómo prefiere el usuario que se hagan las cosas.
 * - `instruction`: una orden que dio el propio usuario.
 *
 * Un dato sin tipo es de antes de esta distinción y cuenta como `stable`, que es
 * como se ha usado siempre la memoria.
 */
export const PERSONAL_DATA_KINDS = ["stable", "event", "preference", "instruction"] as const;
export type PersonalDataKind = (typeof PERSONAL_DATA_KINDS)[number];

/** Quién escribió el valor actual. Lo pone la app, nunca el modelo. */
export const PERSONAL_DATA_ORIGINS = ["user", "coach", "consolidation"] as const;
export type PersonalDataOrigin = (typeof PERSONAL_DATA_ORIGINS)[number];

/**
 * Mensaje del que salió el valor actual. Al borrar las conversaciones se
 * conserva el dato y el enlace pasa a `deleted`.
 */
export type PersonalDataSource =
  | { status: "linked"; threadId: string; messageId: string }
  | { status: "deleted" };

/** Valor que fue cierto y otro sustituyó («antes quería perder grasa»). */
export type PersonalDataPastValue = {
  value: string;
  /** Cuándo se guardó ese valor, si se sabe. */
  recordedAt?: string;
  /** Desde cuándo ya no vale. */
  supersededAt: string;
};

/** Valores superados que se guardan por dato; se descartan los más antiguos. */
export const MAX_PERSONAL_DATA_HISTORY = 20;

/** Todo es opcional: la memoria anterior a GYM-269 no tiene nada de esto. */
export type PersonalDataMetadata = {
  /** Sin él, `stable`. */
  kind?: PersonalDataKind;
  /** Fecha civil (AAAA-MM-DD) en que ocurrió. Solo en los `event`. */
  occurredOn?: string;
  /**
   * Fecha civil desde la que un `event` ya no vale («le dolía la rodilla»).
   * Desaparece si el valor cambia: el texto nuevo vuelve a ser actual.
   */
  endedOn?: string;
  /** Instante ISO en que se guardó el valor actual. */
  recordedAt?: string;
  origin?: PersonalDataOrigin;
  source?: PersonalDataSource;
  /**
   * Pregunta del perfil que contesta este dato (GYM-377). Va en el dato y no en
   * un enlace por `id` porque las copias de seguridad no guardan los `id`.
   */
  profileDatum?: ProfileDatumId;
  /** Valores superados, del más antiguo al más reciente. */
  history?: PersonalDataPastValue[];
};

export type PersonalDataField = {
  key: string;
  description: string;
  value: string;
} & PersonalDataMetadata;

/** Lo que el usuario edita a mano en la pestaña Memoria. */
export type EditablePersonalDataProperty = "key" | "description" | "value";

/**
 * Campo tal como vive en el almacén. El `id` no cambia al renombrar la `key`, y
 * la `revision` cambia cada vez que cambia el contenido: con ambos, la pantalla
 * sabe si el dato que está editando sigue siendo el que cargó.
 */
export type StoredPersonalDataField = PersonalDataField & {
  id: string;
  revision: number;
};

export const PERSONAL_DATA_SCHEMA_VERSION = 5;

export type PersonalDataStore = {
  // `revision` y los `id` fueron añadidos compatibles dentro de la versión 2. La
  // 3 añade el tipo, las fechas, el origen y la historia de cada dato: un lector
  // de la 2 los ignoraría y los perdería al reescribir, así que la ve como
  // «futura» y no la toca. La 4 añade la fecha de fin de los hechos puntuales
  // (GYM-299) por el mismo motivo, y la 5 la pregunta del perfil que contesta cada
  // dato y lo que el usuario omitió o confirmó (GYM-377). Las memorias anteriores
  // se leen sin cambios y se escriben como 5.
  schemaVersion: typeof PERSONAL_DATA_SCHEMA_VERSION;
  /** Contador que solo crece; de él salen los `id` y las revisiones. */
  revision: number;
  fields: StoredPersonalDataField[];
  toolOperationReceipts: ToolOperationReceipt[];
  /**
   * Historial para deshacer los cambios que Coach hizo en la memoria. Vive aquí,
   * y no en el almacén principal, para guardarse en la misma escritura.
   */
  toolUndoJournal: ToolUndoEntry[];
  /** Preguntas del perfil que el usuario omitió o confirmó. */
  profileResolutions: ProfileResolutions;
  /** Lo que el usuario confirmó para cada tipo de plan (GYM-379). */
  confirmedProfiles: ConfirmedProfiles;
};

function coerceText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return String(value);
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const CIVIL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isCivilDate(value: unknown): value is string {
  const match = typeof value === "string" ? CIVIL_DATE.exec(value) : null;
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

/** Una fecha civil que no es anterior al día en que ocurrió. */
export function isValidEndDate(value: unknown, occurredOn: string | undefined): value is string {
  return isCivilDate(value) && (occurredOn === undefined || value >= occurredOn);
}

function isInstant(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function readSource(value: unknown): PersonalDataSource | null {
  if (!isRecord(value)) return null;
  if (value.status === "deleted") return { status: "deleted" };
  if (value.status === "linked" && isNonEmptyString(value.threadId) && isNonEmptyString(value.messageId)) {
    return { status: "linked", threadId: value.threadId, messageId: value.messageId };
  }
  return null;
}

function readPastValue(value: unknown): PersonalDataPastValue | null {
  if (!isRecord(value) || typeof value.value !== "string" || !isInstant(value.supersededAt)) return null;
  if (value.recordedAt !== undefined && !isInstant(value.recordedAt)) return null;
  return {
    value: value.value,
    ...(value.recordedAt !== undefined ? { recordedAt: value.recordedAt as string } : {}),
    supersededAt: value.supersededAt,
  };
}

/**
 * Lee los metadatos de un dato. `valid` es falso si alguno está pero no tiene la
 * forma esperada: la memoria guardada lo trata como daño, para no perderlo en
 * silencio al reescribir; la entrada no fiable (una copia, un argumento) solo
 * se queda con lo válido.
 */
function readPersonalDataMetadata(candidate: Record<string, unknown>): { metadata: PersonalDataMetadata; valid: boolean } {
  const metadata: PersonalDataMetadata = {};
  let valid = true;
  const kind = candidate.kind;
  if (kind !== undefined) {
    if (PERSONAL_DATA_KINDS.includes(kind as PersonalDataKind)) metadata.kind = kind as PersonalDataKind;
    else valid = false;
  }
  if (candidate.occurredOn !== undefined) {
    // Solo un hecho puntual tiene fecha propia.
    if (isCivilDate(candidate.occurredOn) && metadata.kind === "event") metadata.occurredOn = candidate.occurredOn;
    else valid = false;
  }
  if (candidate.endedOn !== undefined) {
    if (metadata.kind === "event" && isValidEndDate(candidate.endedOn, metadata.occurredOn)) {
      metadata.endedOn = candidate.endedOn;
    } else valid = false;
  }
  if (candidate.recordedAt !== undefined) {
    if (isInstant(candidate.recordedAt)) metadata.recordedAt = candidate.recordedAt;
    else valid = false;
  }
  if (candidate.origin !== undefined) {
    if (PERSONAL_DATA_ORIGINS.includes(candidate.origin as PersonalDataOrigin)) {
      metadata.origin = candidate.origin as PersonalDataOrigin;
    } else valid = false;
  }
  if (candidate.source !== undefined) {
    const source = readSource(candidate.source);
    if (source) metadata.source = source;
    else valid = false;
  }
  if (candidate.profileDatum !== undefined) {
    if (isProfileDatumId(candidate.profileDatum)) metadata.profileDatum = candidate.profileDatum;
    else valid = false;
  }
  if (candidate.history !== undefined) {
    const history = Array.isArray(candidate.history) ? candidate.history.map(readPastValue) : [null];
    const kept = history.filter((entry): entry is PersonalDataPastValue => entry !== null);
    if (kept.length !== history.length) valid = false;
    if (kept.length > 0) metadata.history = kept.slice(-MAX_PERSONAL_DATA_HISTORY);
  }
  return { metadata, valid };
}

/**
 * Copia de un dato con un orden fijo de propiedades: dos datos iguales dan el
 * mismo JSON, que es como se comparan.
 */
function canonicalField(field: PersonalDataField): PersonalDataField {
  return {
    key: field.key,
    description: field.description,
    value: field.value,
    ...(field.kind !== undefined ? { kind: field.kind } : {}),
    ...(field.occurredOn !== undefined ? { occurredOn: field.occurredOn } : {}),
    ...(field.endedOn !== undefined ? { endedOn: field.endedOn } : {}),
    ...(field.recordedAt !== undefined ? { recordedAt: field.recordedAt } : {}),
    ...(field.origin !== undefined ? { origin: field.origin } : {}),
    ...(field.source !== undefined ? { source: field.source } : {}),
    ...(field.profileDatum !== undefined ? { profileDatum: field.profileDatum } : {}),
    ...(field.history !== undefined && field.history.length > 0 ? { history: field.history } : {}),
  };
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
    sanitized.push(canonicalField({
      key,
      description: coerceText(candidate.description) ?? "",
      value: coerceText(candidate.value) ?? "",
      ...readPersonalDataMetadata(candidate).metadata,
    }));
  }
  return sanitized;
}

/**
 * Lo que Coach quiere guardar de un dato. Lo que no manda queda ausente, para
 * conservar lo que ya hubiera en vez de vaciarlo.
 *
 * `kind`, `occurredOn` y `supersede` los rellena `personalDataClassification.ts`
 * después de comprobar lo que manda el modelo.
 */
export type PersonalDataPatch = {
  key: string;
  description?: string;
  value?: string;
  kind?: PersonalDataKind;
  occurredOn?: string;
  profileDatum?: ProfileDatumId;
  /**
   * El valor nuevo sustituye a otro que fue cierto: el anterior se conserva como
   * superado. Sin él, el valor se reemplaza sin dejar historia, como al
   * corregir un error.
   */
  supersede?: boolean;
};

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

/** El dato sin su identidad local (`id`, `revision`): lo que va a Coach, a las copias y al historial. */
export function plainPersonalDataFields(fields: readonly PersonalDataField[]): PersonalDataField[] {
  return fields.map(canonicalField);
}

/** Mismo contenido, metadatos incluidos. */
export function samePersonalDataField(left: PersonalDataField, right: PersonalDataField): boolean {
  return JSON.stringify(canonicalField(left)) === JSON.stringify(canonicalField(right));
}

/** Mismo contenido de lo que el usuario edita a mano (nombre, descripción y valor). */
export function sameEditableContent(left: PersonalDataField, right: PersonalDataField): boolean {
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
  return { schemaVersion: PERSONAL_DATA_SCHEMA_VERSION, revision: 0, fields: [], toolOperationReceipts: [], toolUndoJournal: [], profileResolutions: {}, confirmedProfiles: {} };
}

/** Versiones del almacén que esta app sabe leer. */
function isKnownVersion(version: unknown): version is 2 | 3 | 4 | 5 {
  return version === 2 || version === 3 || version === 4 || version === PERSONAL_DATA_SCHEMA_VERSION;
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
    | "invalid_metadata"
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
    const { metadata, valid } = readPersonalDataMetadata(entry);
    if (key === null || key.trim().length === 0) issues.push({ path: `${path}.key`, code: "missing_key" });
    else if (description === null) issues.push({ path: `${path}.description`, code: "invalid_text" });
    else if (value === null) issues.push({ path: `${path}.value`, code: "invalid_text" });
    else if (!valid) issues.push({ path, code: "invalid_metadata" });
    else fields.push(canonicalField({ key, description, value, ...metadata }));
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
  if (!isKnownVersion(version)) {
    return typeof version === "number" && version > PERSONAL_DATA_SCHEMA_VERSION
      ? { status: "future", version }
      : damaged([{ path: "schemaVersion", code: "unknown_version" }]);
  }
  const { fields, issues } = inspectPersonalDataFields(parsed.fields, false);
  const receipts = parsed.toolOperationReceipts;
  if (!Array.isArray(receipts) || !receipts.every(isToolOperationReceipt)) {
    issues.push({ path: "toolOperationReceipts", code: "invalid_receipts" });
  }
  return issues.length > 0
    ? damaged(issues, fields, version)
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
    if (!isKnownVersion(candidate.schemaVersion)) return emptyPersonalDataStore();
    return {
      schemaVersion: PERSONAL_DATA_SCHEMA_VERSION,
      ...identifyStoredFields(candidate.fields, candidate.revision),
      toolOperationReceipts: normalizeToolOperationReceipts(
        candidate.toolOperationReceipts,
      ),
      toolUndoJournal: normalizeToolUndoJournal(candidate.toolUndoJournal, now),
      profileResolutions: sanitizeProfileResolutions(candidate.profileResolutions),
      confirmedProfiles: sanitizeConfirmedProfiles(candidate.confirmedProfiles),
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
    const plain = canonicalField(field);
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
  | { type: "clear" }
  /**
   * Cambia el tipo de un dato y, si es un hecho puntual, su fecha. No toca el
   * valor, así que no cambia quién lo escribió ni de qué mensaje salió.
   */
  | { type: "classify"; id: string; expectedRevision: number; kind: PersonalDataKind; occurredOn?: string | null }
  /** Borra uno de los valores anteriores; `index` cuenta desde el más antiguo. */
  | { type: "forget_past_value"; id: string; expectedRevision: number; index: number };

export type PersonalDataMutationOutcome =
  /** `field` es el campo resultante; falta al borrar. */
  | { status: "applied"; field?: StoredPersonalDataField }
  /** El campo cambió (o se borró, `current: null`) desde que se cargó. */
  | { status: "conflict"; current: StoredPersonalDataField | null }
  | { status: "duplicate_key" }
  | { status: "invalid_key" }
  /** La fecha no es un día del calendario (AAAA-MM-DD). */
  | { status: "invalid_date" };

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
    return { store: { ...write([], current.revision), profileResolutions: {}, confirmedProfiles: {} }, outcome: { status: "applied" } };
  }
  if (mutation.type === "delete") {
    const fields = current.fields.filter((field) => field.id !== mutation.id);
    if (fields.length === current.fields.length) return { store: current, outcome: { status: "applied" } };
    return { store: write(fields, current.revision), outcome: { status: "applied" } };
  }

  if (mutation.type === "classify" || mutation.type === "forget_past_value") {
    const existing = current.fields.find((field) => field.id === mutation.id);
    if (!existing) return { store: current, outcome: { status: "conflict", current: null } };
    if (existing.revision !== mutation.expectedRevision) {
      return { store: current, outcome: { status: "conflict", current: existing } };
    }
    const { id: _id, revision: _revision, ...previous } = existing;
    let next: PersonalDataField;
    if (mutation.type === "classify") {
      const occurredOn = mutation.kind === "event"
        ? (mutation.occurredOn === undefined ? previous.occurredOn : mutation.occurredOn ?? undefined)
        : undefined;
      if (occurredOn !== undefined && !isCivilDate(occurredOn)) {
        return { store: current, outcome: { status: "invalid_date" } };
      }
      const { occurredOn: _previousDate, endedOn, ...rest } = previous;
      next = canonicalField({
        ...rest,
        kind: mutation.kind,
        ...(occurredOn !== undefined ? { occurredOn } : {}),
        ...(mutation.kind === "event" && isValidEndDate(endedOn, occurredOn) ? { endedOn } : {}),
      });
    } else {
      const history = previous.history ?? [];
      if (!Number.isInteger(mutation.index) || mutation.index < 0 || mutation.index >= history.length) {
        return { store: current, outcome: { status: "applied", field: existing } };
      }
      next = canonicalField({ ...previous, history: history.filter((_, index) => index !== mutation.index) });
    }
    if (samePersonalDataField(canonicalField(previous), next)) {
      return { store: current, outcome: { status: "applied", field: existing } };
    }
    const revision = current.revision + 1;
    const field = { ...next, id: existing.id, revision };
    return {
      store: write(current.fields.map((item) => (item.id === field.id ? field : item)), revision),
      outcome: { status: "applied", field },
    };
  }

  const { key, description, value } = mutation.field;
  if (key.trim().length === 0) return { store: current, outcome: { status: "invalid_key" } };
  const revision = current.revision + 1;

  if (mutation.type === "create") {
    if (keyTaken(key)) return { store: current, outcome: { status: "duplicate_key" } };
    const field = {
      key, description, value, recordedAt: new Date(now).toISOString(), origin: "user" as const,
      id: fieldId(revision), revision,
    };
    return { store: write([...current.fields, field], revision), outcome: { status: "applied", field } };
  }

  const existing = current.fields.find((field) => field.id === mutation.id);
  if (!existing) return { store: current, outcome: { status: "conflict", current: null } };
  if (sameEditableContent(existing, mutation.field)) {
    return { store: current, outcome: { status: "applied", field: existing } };
  }
  if (existing.revision !== mutation.expectedRevision) {
    return { store: current, outcome: { status: "conflict", current: existing } };
  }
  // Los duplicados heredados se pueden seguir editando; solo se impide crear otro.
  if (key !== existing.key && keyTaken(key, existing.id)) {
    return { store: current, outcome: { status: "duplicate_key" } };
  }
  // Editar a mano corrige el dato: no deja historia. Si cambia el valor, ese
  // valor ya lo ha escrito el usuario y deja de venir del mensaje original.
  const { id: _id, revision: _revision, ...previous } = existing;
  const valueChanged = value !== existing.value;
  const { source: _source, endedOn: _endedOn, ...withoutSource } = previous;
  const field = {
    ...canonicalField({
      ...(valueChanged ? withoutSource : previous),
      key,
      description,
      value,
      ...(valueChanged ? { recordedAt: new Date(now).toISOString(), origin: "user" as const } : {}),
    }),
    id: existing.id,
    revision,
  };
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
    schemaVersion: PERSONAL_DATA_SCHEMA_VERSION,
    ...replaceStoredFields(journal?.current ?? { fields: [], revision: 0 }, nextFields),
    toolUndoJournal: nextPersonalDataUndoJournal(nextFields, journal),
    toolOperationReceipts: operationId
      ? appendToolOperationReceipt(
          currentReceipts,
          operationId,
          toolName,
        )
      : normalizeToolOperationReceipts(currentReceipts),
    profileResolutions: journal?.current.profileResolutions ?? {},
    confirmedProfiles: journal?.current.confirmedProfiles ?? {},
  };
}

/** Mensaje del usuario que llevó a Coach a escribir. */
export type PersonalDataProvenance = { threadId: string; messageId: string };

type PersonalDataToolWrite = {
  operationId?: string;
  update: PersonalDataUndoUpdate;
  now?: number;
  /** Quién escribe; por defecto, Coach. */
  origin?: PersonalDataOrigin;
  provenance?: PersonalDataProvenance;
};

/** Tipo efectivo: un dato sin tipo cuenta como estable. */
export function personalDataKind(field: Pick<PersonalDataField, "kind">): PersonalDataKind {
  return field.kind ?? "stable";
}

/** Solo un rasgo o una preferencia pueden quedar superados; un hecho puntual ya lleva su fecha. */
function canBeSuperseded(field: PersonalDataField): boolean {
  const kind = personalDataKind(field);
  return kind === "stable" || kind === "preference";
}

/** Aplica un cambio de Coach a un dato existente, o crea uno nuevo. */
function patchedField(
  previous: PersonalDataField | undefined,
  patch: PersonalDataPatch,
  write: { recordedAt: string; origin: PersonalDataOrigin; source?: PersonalDataSource },
): PersonalDataField {
  const kind = patch.kind ?? previous?.kind;
  const occurredOn = kind === "event" ? (patch.occurredOn ?? previous?.occurredOn) : undefined;
  const value = patch.value ?? previous?.value ?? "";
  const profileDatum = patch.profileDatum ?? previous?.profileDatum;
  const written = { recordedAt: write.recordedAt, origin: write.origin, ...(write.source ? { source: write.source } : {}) };
  if (!previous) {
    return canonicalField({
      key: patch.key,
      description: patch.description ?? "",
      value,
      ...(kind !== undefined ? { kind } : {}),
      ...(occurredOn !== undefined ? { occurredOn } : {}),
      ...(profileDatum !== undefined ? { profileDatum } : {}),
      ...written,
    });
  }
  const valueChanged = value !== previous.value;
  const { kind: _kind, occurredOn: _occurredOn, endedOn, recordedAt, origin, source, history, ...base } = previous;
  const stillEnded = !valueChanged && kind === "event" && isValidEndDate(endedOn, occurredOn);
  const pastValue: PersonalDataPastValue | null = valueChanged && patch.supersede && canBeSuperseded(previous)
    ? { value: previous.value, ...(recordedAt !== undefined ? { recordedAt } : {}), supersededAt: write.recordedAt }
    : null;
  const nextHistory = [...(history ?? []), ...(pastValue ? [pastValue] : [])].slice(-MAX_PERSONAL_DATA_HISTORY);
  return canonicalField({
    ...base,
    // Un dato ya guardado mantiene el nombre con el que se guardó.
    key: previous.key,
    description: patch.description ?? previous.description,
    value,
    ...(kind !== undefined ? { kind } : {}),
    ...(occurredOn !== undefined ? { occurredOn } : {}),
    ...(stillEnded ? { endedOn } : {}),
    ...(profileDatum !== undefined ? { profileDatum } : {}),
    // Si el valor no cambia, sigue siendo el que se escribió entonces.
    ...(valueChanged ? written : {
      ...(recordedAt !== undefined ? { recordedAt } : {}),
      ...(origin !== undefined ? { origin } : {}),
      ...(source !== undefined ? { source } : {}),
    }),
    ...(nextHistory.length > 0 ? { history: nextHistory } : {}),
  });
}

/** Nombre exacto primero; si no existe, el mismo con otra forma Unicode o espacios. */
function matchesKey(fields: readonly PersonalDataField[], key: string): (field: PersonalDataField) => boolean {
  return fields.some((field) => field.key === key)
    ? (field) => field.key === key
    : (field) => comparableKey(field.key) === comparableKey(key);
}

/** El dato que Coach nombra con esa key, con la misma tolerancia que al guardar. */
export function findPersonalDataField(
  fields: readonly PersonalDataField[],
  key: string,
): PersonalDataField | undefined {
  return fields.find(matchesKey(fields, key));
}

/**
 * Añade o actualiza los datos que manda Coach. Los que no menciona se conservan,
 * y uno ya guardado mantiene el nombre con el que se guardó.
 */
export function applyPersonalDataUpsert(
  current: PersonalDataStore,
  patches: readonly PersonalDataPatch[],
  { operationId, update, now = Date.now(), origin = "coach", provenance }: PersonalDataToolWrite,
): PersonalDataStore {
  if (operationId && hasToolOperationReceipt(current.toolOperationReceipts, operationId, SAVE_TOOL_NAME, now)) {
    return current;
  }
  const write = {
    recordedAt: new Date(now).toISOString(),
    origin,
    ...(provenance ? { source: { status: "linked" as const, ...provenance } } : {}),
  };
  const fields = plainPersonalDataFields(current.fields);
  for (const patch of patches) {
    const index = fields.findIndex(matchesKey(fields, patch.key));
    const next = patchedField(fields[index], patch, write);
    if (index !== -1) fields[index] = next;
    else fields.push(next);
  }
  const store = buildPersonalDataStore(fields, current.toolOperationReceipts, operationId, { current, update, now });
  return { ...store, profileResolutions: { ...store.profileResolutions, ...answeredByPatches(patches, write.recordedAt) } };
}

/** Un hecho más antiguo puede haber terminado: hay que preguntar si sigue. */
const CURRENT_EVENT_DAYS = 14;

/**
 * Guardar la respuesta a una pregunta del perfil también la confirma: si no, un
 * dolor que el usuario acaba de contar se le volvería a preguntar.
 */
function answeredByPatches(patches: readonly PersonalDataPatch[], at: string): ProfileResolutions {
  const oldestCurrent = new Date(Date.parse(at) - CURRENT_EVENT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const resolutions: ProfileResolutions = {};
  for (const { profileDatum, value, occurredOn } of patches) {
    if (!profileDatum || !value?.trim() || (occurredOn !== undefined && occurredOn < oldestCurrent)) continue;
    resolutions[profileDatum] = { status: "confirmed", at };
  }
  return resolutions;
}

/** Nombre de la tool con la que Coach apunta que el usuario omite o confirma un dato. */
export const PROFILE_ANSWER_TOOL_NAME = "answer_profile_question";

/** Apunta que el usuario omite o confirma datos del perfil, con su recibo. */
export function applyProfileResolutions(
  current: PersonalDataStore,
  ids: readonly ProfileDatumId[],
  status: ProfileResolution["status"],
  { operationId, now = Date.now() }: { operationId?: string; now?: number },
): PersonalDataStore {
  if (operationId && hasToolOperationReceipt(current.toolOperationReceipts, operationId, PROFILE_ANSWER_TOOL_NAME, now)) {
    return current;
  }
  const at = new Date(now).toISOString();
  return {
    ...current,
    schemaVersion: PERSONAL_DATA_SCHEMA_VERSION,
    profileResolutions: { ...current.profileResolutions, ...Object.fromEntries(ids.map((id) => [id, { status, at }])) },
    toolOperationReceipts: operationId
      ? appendToolOperationReceipt(current.toolOperationReceipts, operationId, PROFILE_ANSWER_TOOL_NAME, now)
      : normalizeToolOperationReceipts(current.toolOperationReceipts, now),
  };
}

/** Nombre con el que queda en el historial de deshacer y en el recibo. */
export const MEMORY_SUGGESTION_TOOL_NAME = "accept_suggestion";

export type AcceptedMemorySuggestion = {
  operationId: string;
  /** `mark_stable` no lo propone nadie: es el usuario diciendo «es algo crónico». */
  type: "add" | "correct" | "mark_past" | "merge" | "mark_stable";
  /** En `merge`, el primero es el que queda. */
  targetIds: readonly string[];
  change: {
    key?: string;
    description?: string;
    value?: string;
    kind?: "event" | "preference";
    occurredOn?: string;
    endedOn?: string;
  };
  source: PersonalDataProvenance;
};

/** De dónde salió un valor: viaja con el texto, no con el dato que lo guarda. */
function valueProvenance(field: PersonalDataField): Pick<PersonalDataField, "recordedAt" | "origin" | "source"> {
  return {
    ...(field.recordedAt !== undefined ? { recordedAt: field.recordedAt } : {}),
    ...(field.origin !== undefined ? { origin: field.origin } : {}),
    ...(field.source !== undefined ? { source: field.source } : {}),
  };
}

function suggestedField(
  targets: readonly PersonalDataField[],
  suggestion: AcceptedMemorySuggestion,
  now: number,
): PersonalDataField {
  const { change, source, type } = suggestion;
  const written = {
    recordedAt: new Date(now).toISOString(),
    origin: "consolidation" as const,
    source: { status: "linked" as const, ...source },
  };
  const [previous] = targets;
  // Al juntar datos, el que queda sigue contestando la pregunta que contestaba otro.
  const profileDatum = targets.find((field) => field.profileDatum !== undefined)?.profileDatum;
  if (type === "add") {
    return canonicalField({
      key: (change.key ?? "").trim(),
      description: change.description ?? "",
      value: change.value ?? "",
      kind: change.kind,
      ...(change.occurredOn !== undefined ? { occurredOn: change.occurredOn } : {}),
      ...written,
    });
  }
  if (type === "mark_stable") {
    // El texto es el mismo y conserva quién lo escribió; deja de tener fechas.
    const { occurredOn: _occurredOn, endedOn: _endedOn, ...rest } = previous;
    return canonicalField({ ...rest, kind: "stable" });
  }
  const value = change.value ?? previous.value;
  const valueChanged = value !== previous.value;
  // Si el texto ya era de otro de los datos juntados, conserva su procedencia.
  const author = targets.find((field) => field.value === value);
  const { recordedAt: _recordedAt, origin: _origin, source: _source, history, endedOn, ...base } = previous;
  const kind = change.kind ?? previous.kind;
  const occurredOn = change.occurredOn ?? previous.occurredOn;
  const ended = change.endedOn
    ?? (type === "correct" && valueChanged ? undefined : endedOn);
  const superseded: PersonalDataPastValue[] = type === "correct" && valueChanged && canBeSuperseded(previous)
    ? [{
        value: previous.value,
        ...(previous.recordedAt !== undefined ? { recordedAt: previous.recordedAt } : {}),
        supersededAt: written.recordedAt,
      }]
    : [];
  const nextHistory = [
    ...(type === "merge" ? targets.flatMap((field) => field.history ?? []) : history ?? []),
    ...superseded,
  ]
    .sort((left, right) => left.supersededAt.localeCompare(right.supersededAt))
    .slice(-MAX_PERSONAL_DATA_HISTORY);
  return canonicalField({
    ...base,
    description: change.description ?? previous.description,
    value,
    ...(kind !== undefined ? { kind } : {}),
    ...(occurredOn !== undefined ? { occurredOn } : {}),
    ...(ended !== undefined ? { endedOn: ended } : {}),
    ...(profileDatum !== undefined ? { profileDatum } : {}),
    ...(author ? valueProvenance(author) : written),
    ...(nextHistory.length > 0 ? { history: nextHistory } : {}),
  });
}

/**
 * Aplica una sugerencia que el usuario ha aceptado: el cambio, la entrada para
 * deshacerlo y el recibo van en el mismo almacén. No comprueba si la sugerencia
 * es válida; eso lo hace antes `memorySuggestionFilter.ts`.
 */
export function applyMemorySuggestion(
  current: PersonalDataStore,
  suggestion: AcceptedMemorySuggestion,
  now = Date.now(),
): PersonalDataStore {
  const targets = suggestion.targetIds.map((id) => current.fields.find((field) => field.id === id));
  if (targets.some((field) => !field)) return current;
  const found = targets as StoredPersonalDataField[];
  const next = suggestedField(found, suggestion, now);
  const [survivor, ...absorbed] = suggestion.targetIds;
  const fields: PersonalDataField[] = plainPersonalDataFields(
    current.fields
      .filter((field) => !absorbed.includes(field.id))
      .map((field) => (field.id === survivor ? { ...next, id: field.id, revision: field.revision } : field)),
  );
  if (suggestion.type === "add") fields.push(next);
  return buildPersonalDataStore(
    fields,
    current.toolOperationReceipts,
    suggestion.operationId,
    {
      current,
      update: {
        mode: "record",
        id: suggestion.operationId,
        toolName: MEMORY_SUGGESTION_TOOL_NAME,
        threadId: suggestion.source.threadId,
        committedAt: now,
      },
      now,
    },
    MEMORY_SUGGESTION_TOOL_NAME,
  );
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
  const restored = sanitizePersonalDataFields(reverted.fields);
  // Si se deshace una respuesta del perfil, tampoco queda confirmada.
  const profileResolutions = { ...current.profileResolutions };
  for (const field of current.fields) {
    if (field.profileDatum && !restored.some((other) => samePersonalDataField(other, field))) {
      delete profileResolutions[field.profileDatum];
    }
  }
  return {
    store: {
      schemaVersion: PERSONAL_DATA_SCHEMA_VERSION,
      profileResolutions,
      confirmedProfiles: current.confirmedProfiles,
      ...replaceStoredFields(current, restored),
      toolUndoJournal: removeToolUndoEntry(current.toolUndoJournal, entry.id, now),
      toolOperationReceipts: input.operationId
        ? appendToolOperationReceipt(current.toolOperationReceipts, input.operationId, "undo_change", now)
        : normalizeToolOperationReceipts(current.toolOperationReceipts, now),
    },
    outcome: { kind: "undone", entry },
  };
}

/**
 * Al borrar las conversaciones se conserva la memoria, pero sus enlaces ya no
 * llevan a ningún sitio: pasan a «origen borrado» en la misma escritura.
 * Devuelve el mismo almacén si no había ningún enlace.
 */
export function markPersonalDataSourcesDeleted(current: PersonalDataStore): PersonalDataStore {
  if (!current.fields.some((field) => field.source?.status === "linked")) return current;
  const fields = current.fields.map((field) => (
    field.source?.status === "linked"
      ? canonicalField({ ...field, source: { status: "deleted" } })
      : field
  ));
  return { ...current, schemaVersion: PERSONAL_DATA_SCHEMA_VERSION, ...replaceStoredFields(current, fields) };
}

export type PersonalDataSourceState = "none" | "linked" | "deleted" | "unavailable";

/**
 * Qué se puede decir del origen de un dato. Un enlace a un mensaje que ya no
 * existe —por ejemplo, tras recuperar una memoria dañada— es «no disponible»; el
 * dato sigue valiendo igual.
 */
export function personalDataSourceState(
  field: Pick<PersonalDataField, "source">,
  messageExists: (threadId: string, messageId: string) => boolean,
): PersonalDataSourceState {
  const source = field.source;
  if (!source) return "none";
  if (source.status === "deleted") return "deleted";
  return messageExists(source.threadId, source.messageId) ? "linked" : "unavailable";
}
