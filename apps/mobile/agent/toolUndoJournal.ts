import {
  DIET_GOAL_LABELS,
  normalizeDietSettings,
  sortDietMealsByCategory,
  type DietGoal,
  type DietMeal,
} from "../diet/model";

/**
 * Historial para deshacer los cambios que Coach hace en los datos del usuario.
 *
 * En vez de programar el «contrario» de cada tool, cada escritura guarda una
 * foto del trozo de datos que tocó, tal como estaba antes y como quedó después.
 * Hay cinco tipos de trozo: las medidas de un día, una comida de un día, una
 * rutina, el objetivo de dieta y la memoria personal completa.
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

/**
 * Dato de la memoria tal como se guarda en el historial: con sus metadatos (tipo,
 * fechas, origen, historia), para que deshacer los restaure. Este módulo no los
 * interpreta; los valida `personalData` al volver a guardar.
 */
export type UndoPersonalDataField = { key: string; description: string; value: string; [metadata: string]: unknown };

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
  | { kind: "diet_goal"; before: DietGoal; after: DietGoal }
  | {
      kind: "personal_data";
      before: UndoPersonalDataField[];
      after: UndoPersonalDataField[];
    };

export type ToolUndoEntry = {
  /** El operationId de la tool call cuando lo hay; si no, uno generado. */
  id: string;
  toolName: string;
  /** Conversación en la que Coach hizo el cambio. */
  threadId: string;
  committedAt: number;
  slices: ToolUndoSlice[];
};

export type UndoableStore = {
  templates: UndoTemplate[];
  dietByDate: Record<string, UndoDietDay>;
  measurements: UndoMeasurement[];
  dietSettings?: unknown;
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

function dietGoalOf(store: UndoableStore): DietGoal {
  return normalizeDietSettings(store.dietSettings).goal;
}

function diffDietGoal(previous: UndoableStore, next: UndoableStore): ToolUndoSlice[] {
  if (previous.dietSettings === next.dietSettings) return [];
  const before = dietGoalOf(previous);
  const after = dietGoalOf(next);
  return before === after ? [] : [{ kind: "diet_goal", before, after }];
}

/** Trozos de rutinas, dieta y medidas que cambiaron entre dos estados del almacén. */
export function diffUndoableStore(previous: UndoableStore, next: UndoableStore): ToolUndoSlice[] {
  return [
    ...diffMeasurements(previous.measurements, next.measurements),
    ...diffDiet(previous.dietByDate, next.dietByDate),
    ...diffTemplates(previous.templates, next.templates),
    ...diffDietGoal(previous, next),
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

function isDietGoal(value: unknown): value is DietGoal {
  return value === "cut" || value === "maintain" || value === "bulk";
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
    case "diet_goal":
      return isDietGoal(value.before) && isDietGoal(value.after);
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

/**
 * Cambios que aún se pueden deshacer, de cualquier conversación y del más reciente
 * al más antiguo. No se filtra por conversación porque la app suele abrir una nueva
 * en cada arranque: filtrando, cerrar la app impediría deshacer nada de lo anterior.
 */
export function listUndoEntries(journal: unknown, now: number): ToolUndoEntry[] {
  return normalizeToolUndoJournal(journal, now).reverse();
}

export function removeToolUndoEntry(journal: unknown, entryId: string, now: number): ToolUndoEntry[] {
  return normalizeToolUndoJournal(journal, now).filter((entry) => entry.id !== entryId);
}

// ---------------------------------------------------------------------------
// Deshacer
// ---------------------------------------------------------------------------

export type ToolUndoConflict = { slice: ToolUndoSlice };

export type ToolUndoResult<S> =
  /** `lostPhotos`: medidas recuperadas sin su foto, porque al borrarlas se borró el fichero. */
  | { ok: true; store: S; lostPhotos: number }
  | { ok: false; reason: "conflict"; conflicts: ToolUndoConflict[] }
  /** Medidas que solo tenían foto: sin ella quedarían vacías y no se pueden recuperar. */
  | { ok: false; reason: "photo_only"; dates: string[] };

const MEASUREMENT_META_KEYS = new Set(["id", "measured_on", "measured_at", "photo_uri"]);

function hasMeasurementValues(measurement: Record<string, unknown>): boolean {
  return Object.entries(measurement).some(([key, value]) => (
    !MEASUREMENT_META_KEYS.has(key) && value !== null && value !== undefined
  ));
}

/**
 * Medidas que el cambio borró y tenían foto. Al borrar una medida, la app borra
 * también su fichero de foto, así que al deshacer vuelven sin ella.
 */
function deletedMeasurementsWithPhoto(slice: Extract<ToolUndoSlice, { kind: "measurement_day" }>): UndoMeasurement[] {
  const remaining = new Set(slice.after.map((measurement) => measurement.id));
  return slice.before.filter((measurement) => (
    !remaining.has(measurement.id)
    && typeof (measurement as { photo_uri?: unknown }).photo_uri === "string"
  ));
}

function withoutLostPhotos(slice: ToolUndoSlice): ToolUndoSlice {
  if (slice.kind !== "measurement_day") return slice;
  const lost = new Set(deletedMeasurementsWithPhoto(slice).map((measurement) => measurement.id));
  if (lost.size === 0) return slice;
  return {
    ...slice,
    before: slice.before.map((measurement) => (
      lost.has(measurement.id) ? { ...measurement, photo_uri: null } : measurement
    )),
  };
}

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
    case "diet_goal":
      return dietGoalOf(store) === slice.after;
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
    case "diet_goal":
      return { ...store, dietSettings: { ...normalizeDietSettings(store.dietSettings), goal: slice.before } };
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
  if (conflicts.length > 0) return { ok: false, reason: "conflict", conflicts };
  const measurementSlices = entry.slices.filter(
    (slice): slice is Extract<ToolUndoSlice, { kind: "measurement_day" }> => slice.kind === "measurement_day",
  );
  const photoOnly = measurementSlices.filter((slice) => deletedMeasurementsWithPhoto(slice)
    .some((measurement) => !hasMeasurementValues(measurement as unknown as Record<string, unknown>)));
  if (photoOnly.length > 0) return { ok: false, reason: "photo_only", dates: photoOnly.map((slice) => slice.date) };
  const lostPhotos = measurementSlices
    .reduce((total, slice) => total + deletedMeasurementsWithPhoto(slice).length, 0);
  // Al revés que se aplicaron, por si una entrada tocara dos veces lo mismo.
  const restored = [...entry.slices].reverse().map(withoutLostPhotos).reduce(restoreSlice, store);
  return { ok: true, store: restored, lostPhotos };
}

/** Lo mismo para la memoria personal, que vive en su propio almacén. */
function plainFields(fields: readonly UndoPersonalDataField[]): UndoPersonalDataField[] {
  // Sin la identidad local, que el historial no guarda.
  return fields.map(({ id: _id, revision: _revision, ...field }) => clone(field) as UndoPersonalDataField);
}

function fieldsByKey(fields: readonly UndoPersonalDataField[]): Map<string, UndoPersonalDataField> | null {
  const map = new Map(fields.map((field) => [field.key, field]));
  // Con nombres repetidos no se sabe qué campo es cuál.
  return map.size === fields.length ? map : null;
}

/** Deshace solo los campos que tocó el cambio; `null` si alguno ya es distinto. */
function revertPersonalDataSlice(
  current: UndoPersonalDataField[],
  slice: Extract<ToolUndoSlice, { kind: "personal_data" }>,
): UndoPersonalDataField[] | null {
  if (sameValue(current, slice.after)) return clone(slice.before);
  const before = fieldsByKey(slice.before);
  const after = fieldsByKey(slice.after);
  const now = fieldsByKey(current);
  if (!before || !after || !now) return null;
  const touched = [...new Set([...before.keys(), ...after.keys()])]
    .filter((key) => !sameValue(before.get(key) ?? null, after.get(key) ?? null));
  if (touched.length === 0) return null;
  if (touched.some((key) => !sameValue(now.get(key) ?? null, after.get(key) ?? null))) return null;
  const touchedKeys = new Set(touched);
  const fields = current.flatMap((field) => {
    if (!touchedKeys.has(field.key)) return [field];
    const previous = before.get(field.key);
    return previous ? [previous] : [];
  });
  // Lo que el cambio había quitado vuelve a su posición original.
  slice.before.forEach((field, index) => {
    if (touchedKeys.has(field.key) && !now.has(field.key)) fields.splice(index, 0, field);
  });
  return clone(fields);
}

export function revertPersonalDataUndoEntry(
  current: readonly UndoPersonalDataField[],
  entry: ToolUndoEntry,
): { ok: true; fields: UndoPersonalDataField[] } | { ok: false; conflicts: ToolUndoConflict[] } {
  let fields = plainFields(current);
  for (const slice of entry.slices) {
    if (slice.kind !== "personal_data") continue;
    const reverted = revertPersonalDataSlice(fields, slice);
    if (!reverted) return { ok: false, conflicts: [{ slice }] };
    fields = reverted;
  }
  return { ok: true, fields };
}

// ---------------------------------------------------------------------------
// Descripción legible, para que Coach identifique el cambio que pide el usuario
// ---------------------------------------------------------------------------

type DescribedItem = { id: string; title?: string; grams?: number };
type DescribedRoutine = { name?: string; exercises?: Array<{ id: string; name?: string | null }> };

function gramsText(item: DescribedItem): string {
  return typeof item.grams === "number" ? ` (${item.grams} g)` : "";
}

function itemName(item: DescribedItem): string {
  return item.title?.trim() || "alimento sin nombre";
}

function describeMeasurementSlice(slice: Extract<ToolUndoSlice, { kind: "measurement_day" }>): string {
  if (slice.before.length === 0) return `Registró medidas el ${slice.date}.`;
  if (slice.after.length === 0) return `Borró las medidas del ${slice.date}.`;
  return `Cambió las medidas del ${slice.date}.`;
}

function describeMealSlice(slice: Extract<ToolUndoSlice, { kind: "diet_meal" }>): string {
  const before = slice.before.flatMap((meal) => meal.items as DescribedItem[]);
  const after = slice.after.flatMap((meal) => meal.items as DescribedItem[]);
  const beforeIds = new Map(before.map((item) => [item.id, item]));
  const afterIds = new Map(after.map((item) => [item.id, item]));
  const parts: string[] = [];
  const added = after.filter((item) => !beforeIds.has(item.id));
  const removed = before.filter((item) => !afterIds.has(item.id));
  const changed = after.filter((item) => {
    const previous = beforeIds.get(item.id);
    return previous && previous.grams !== item.grams;
  });
  if (added.length > 0) parts.push(`añadió ${added.map((item) => `${itemName(item)}${gramsText(item)}`).join(", ")}`);
  if (removed.length > 0) parts.push(`quitó ${removed.map((item) => `${itemName(item)}${gramsText(item)}`).join(", ")}`);
  if (changed.length > 0) {
    parts.push(`cambió ${changed.map((item) => `${itemName(item)} de ${beforeIds.get(item.id)!.grams} a ${item.grams} g`).join(", ")}`);
  }
  const meal = slice.after[0]?.title ?? slice.before[0]?.title ?? slice.category;
  return `${meal} del ${slice.date}: ${parts.join("; ") || "cambió la comida"}.`;
}

function describeRoutineSlice(slice: Extract<ToolUndoSlice, { kind: "routine" }>): string {
  const before = slice.before as DescribedRoutine | null;
  const after = slice.after as DescribedRoutine | null;
  if (!before) return `Creó la rutina «${after?.name ?? "sin nombre"}».`;
  if (!after) return `Borró la rutina «${before.name ?? "sin nombre"}».`;
  const beforeNames = new Map((before.exercises ?? []).map((exercise) => [exercise.id, exercise.name ?? "sin nombre"]));
  const afterNames = new Map((after.exercises ?? []).map((exercise) => [exercise.id, exercise.name ?? "sin nombre"]));
  const added = [...afterNames].filter(([id]) => !beforeNames.has(id)).map(([, name]) => name);
  const removed = [...beforeNames].filter(([id]) => !afterNames.has(id)).map(([, name]) => name);
  const parts: string[] = [];
  if (before.name !== after.name) parts.push(`la renombró de «${before.name}» a «${after.name}»`);
  if (added.length > 0) parts.push(`añadió ${added.join(", ")}`);
  if (removed.length > 0) parts.push(`quitó ${removed.join(", ")}`);
  if (parts.length === 0) parts.push("cambió ejercicios o series");
  return `Rutina «${after.name ?? before.name ?? "sin nombre"}»: ${parts.join("; ")}.`;
}

function describePersonalDataSlice(slice: Extract<ToolUndoSlice, { kind: "personal_data" }>): string {
  const before = new Map(slice.before.map((field) => [field.key, field]));
  const after = new Map(slice.after.map((field) => [field.key, field]));
  const added = [...after.keys()].filter((key) => !before.has(key));
  const removed = [...before.keys()].filter((key) => !after.has(key));
  const changed = [...after.keys()].filter((key) => before.has(key) && !sameValue(before.get(key), after.get(key)));
  const parts: string[] = [];
  if (added.length > 0) parts.push(`añadió ${added.map((key) => `«${key}»`).join(", ")}`);
  if (removed.length > 0) parts.push(`quitó ${removed.map((key) => `«${key}»`).join(", ")}`);
  if (changed.length > 0) parts.push(`cambió ${changed.map((key) => `«${key}»`).join(", ")}`);
  return `Memoria personal: ${parts.join("; ") || "reordenó los campos"}.`;
}

/** Una frase por trozo tocado, en el lenguaje del usuario. */
export function describeToolUndoEntry(entry: ToolUndoEntry): string[] {
  return entry.slices.map((slice) => {
    switch (slice.kind) {
      case "measurement_day":
        return describeMeasurementSlice(slice);
      case "diet_meal":
        return describeMealSlice(slice);
      case "routine":
        return describeRoutineSlice(slice);
      case "diet_goal":
        return `Cambió el objetivo de dieta de ${DIET_GOAL_LABELS[slice.before]} a ${DIET_GOAL_LABELS[slice.after]}.`;
      case "personal_data":
        return describePersonalDataSlice(slice);
    }
  });
}

/** Si el cambio aún se puede deshacer tal como están ahora los datos. */
export function toolUndoEntryStillApplies(
  store: UndoableStore,
  personalFields: readonly UndoPersonalDataField[],
  entry: ToolUndoEntry,
): boolean {
  return revertPersonalDataUndoEntry(personalFields, entry).ok
    && entry.slices.every((slice) => (
      slice.kind === "personal_data" || currentSliceMatchesAfter(store, slice)
    ));
}
