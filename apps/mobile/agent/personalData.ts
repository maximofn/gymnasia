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

export type PersonalDataStore = {
  schemaVersion: 2;
  fields: PersonalDataField[];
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
 * Cuántos elementos se descartaron al sanear. Se usa para avisar al modelo:
 * `save_personal_data` reescribe el array entero, así que un descarte
 * silencioso le haría creer que guardó un campo que no existe.
 */
export function countDiscardedPersonalDataFields(input: unknown): number {
  const total = Array.isArray(input) ? input.length : 0;
  return total - sanitizePersonalDataFields(input).length;
}

export function parsePersonalDataStore(raw: string | null, now = Date.now()): PersonalDataStore {
  if (!raw) return { schemaVersion: 2, fields: [], toolOperationReceipts: [], toolUndoJournal: [] };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return {
        schemaVersion: 2,
        fields: sanitizePersonalDataFields(parsed),
        toolOperationReceipts: [],
        toolUndoJournal: [],
      };
    }
    if (!parsed || typeof parsed !== "object") {
      return { schemaVersion: 2, fields: [], toolOperationReceipts: [], toolUndoJournal: [] };
    }
    const candidate = parsed as Record<string, unknown>;
    if (candidate.schemaVersion !== 2) {
      return { schemaVersion: 2, fields: [], toolOperationReceipts: [], toolUndoJournal: [] };
    }
    return {
      schemaVersion: 2,
      fields: sanitizePersonalDataFields(candidate.fields),
      toolOperationReceipts: normalizeToolOperationReceipts(
        candidate.toolOperationReceipts,
      ),
      toolUndoJournal: normalizeToolUndoJournal(candidate.toolUndoJournal, now),
    };
  } catch {
    return { schemaVersion: 2, fields: [], toolOperationReceipts: [], toolUndoJournal: [] };
  }
}

export function personalDataStoreReceiptsAreValid(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) return true;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    const candidate = parsed as Record<string, unknown>;
    return candidate.schemaVersion === 2
      && Array.isArray(candidate.toolOperationReceipts)
      && candidate.toolOperationReceipts.every(isToolOperationReceipt);
  } catch {
    return false;
  }
}

export type PersonalDataUndoUpdate =
  /** Escritura de Coach: se apunta el antes y el después. */
  | { mode: "record"; id: string; toolName: string; threadId: string; committedAt: number }
  /** Borrado de toda la memoria o importación: el historial no debe sobrevivir. */
  | { mode: "clear" }
  /** Edición desde la pantalla: el historial se conserva y detectará el conflicto. */
  | { mode: "keep" };

export function buildPersonalDataStore(
  fields: unknown,
  currentReceipts: unknown,
  operationId?: string,
  journal?: { current: PersonalDataStore; update: PersonalDataUndoUpdate; now?: number },
): PersonalDataStore {
  const nextFields = sanitizePersonalDataFields(fields);
  return {
    schemaVersion: 2,
    fields: nextFields,
    toolUndoJournal: nextPersonalDataUndoJournal(nextFields, journal),
    toolOperationReceipts: operationId
      ? appendToolOperationReceipt(
          currentReceipts,
          operationId,
          "save_personal_data",
        )
      : normalizeToolOperationReceipts(currentReceipts),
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
      slices: diffPersonalData(current.fields, nextFields),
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
 * Solo la conversación que hizo el cambio puede deshacerlo.
 */
export function applyPersonalDataUndo(
  current: PersonalDataStore,
  input: { entryId: string; threadId: string; operationId?: string; now?: number },
): { store: PersonalDataStore; outcome: PersonalDataUndoOutcome } {
  const now = input.now ?? Date.now();
  if (input.operationId && hasToolOperationReceipt(current.toolOperationReceipts, input.operationId, "undo_change", now)) {
    return { store: current, outcome: { kind: "replayed" } };
  }
  const entry = normalizeToolUndoJournal(current.toolUndoJournal, now)
    .find((candidate) => candidate.id === input.entryId && candidate.threadId === input.threadId);
  if (!entry) return { store: current, outcome: { kind: "missing" } };
  const reverted = revertPersonalDataUndoEntry(current.fields, entry);
  if (!reverted.ok) return { store: current, outcome: { kind: "conflict", entry } };
  return {
    store: {
      schemaVersion: 2,
      fields: sanitizePersonalDataFields(reverted.fields),
      toolUndoJournal: removeToolUndoEntry(current.toolUndoJournal, entry.id, now),
      toolOperationReceipts: input.operationId
        ? appendToolOperationReceipt(current.toolOperationReceipts, input.operationId, "undo_change", now)
        : normalizeToolOperationReceipts(current.toolOperationReceipts, now),
    },
    outcome: { kind: "undone", entry },
  };
}
