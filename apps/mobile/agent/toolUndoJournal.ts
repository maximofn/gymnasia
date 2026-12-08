import { sortDietMealsByCategory, type DietMeal } from "../diet/model";

/**
 * Historial para deshacer los cambios que Coach hace en los datos del usuario.
 *
 * En vez de programar el «contrario» de cada tool, cada escritura guarda una
 * foto del trozo de datos que tocó, tal como estaba antes y como quedó después.
 * Hay cuatro tipos de trozo: las medidas de un día, una comida de un día, una
 * rutina y la memoria personal completa.
 *
 * Deshacer siempre significa lo mismo: si cada trozo sigue igual que su foto de
 * «después», se pone la de «antes». Si alguno ha cambiado desde entonces (por la
 * pantalla o por otra tool), no se toca nada. Eso permite deshacer cualquier
 * cambio reciente, no solo el último, sin pisar nunca una corrección posterior.
 *
 * Todas las funciones son puras: no leen la hora ni el almacenamiento.
 */

export const TOOL_UNDO_TTL_MS = 7 * 24 * 60 * 60 * 1_000;
export const TOOL_UNDO_MAX_ENTRIES = 100;

type UndoMeasurement = { id: string; measured_on: string };
type UndoTemplate = { id: string };
type UndoDietDay = { day_date: string; meals: DietMeal[] };

export type UndoPersonalDataField = { key: string; description: string; value: string };

export type ToolUndoSlice =
  | {
      kind: "measurement_day";
      date: string;
      before: UndoMeasurement[];
      after: UndoMeasurement[];
    }
  | {
      kind: "diet_meal";
      date: string;
      /** Título de la comida en minúsculas, igual que la busca Coach. */
      category: string;
      dayExistedBefore: boolean;
      before: DietMeal[];
      after: DietMeal[];
    }
  | {
      kind: "routine";
      routineId: string;
      beforeIndex: number | null;
      before: UndoTemplate | null;
      after: UndoTemplate | null;
    }
  | {
      kind: "personal_data";
      before: UndoPersonalDataField[];
      after: UndoPersonalDataField[];
    };

export type ToolUndoEntry = {
  /** El operationId de la tool call cuando lo hay; si no, uno generado. */
  id: string;
  toolName: string;
  /** Conversación en la que Coach hizo el cambio: solo ella puede deshacerlo. */
  threadId: string;
  committedAt: number;
  slices: ToolUndoSlice[];
};

export type UndoableStore = {
  templates: UndoTemplate[];
  dietByDate: Record<string, UndoDietDay>;
  measurements: UndoMeasurement[];
};

// ---------------------------------------------------------------------------
// Comparación estable
// ---------------------------------------------------------------------------

/** JSON con las claves ordenadas: dos objetos iguales dan siempre el mismo texto. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

function sameValue(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

function byId<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function mealKey(meal: { title: string }): string {
  return meal.title.toLowerCase();
}

// ---------------------------------------------------------------------------
// Fotos: qué trozos cambiaron entre dos estados
// ---------------------------------------------------------------------------

function measurementsOn<T extends UndoMeasurement>(measurements: readonly T[], date: string): T[] {
  return byId(measurements.filter((measurement) => measurement.measured_on === date));
}

function diffMeasurements(previous: UndoMeasurement[], next: UndoMeasurement[]): ToolUndoSlice[] {
  if (previous === next) return [];
  const dates = new Set([...previous, ...next].map((measurement) => measurement.measured_on));
  const slices: ToolUndoSlice[] = [];
  for (const date of [...dates].sort()) {
    const before = measurementsOn(previous, date);
    const after = measurementsOn(next, date);
    if (!sameValue(before, after)) {
      slices.push({ kind: "measurement_day", date, before: clone(before), after: clone(after) });
    }
  }
  return slices;
}

function mealsIn(day: UndoDietDay | undefined, category: string): DietMeal[] {
  return byId((day?.meals ?? []).filter((meal) => mealKey(meal) === category));
}

function diffDiet(
  previous: Record<string, UndoDietDay>,
  next: Record<string, UndoDietDay>,
): ToolUndoSlice[] {
  if (previous === next) return [];
  const dates = new Set([...Object.keys(previous), ...Object.keys(next)]);
  const slices: ToolUndoSlice[] = [];
  for (const date of [...dates].sort()) {
    const beforeDay = previous[date];
    const afterDay = next[date];
    if (beforeDay === afterDay) continue;
    const categories = new Set(
      [...(beforeDay?.meals ?? []), ...(afterDay?.meals ?? [])].map(mealKey),
    );
    for (const category of [...categories].sort()) {
      const before = mealsIn(beforeDay, category);
      const after = mealsIn(afterDay, category);
      if (!sameValue(before, after)) {
        slices.push({
          kind: "diet_meal",
          date,
          category,
          dayExistedBefore: beforeDay !== undefined,
          before: clone(before),
          after: clone(after),
        });
      }
    }
  }
  return slices;
}

function diffTemplates(previous: UndoTemplate[], next: UndoTemplate[]): ToolUndoSlice[] {
  if (previous === next) return [];
  const ids = new Set([...previous, ...next].map((template) => template.id));
  const slices: ToolUndoSlice[] = [];
  for (const routineId of [...ids].sort()) {
    const beforeIndex = previous.findIndex((template) => template.id === routineId);
    const before = beforeIndex >= 0 ? previous[beforeIndex] : null;
    const after = next.find((template) => template.id === routineId) ?? null;
    if (!sameValue(before, after)) {
      slices.push({
        kind: "routine",
        routineId,
        beforeIndex: beforeIndex >= 0 ? beforeIndex : null,
        before: clone(before),
        after: clone(after),
      });
    }
  }
  return slices;
}

/** Trozos de rutinas, dieta y medidas que cambiaron entre dos estados del almacén. */
export function diffUndoableStore(previous: UndoableStore, next: UndoableStore): ToolUndoSlice[] {
  return [
    ...diffMeasurements(previous.measurements, next.measurements),
    ...diffDiet(previous.dietByDate, next.dietByDate),
    ...diffTemplates(previous.templates, next.templates),
  ];
}

/** Trozo de la memoria personal, o ninguno si no cambió. */
export function diffPersonalData(
  before: readonly UndoPersonalDataField[],
  after: readonly UndoPersonalDataField[],
): ToolUndoSlice[] {
  if (sameValue(before, after)) return [];
  return [{ kind: "personal_data", before: clone([...before]), after: clone([...after]) }];
}

// ---------------------------------------------------------------------------
// Historial: añadir, normalizar y listar
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every(isRecord);
}

function isRecordOrNull(value: unknown): boolean {
  return value === null || isRecord(value);
}

function isPersonalDataFieldArray(value: unknown): value is UndoPersonalDataField[] {
  return Array.isArray(value) && value.every((field) => (
    isRecord(field)
    && typeof field.key === "string"
    && typeof field.description === "string"
    && typeof field.value === "string"
  ));
}

function isMeasurementArray(value: unknown): value is UndoMeasurement[] {
  return isRecordArray(value) && value.every((item) => (
    typeof item.id === "string" && typeof item.measured_on === "string"
  ));
}

function isMealArray(value: unknown): value is DietMeal[] {
  return isRecordArray(value) && value.every((meal) => (
    typeof meal.id === "string" && typeof meal.title === "string" && Array.isArray(meal.items)
  ));
}

export function isToolUndoSlice(value: unknown): value is ToolUndoSlice {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case "measurement_day":
      return typeof value.date === "string"
        && isMeasurementArray(value.before)
        && isMeasurementArray(value.after);
    case "diet_meal":
      return typeof value.date === "string"
        && typeof value.category === "string"
        && typeof value.dayExistedBefore === "boolean"
        && isMealArray(value.before)
        && isMealArray(value.after);
    case "routine":
      return typeof value.routineId === "string"
        && (value.beforeIndex === null
          || (Number.isInteger(value.beforeIndex) && (value.beforeIndex as number) >= 0))
        && isRecordOrNull(value.before)
        && isRecordOrNull(value.after)
        && (value.before === null || (value.before as UndoTemplate).id === value.routineId)
        && (value.after === null || (value.after as UndoTemplate).id === value.routineId);
    case "personal_data":
      return isPersonalDataFieldArray(value.before) && isPersonalDataFieldArray(value.after);
    default:
      return false;
  }
}

export function isToolUndoEntry(value: unknown): value is ToolUndoEntry {
  return isRecord(value)
    && typeof value.id === "string"
    && value.id.length > 0
    && typeof value.toolName === "string"
    && value.toolName.length > 0
    && typeof value.threadId === "string"
    && value.threadId.length > 0
    && typeof value.committedAt === "number"
    && Number.isFinite(value.committedAt)
    && Array.isArray(value.slices)
    && value.slices.length > 0
    && value.slices.every(isToolUndoSlice);
}

/**
 * Deja solo entradas válidas y vigentes, sin repetidos, de la más antigua a la
 * más reciente y como mucho `TOOL_UNDO_MAX_ENTRIES`. Una entrada dañada se
 * descarta sin más: perder la posibilidad de deshacer es preferible a tratar
 * todo el almacén como corrupto.
 */
export function normalizeToolUndoJournal(value: unknown, now: number): ToolUndoEntry[] {
  if (!Array.isArray(value)) return [];
  const byEntry = new Map<string, ToolUndoEntry>();
  for (const candidate of value) {
    if (!isToolUndoEntry(candidate)) continue;
    if (candidate.committedAt + TOOL_UNDO_TTL_MS <= now) continue;
    const current = byEntry.get(candidate.id);
    if (!current || candidate.committedAt >= current.committedAt) byEntry.set(candidate.id, candidate);
  }
  return [...byEntry.values()]
    .sort((left, right) => left.committedAt - right.committedAt)
    .slice(-TOOL_UNDO_MAX_ENTRIES);
}

/** Añade una entrada; si no cambió nada, el historial queda igual. */
export function appendToolUndoEntry(
  journal: unknown,
  entry: ToolUndoEntry,
  now: number,
): ToolUndoEntry[] {
  const current = normalizeToolUndoJournal(journal, now);
  if (entry.slices.length === 0) return current;
  return normalizeToolUndoJournal(
    [...current.filter((existing) => existing.id !== entry.id), entry],
    now,
  );
}

/** Cambios de una conversación que aún se pueden deshacer, del más reciente al más antiguo. */
export function listThreadUndoEntries(
  journal: unknown,
  threadId: string,
  now: number,
): ToolUndoEntry[] {
  return normalizeToolUndoJournal(journal, now)
    .filter((entry) => entry.threadId === threadId)
    .reverse();
}

export function removeToolUndoEntry(journal: unknown, entryId: string, now: number): ToolUndoEntry[] {
  return normalizeToolUndoJournal(journal, now).filter((entry) => entry.id !== entryId);
}

// ---------------------------------------------------------------------------
// Deshacer
// ---------------------------------------------------------------------------

export type ToolUndoConflict = { slice: ToolUndoSlice };

export type ToolUndoResult<S> =
  | { ok: true; store: S }
  | { ok: false; conflicts: ToolUndoConflict[] };

function currentSliceMatchesAfter(store: UndoableStore, slice: ToolUndoSlice): boolean {
  switch (slice.kind) {
    case "measurement_day":
      return sameValue(measurementsOn(store.measurements, slice.date), byId(slice.after));
    case "diet_meal":
      return sameValue(mealsIn(store.dietByDate[slice.date], slice.category), byId(slice.after));
    case "routine":
      return sameValue(
        store.templates.find((template) => template.id === slice.routineId) ?? null,
        slice.after,
      );
    case "personal_data":
      return true;
  }
}

function restoreSlice<S extends UndoableStore>(store: S, slice: ToolUndoSlice): S {
  switch (slice.kind) {
    case "measurement_day": {
      const others = store.measurements.filter((measurement) => measurement.measured_on !== slice.date);
      return { ...store, measurements: [...clone(slice.before), ...others] };
    }
    case "diet_meal": {
      const day = store.dietByDate[slice.date];
      const others = (day?.meals ?? []).filter((meal) => mealKey(meal) !== slice.category);
      const meals = sortDietMealsByCategory([...others, ...clone(slice.before)]);
      const dietByDate = { ...store.dietByDate };
      if (meals.length === 0 && !slice.dayExistedBefore) {
        delete dietByDate[slice.date];
      } else {
        dietByDate[slice.date] = { ...(day ?? { day_date: slice.date }), meals };
      }
      return { ...store, dietByDate };
    }
    case "routine": {
      const templates = store.templates.filter((template) => template.id !== slice.routineId);
      if (slice.before) {
        const index = Math.min(slice.beforeIndex ?? templates.length, templates.length);
        templates.splice(index, 0, clone(slice.before));
      }
      return { ...store, templates };
    }
    case "personal_data":
      return store;
  }
}

/**
 * Devuelve el almacén con el cambio deshecho, o los trozos en conflicto si
 * alguno ya no está como lo dejó Coach. Todo o nada: con un solo conflicto no
 * se restaura ningún trozo.
 */
export function revertToolUndoEntry<S extends UndoableStore>(
  store: S,
  entry: ToolUndoEntry,
): ToolUndoResult<S> {
  const conflicts = entry.slices
    .filter((slice) => !currentSliceMatchesAfter(store, slice))
    .map((slice) => ({ slice }));
  if (conflicts.length > 0) return { ok: false, conflicts };
  // Al revés que se aplicaron, por si una entrada tocara dos veces lo mismo.
  const restored = [...entry.slices].reverse().reduce(restoreSlice, store);
  return { ok: true, store: restored };
}

/** Lo mismo para la memoria personal, que vive en su propio almacén. */
export function revertPersonalDataUndoEntry(
  current: readonly UndoPersonalDataField[],
  entry: ToolUndoEntry,
): { ok: true; fields: UndoPersonalDataField[] } | { ok: false; conflicts: ToolUndoConflict[] } {
  const slices = entry.slices.filter(
    (slice): slice is Extract<ToolUndoSlice, { kind: "personal_data" }> => slice.kind === "personal_data",
  );
  if (slices.length === 0) return { ok: true, fields: clone([...current]) };
  const conflicts = slices
    .filter((slice) => !sameValue(current, slice.after))
    .map((slice) => ({ slice }));
  if (conflicts.length > 0) return { ok: false, conflicts };
  return { ok: true, fields: clone(slices[0].before) };
}
