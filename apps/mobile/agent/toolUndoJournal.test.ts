import { normalizeDietSettings } from "../diet/model";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import { catalogRef, linkedCatalog } from "../catalogs/types";
import { createInitialStore, normalizeStore, type LocalStore } from "../persistence/localStoreModel";
import {
  applyMemorySuggestion,
  applyPersonalDataDeletion,
  applyPersonalDataUndo,
  applyPersonalDataUpsert,
  buildPersonalDataStore,
  parsePersonalDataStore,
  plainPersonalDataFields,
  type PersonalDataStore,
} from "./personalData";
import { AGENT_TOOL_DEFINITIONS } from "./toolDefinitions";
import {
  createDetailedAgentToolExecutor,
  type ToolDietItem,
  type ToolExecutorDependencies,
  type ToolExerciseRepoEntry,
  type ToolFoodRepoEntry,
  type ToolStore,
} from "./toolExecutor";
import {
  TOOL_UNDO_MAX_ENTRIES,
  TOOL_UNDO_TTL_MS,
  appendToolUndoEntry,
  canonicalJson,
  listUndoEntries,
  normalizeToolUndoJournal,
  revertPersonalDataUndoEntry,
  revertToolUndoEntry,
  type ToolUndoEntry,
} from "./toolUndoJournal";

const THREAD = "thread_a";
const NOW = Date.parse("2026-11-25T10:00:00.000Z");

const rice: ToolFoodRepoEntry = {
  id: "rice",
  name: "Arroz blanco",
  category: "cereal",
  source: "alimento",
  sourceId: "gymnasia_foods",
  calories_per_100g: 130,
  protein_per_100g: 2.7,
  carbs_per_100g: 28,
  fat_per_100g: 0.3,
  fiber_per_100g: 0.4,
  serving_size_g: 100,
  serving_description: "100 g",
};
const riceRef = { kind: "catalog", source_id: "gymnasia_foods", item_id: "rice" };

function exercise(id: string, name: string): ToolExerciseRepoEntry {
  return {
    id,
    sourceId: "gymnasia_exercises",
    name,
    image_male: `images/${id}-male.webp`,
    image_female: `images/${id}-female.webp`,
    muscle_group: "Espalda",
    secondary_muscles: [],
    equipment: "Barra",
    difficulty: "Intermedio",
    instructions: "Con control.",
  };
}
const exercisesRepo = [exercise("remo", "Remo con barra"), exercise("press", "Press de banca"), exercise("dominadas", "Dominadas")];
const catalogExercise = (itemId: string) => ({ kind: "catalog", source_id: "gymnasia_exercises", item_id: itemId });
const series = (count: number, reps: number, weight: number) =>
  Array.from({ length: count }, () => ({ type: "normal", reps, weight_kg: weight }));

function riceEntry(id: string, grams = 150): ToolDietItem {
  return {
    id,
    title: "Arroz blanco",
    grams,
    calories_kcal: 195,
    protein_g: 4.1,
    carbs_g: 42,
    fat_g: 0.5,
    catalog_link: linkedCatalog(catalogRef("gymnasia_foods", "rice"), "tool"),
  };
}

function initialStore(): ToolStore {
  return {
    templates: [],
    measurements: [{
      id: "m_20",
      measured_on: "2026-11-20",
      measured_at: "2026-11-20T11:00:00.000Z",
      photo_uri: null,
      weight_kg: 80,
      body_fat_pct: 18,
      neck_cm: null,
      chest_cm: null,
      waist_cm: 82,
      hips_cm: null,
      biceps_cm: null,
      quadriceps_cm: null,
      calf_cm: null,
      height_cm: null,
    }],
    dietByDate: {
      "2026-11-20": {
        day_date: "2026-11-20",
        meals: [
          { id: "meal_comida", title: "Comida", items: [riceEntry("comida_rice")] },
          { id: "meal_cena", title: "Cena", items: [riceEntry("cena_rice", 100)] },
        ],
      },
    },
  };
}

function initialPersonalData(): PersonalDataStore {
  return parsePersonalDataStore(JSON.stringify({
    schemaVersion: 2,
    fields: [
      { key: "objetivo", description: "Meta principal", value: "perder grasa" },
      { key: "lesion", description: "Lesiones", value: "rodilla izquierda" },
    ],
    toolOperationReceipts: [],
  }), NOW);
}

type RunOptions = { thread?: string | null; operationId?: string; activeTemplateId?: string | null };

function harness() {
  let store = initialStore();
  let personal = initialPersonalData();
  let clock = NOW;
  let ids = 0;
  let operations = 0;
  const dependencies: ToolExecutorDependencies = {
    loadPersonalData: async () => personal.fields,
    // Igual que App.tsx: misma escritura para la memoria y su historial.
    savePersonalData: async (patches, operationId, undo) => {
      personal = applyPersonalDataUpsert(personal, patches, {
        operationId, update: undo ? { mode: "record", ...undo } : { mode: "keep" }, now: clock,
      });
    },
    deletePersonalData: async (key, operationId, undo) => {
      const result = applyPersonalDataDeletion(personal, key, {
        operationId, update: undo ? { mode: "record", ...undo } : { mode: "keep" }, now: clock,
      });
      personal = result.store;
      return result.outcome;
    },
    loadPersonalDataUndoJournal: async () => ({ fields: personal.fields, journal: personal.toolUndoJournal }),
    // Igual que App.tsx: una sola escritura del almacén de la memoria.
    undoPersonalDataChange: async (input) => {
      const result = applyPersonalDataUndo(personal, { ...input, now: clock });
      personal = result.store;
      return result.outcome;
    },
    loadMeasurements: async () => store.measurements,
    createId: (prefix) => `${prefix}_${++ids}`,
    getExerciseImageUrl: () => "",
    submitFeedbackIssue: async () => ({ status: "canceled" as const }),
  };
  const commitStore = vi.fn(async (updater: (previous: ToolStore) => ToolStore) => { store = updater(store); });
  const execute = createDetailedAgentToolExecutor(dependencies);
  const run = async (name: string, args: Record<string, unknown>, options: RunOptions = {}) => {
    const outcome = await execute(name, args, {
      store,
      commitStore,
      foodsRepo: [rice],
      exercisesRepo,
      // La app deriva ids de entrada de los primeros 24 caracteres: deben variar ahí.
      operationId: options.operationId ?? (++operations).toString(16).padStart(8, "0").padEnd(64, "b"),
      threadId: options.thread === null ? undefined : options.thread ?? THREAD,
      sourceMessageText: USER_TEXT,
      now: () => clock,
      getActiveWorkoutTemplateId: () => options.activeTemplateId ?? null,
    });
    return outcome;
  };
  return {
    run,
    get store() { return store; },
    set store(value: ToolStore) { store = value; },
    get personal() { return personal; },
    set personal(value: PersonalDataStore) { personal = value; },
    advance(ms: number) { clock += ms; },
    get now() { return clock; },
    /** Todas las entradas de la conversación, de la más reciente a la más antigua. */
    entries(): ToolUndoEntry[] {
      return [
        ...listUndoEntries(store.toolUndoJournal, clock),
        ...listUndoEntries(personal.toolUndoJournal, clock),
      ].sort((left, right) => right.committedAt - left.committedAt);
    },
  };
}

type Harness = ReturnType<typeof harness>;

/** Estado visible del usuario; el orden de las medidas no tiene significado. */
function userState(h: Harness): string {
  return canonicalJson({
    templates: h.store.templates,
    dietByDate: h.store.dietByDate,
    measurements: [...h.store.measurements].sort((left, right) => left.id.localeCompare(right.id)),
    dietGoal: normalizeDietSettings(h.store.dietSettings).goal,
    personal: plainPersonalDataFields(h.personal.fields),
  });
}

/** Deshace como lo hará `undo_change`: en el almacén que corresponda, todo o nada. */
function undo(h: Harness, entry: ToolUndoEntry): boolean {
  if (entry.slices.every((slice) => slice.kind === "personal_data")) {
    const result = revertPersonalDataUndoEntry(h.personal.fields, entry);
    if (!result.ok) return false;
    h.personal = buildPersonalDataStore(result.fields, [], undefined, { current: h.personal, update: { mode: "keep" }, now: h.now });
    return true;
  }
  const result = revertToolUndoEntry(h.store, entry);
  if (!result.ok) return false;
  h.store = result.store;
  return true;
}

/** Lo que hace la app al arrancar: leer lo guardado y normalizarlo. */
function reloaded(store: ToolStore): ToolStore {
  const saved = JSON.parse(JSON.stringify({ ...createInitialStore(), ...store })) as LocalStore;
  let ids = 0;
  return normalizeStore(saved, {}, {
    now: () => NOW,
    createId: (prefix: string) => `${prefix}_reload_${++ids}`,
  }) as unknown as ToolStore;
}

function restartApp(h: Harness): void {
  h.store = reloaded(h.store);
  h.personal = parsePersonalDataStore(JSON.stringify(h.personal), h.now);
}

async function createRoutine(h: Harness): Promise<string> {
  const outcome = await h.run("create_routine", {
    data: {
      name: "Espalda",
      category: "strength",
      icon: "activity",
      exercises: [
        { ...catalogExercise("remo"), series: series(2, 10, 50) },
        { ...catalogExercise("press"), series: series(2, 8, 60) },
      ],
    },
  }, { thread: null });
  expect(outcome.isError).not.toBe(true);
  return h.store.templates[0].id;
}

/** Lo que ha escrito el usuario: set_diet_goal exige sus palabras. */
const USER_TEXT = "Quiero perder grasa";

type Scenario = {
  tool: string;
  label: string;
  /** Prepara el estado sin apuntar nada en el historial; devuelve los argumentos. */
  setup?: (h: Harness) => Promise<Record<string, unknown>>;
  args?: Record<string, unknown>;
};

const SCENARIOS: Scenario[] = [
  { tool: "write_measurement", label: "medida en un día sin medidas", args: { date: "2026-11-22", data: { weight_kg: 70 } } },
  { tool: "write_measurement", label: "medida que sobrescribe la de un día", args: { date: "2026-11-20", data: { weight_kg: 81 } } },
  { tool: "delete_measurement", label: "borrar la medida de un día", args: { date: "2026-11-20" } },
  { tool: "add_meal_food", label: "alimento en un día nuevo", args: { date: "2026-11-21", meal: "Cena", data: JSON.stringify({ ...riceRef, grams: 120 }) } },
  { tool: "add_meal_food", label: "alimento en una comida existente", args: { date: "2026-11-20", meal: "Comida", data: JSON.stringify({ ...riceRef, grams: 60 }) } },
  { tool: "add_meal_foods", label: "varios alimentos", args: { date: "2026-11-20", meal: "Desayuno", foods: [{ ...riceRef, grams: 100 }, { ...riceRef, grams: 40 }] } },
  { tool: "remove_meal_food", label: "quitar el único alimento de una comida", args: { date: "2026-11-20", meal: "Comida", entry_id: "comida_rice" } },
  { tool: "update_meal_food", label: "cambiar gramos", args: { date: "2026-11-20", meal: "Comida", entry_id: "comida_rice", grams: 200 } },
  { tool: "update_meal_food", label: "mover a otra comida y día", args: { date: "2026-11-20", meal: "Comida", entry_id: "comida_rice", to_meal: "Cena", to_date: "2026-11-24" } },
  { tool: "copy_meal", label: "copiar una comida", args: { from_date: "2026-11-20", from_meal: "Comida", to_date: "2026-11-23", to_meal: "Cena", mode: "copy" } },
  { tool: "copy_meal", label: "mover una comida", args: { from_date: "2026-11-20", from_meal: "Comida", to_date: "2026-11-20", to_meal: "Merienda", mode: "move" } },
  { tool: "clear_meal", label: "vaciar una comida", args: { date: "2026-11-20", meal: "Cena" } },
  { tool: "set_diet_goal", label: "objetivo de dieta", args: { goal: "cut", user_quote: USER_TEXT } },
  {
    tool: "create_routine",
    label: "crear una rutina",
    args: { data: { name: "Pierna", category: "strength", icon: "activity", exercises: [{ ...catalogExercise("remo"), series: series(3, 8, 40) }] } },
  },
  { tool: "update_routine", label: "renombrar una rutina", setup: async (h) => ({ routine_id: await createRoutine(h), data: { name: "Espalda B" } }) },
  { tool: "delete_routine", label: "borrar una rutina", setup: async (h) => ({ routine_id: await createRoutine(h) }) },
  {
    tool: "add_routine_exercise",
    label: "añadir un ejercicio",
    setup: async (h) => ({ routine_id: await createRoutine(h), exercise: { ...catalogExercise("dominadas"), series: series(1, 8, 0) } }),
  },
  {
    tool: "update_routine_exercise",
    label: "cambiar el peso de todas las series",
    setup: async (h) => {
      const routineId = await createRoutine(h);
      return { routine_id: routineId, exercise_id: h.store.templates[0].exercises[0].id, all_series: { weight_kg: 65 } };
    },
  },
  {
    tool: "remove_routine_exercise",
    label: "quitar un ejercicio",
    setup: async (h) => {
      const routineId = await createRoutine(h);
      return { routine_id: routineId, exercise_id: h.store.templates[0].exercises[0].id };
    },
  },
  {
    tool: "save_personal_data",
    label: "memoria que cambia un campo y añade otro",
    args: { personal_data: JSON.stringify([{ key: "objetivo", description: "Meta principal", value: "ganar fuerza" }, { key: "edad", description: "Años", value: 30, kind: "stable" }]) },
  },
  { tool: "delete_personal_data", label: "memoria que pierde un campo", args: { key: "objetivo" } },
];

describe("historial de deshacer: contrato del catálogo", () => {
  it("cada tool con efectos locales tiene al menos un caso que demuestra su deshacer", () => {
    // undo_change no se apunta a sí mismo: no hay «rehacer». answer_profile_question
    // no cambia ningún dato: dar el dato la deja sin efecto.
    const localWrites = AGENT_TOOL_DEFINITIONS
      .filter((tool) => tool.effect === "local_write" && !["undo_change", "answer_profile_question"].includes(tool.name))
      .map((tool) => tool.name)
      .sort();
    expect([...new Set(SCENARIOS.map((scenario) => scenario.tool))].sort()).toEqual(localWrites);
  });
});

describe("historial de deshacer: cada tool vuelve exactamente al estado previo", () => {
  it.each(SCENARIOS.map((scenario) => [`${scenario.tool}: ${scenario.label}`, scenario] as const))("%s", async (_name, scenario) => {
    const h = harness();
    const args = scenario.setup ? await scenario.setup(h) : scenario.args!;
    const before = userState(h);
    expect(h.entries()).toEqual([]);

    const outcome = await h.run(scenario.tool, args);
    expect(outcome.isError, outcome.output).not.toBe(true);
    expect(userState(h)).not.toBe(before);

    const [entry, ...rest] = h.entries();
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ toolName: scenario.tool, threadId: THREAD, committedAt: NOW });
    expect(undo(h, entry)).toBe(true);
    expect(userState(h)).toBe(before);
  });

  // Al arrancar, la app completa los datos guardados (por ejemplo, `image_uri: null`
  // en cada alimento). Eso no es un cambio del usuario y no puede impedir deshacer.
  it.each(SCENARIOS.map((scenario) => [`${scenario.tool}: ${scenario.label}`, scenario] as const))("tras cerrar y abrir la app, %s", async (_name, scenario) => {
    const fresh = harness();
    const freshArgs = scenario.setup ? await scenario.setup(fresh) : scenario.args!;
    const copy = harness();
    copy.store = fresh.store;
    copy.personal = fresh.personal;
    restartApp(copy);
    const before = userState(copy);
    await fresh.run(scenario.tool, freshArgs);
    restartApp(fresh);
    const [change] = JSON.parse((await fresh.run("list_recent_changes", {}, { thread: "thread_nuevo" })).output).cambios;
    expect(change.estado).toBe("se_puede_deshacer");
    const undone = await fresh.run("undo_change", { change_id: change.change_id }, { thread: "thread_nuevo" });
    expect(JSON.parse(undone.output)).toMatchObject({ status: "undone" });
    restartApp(fresh);
    expect(userState(fresh)).toBe(before);
  });

  it("deshacer la medida sobrescrita recupera los valores anteriores sin borrar el día", async () => {
    const h = harness();
    await h.run("write_measurement", { date: "2026-11-20", data: { weight_kg: 81 } });
    expect(undo(h, h.entries()[0])).toBe(true);
    expect(h.store.measurements).toEqual([expect.objectContaining({ id: "m_20", weight_kg: 80, body_fat_pct: 18 })]);
  });

  it("guardar un dato conserva los demás, y deshacerlo recupera el valor anterior", async () => {
    const h = harness();
    await h.run("save_personal_data", { personal_data: JSON.stringify([{ key: "objetivo", description: "", value: "x" }]) });
    expect(plainPersonalDataFields(h.personal.fields).map(({ key, description, value }) => ({ key, description, value }))).toEqual([
      { key: "objetivo", description: "Meta principal", value: "x" },
      { key: "lesion", description: "Lesiones", value: "rodilla izquierda" },
    ]);
    expect(undo(h, h.entries()[0])).toBe(true);
    expect(plainPersonalDataFields(h.personal.fields)).toEqual(plainPersonalDataFields(initialPersonalData().fields));
  });
});

describe("historial de deshacer: cuándo se apunta un cambio", () => {
  it("sin conversación no se apunta nada", async () => {
    const h = harness();
    await h.run("write_measurement", { date: "2026-11-22", data: { weight_kg: 70 } }, { thread: null });
    await h.run("delete_personal_data", { key: "lesion" }, { thread: null });
    expect(h.store.toolUndoJournal ?? []).toEqual([]);
    expect(h.personal.toolUndoJournal).toEqual([]);
  });

  it("las lecturas y las escrituras sin efecto no se apuntan", async () => {
    const h = harness();
    await h.run("read_meal_foods", { date: "2026-11-20", meal: "Comida" });
    await h.run("remove_meal_food", { date: "2026-11-20", meal: "Comida", entry_id: "no-existe" });
    await h.run("update_meal_food", { date: "2026-11-20", meal: "Comida", entry_id: "comida_rice", grams: 150 });
    expect(h.entries()).toEqual([]);
  });

  it("un reintento de la misma operación no duplica la entrada", async () => {
    const h = harness();
    const operationId = "e".repeat(64);
    await h.run("add_meal_food", { date: "2026-11-21", meal: "Cena", data: JSON.stringify({ ...riceRef, grams: 120 }) }, { operationId });
    await h.run("add_meal_food", { date: "2026-11-21", meal: "Cena", data: JSON.stringify({ ...riceRef, grams: 120 }) }, { operationId });
    expect(h.entries()).toHaveLength(1);
    expect(h.entries()[0].id).toBe(operationId);
  });

  it("apunta desde qué conversación se hizo cada cambio", async () => {
    const h = harness();
    await h.run("write_measurement", { date: "2026-11-22", data: { weight_kg: 70 } }, { thread: "thread_b" });
    expect(h.entries().map((item) => item.threadId)).toEqual(["thread_b"]);
  });

  it("la memoria guarda su historial en su propio almacén", async () => {
    const h = harness();
    await h.run("delete_personal_data", { key: "lesion" });
    expect(h.store.toolUndoJournal ?? []).toEqual([]);
    expect(h.personal.toolUndoJournal).toHaveLength(1);
  });
});

describe("historial de deshacer: conflictos", () => {
  it("si el dato cambió después por otra vía, no toca nada", async () => {
    const h = harness();
    await h.run("write_measurement", { date: "2026-11-22", data: { weight_kg: 70 } });
    // El usuario corrige el peso desde la pantalla de Medidas.
    h.store = {
      ...h.store,
      measurements: h.store.measurements.map((measurement) => (
        measurement.measured_on === "2026-11-22" ? { ...measurement, weight_kg: 71 } : measurement
      )),
    };
    const result = revertToolUndoEntry(h.store, h.entries()[0]);
    expect(result).toMatchObject({ ok: false, conflicts: [{ slice: { kind: "measurement_day", date: "2026-11-22" } }] });
  });

  it("la memoria editada a mano después tampoco se pisa", async () => {
    const h = harness();
    await h.run("delete_personal_data", { key: "lesion" });
    const entry = h.entries()[0];
    expect(revertPersonalDataUndoEntry([{ key: "lesion", description: "", value: "a mano" }], entry)).toMatchObject({ ok: false });
  });

  it("un campo ajeno editado después se conserva y no impide deshacer", async () => {
    const h = harness();
    const [objetivo, lesion] = plainPersonalDataFields(h.personal.fields);
    await h.run("save_personal_data", { personal_data: JSON.stringify([{ ...objetivo, value: "ganar fuerza" }]) });
    const entry = h.entries()[0];
    const nuevo = { key: "nuevo", description: "", value: "a mano" };
    // La memoria real tras el guardado de Coach, que lleva su hora y su origen.
    const [guardado] = plainPersonalDataFields(h.personal.fields);
    expect(guardado).toMatchObject({ value: "ganar fuerza", origin: "coach" });
    expect(revertPersonalDataUndoEntry([
      guardado, { ...lesion, value: "hombro" }, nuevo,
    ], entry)).toEqual({ ok: true, fields: [objetivo, { ...lesion, value: "hombro" }, nuevo] });
  });

  it("es todo o nada: un trozo en conflicto impide restaurar los demás", async () => {
    const h = harness();
    await h.run("copy_meal", { from_date: "2026-11-20", from_meal: "Comida", to_date: "2026-11-20", to_meal: "Merienda", mode: "move" });
    const entry = h.entries()[0];
    expect(entry.slices).toHaveLength(2);
    const day = h.store.dietByDate["2026-11-20"];
    h.store = {
      ...h.store,
      dietByDate: {
        ...h.store.dietByDate,
        "2026-11-20": { ...day, meals: day.meals.map((meal) => (meal.title === "Merienda" ? { ...meal, items: [] } : meal)) },
      },
    };
    const snapshot = userState(h);
    expect(undo(h, entry)).toBe(false);
    expect(userState(h)).toBe(snapshot);
  });

  it("un cambio antiguo se deshace aunque haya otros más recientes en otros datos", async () => {
    const h = harness();
    const before = userState(h);
    await h.run("write_measurement", { date: "2026-11-22", data: { weight_kg: 70 } });
    h.advance(1_000);
    await h.run("add_meal_food", { date: "2026-11-21", meal: "Cena", data: JSON.stringify({ ...riceRef, grams: 120 }) });
    const [newest, oldest] = h.entries();
    expect(newest.toolName).toBe("add_meal_food");
    expect(undo(h, oldest)).toBe(true);
    expect(undo(h, newest)).toBe(true);
    expect(userState(h)).toBe(before);
  });

  it("dos cambios sobre la misma comida: el antiguo espera a que se deshaga el reciente", async () => {
    const h = harness();
    const before = userState(h);
    await h.run("add_meal_food", { date: "2026-11-20", meal: "Comida", data: JSON.stringify({ ...riceRef, grams: 60 }) });
    h.advance(1_000);
    await h.run("add_meal_food", { date: "2026-11-20", meal: "Comida", data: JSON.stringify({ ...riceRef, grams: 70 }) });
    const [newest, oldest] = h.entries();
    expect(undo(h, oldest)).toBe(false);
    expect(undo(h, newest)).toBe(true);
    expect(undo(h, oldest)).toBe(true);
    expect(userState(h)).toBe(before);
  });
});

describe("historial de deshacer: retención", () => {
  const entry = (id: string, committedAt: number, threadId = THREAD): ToolUndoEntry => ({
    id,
    toolName: "write_measurement",
    threadId,
    committedAt,
    slices: [{ kind: "measurement_day", date: "2026-11-22", before: [], after: [{ id, measured_on: "2026-11-22" }] }],
  });

  it("caduca a los siete días", () => {
    const journal = [entry("viejo", NOW - TOOL_UNDO_TTL_MS), entry("vigente", NOW - TOOL_UNDO_TTL_MS + 1)];
    expect(normalizeToolUndoJournal(journal, NOW).map((item) => item.id)).toEqual(["vigente"]);
    expect(listUndoEntries(journal, NOW).map((item) => item.id)).toEqual(["vigente"]);
  });

  it("conserva como mucho las entradas más recientes", () => {
    let journal: ToolUndoEntry[] = [];
    for (let index = 0; index < TOOL_UNDO_MAX_ENTRIES + 5; index++) {
      journal = appendToolUndoEntry(journal, entry(`op_${index}`, NOW - 10_000 + index), NOW);
    }
    expect(journal).toHaveLength(TOOL_UNDO_MAX_ENTRIES);
    expect(journal[0].id).toBe("op_5");
    expect(journal.at(-1)?.id).toBe(`op_${TOOL_UNDO_MAX_ENTRIES + 4}`);
  });

  it("descarta entradas dañadas sin perder las válidas", () => {
    const journal = [
      { id: "sin-trozos", toolName: "x", threadId: THREAD, committedAt: NOW, slices: [] },
      { id: "trozo-raro", toolName: "x", threadId: THREAD, committedAt: NOW, slices: [{ kind: "otro" }] },
      { id: "sin-conversacion", toolName: "x", threadId: "", committedAt: NOW, slices: entry("a", NOW).slices },
      "texto",
      entry("valida", NOW),
    ];
    expect(normalizeToolUndoJournal(journal, NOW).map((item) => item.id)).toEqual(["valida"]);
    expect(normalizeToolUndoJournal("no-es-lista", NOW)).toEqual([]);
  });

  it("una entrada sin cambios no se añade", () => {
    expect(appendToolUndoEntry([], { ...entry("vacia", NOW), slices: [] }, NOW)).toEqual([]);
  });
});

describe("historial de la memoria personal", () => {
  const field = { key: "objetivo", description: "", value: "fuerza" };
  const recorded = (): PersonalDataStore => buildPersonalDataStore([field], [], undefined, {
    current: initialPersonalData(),
    update: { mode: "record", id: "op", toolName: "save_personal_data", threadId: THREAD, committedAt: NOW },
    now: NOW,
  });

  it("editar desde la pantalla conserva el historial", () => {
    const store = recorded();
    const edited = buildPersonalDataStore([{ ...field, value: "otra" }], [], undefined, { current: store, update: { mode: "keep" }, now: NOW });
    expect(edited.toolUndoJournal).toHaveLength(1);
  });

  it("borrar la memoria o importar una copia vacía el historial", () => {
    const cleared = buildPersonalDataStore([], [], undefined, { current: recorded(), update: { mode: "clear" }, now: NOW });
    expect(cleared.toolUndoJournal).toEqual([]);
  });

  it("sobrevive a guardar y volver a leer el almacén", () => {
    const store = recorded();
    expect(parsePersonalDataStore(JSON.stringify(store), NOW).toolUndoJournal).toEqual(store.toolUndoJournal);
    expect(parsePersonalDataStore(JSON.stringify(store), NOW + TOOL_UNDO_TTL_MS).toolUndoJournal).toEqual([]);
  });
});

describe("historial de deshacer: propiedad", () => {
  const dates = ["2026-11-20", "2026-11-21", "2026-11-22"];
  const meals = ["Desayuno", "Comida", "Cena"];
  const action = fc.oneof(
    fc.record({
      tool: fc.constant("add_meal_food"),
      date: fc.constantFrom(...dates),
      meal: fc.constantFrom(...meals),
      grams: fc.integer({ min: 1, max: 400 }),
    }),
    fc.record({
      tool: fc.constant("write_measurement"),
      date: fc.constantFrom(...dates),
      weight: fc.integer({ min: 40, max: 150 }),
    }),
    fc.record({ tool: fc.constant("delete_measurement"), date: fc.constantFrom(...dates) }),
    fc.record({ tool: fc.constant("clear_meal"), date: fc.constantFrom(...dates), meal: fc.constantFrom(...meals) }),
    fc.record({
      tool: fc.constant("save_personal_data"),
      values: fc.array(fc.constantFrom("a", "b", "c", "lesion"), { maxLength: 3 }),
    }),
    fc.record({ tool: fc.constant("delete_personal_data"), key: fc.constantFrom("a", "b", "objetivo", "lesion") }),
  );

  it("deshacer en orden inverso cualquier serie de cambios deja el estado inicial", async () => {
    await fc.assert(fc.asyncProperty(fc.array(action, { maxLength: 8 }), async (actions) => {
      const h = harness();
      const before = userState(h);
      for (const step of actions) {
        h.advance(1_000);
        if (step.tool === "add_meal_food") {
          await h.run(step.tool, { date: step.date, meal: step.meal, data: JSON.stringify({ ...riceRef, grams: step.grams }) });
        } else if (step.tool === "write_measurement") {
          await h.run(step.tool, { date: step.date, data: { weight_kg: step.weight } });
        } else if (step.tool === "delete_personal_data") {
          await h.run(step.tool, { key: step.key });
        } else if (step.tool === "save_personal_data") {
          await h.run(step.tool, { personal_data: JSON.stringify(step.values.map((value) => ({ key: value, description: "", value }))) });
        } else {
          await h.run(step.tool, { date: step.date, ...("meal" in step ? { meal: step.meal } : {}) });
        }
      }
      for (const entry of h.entries()) {
        expect(undo(h, entry)).toBe(true);
      }
      expect(userState(h)).toBe(before);
    }), { numRuns: 60 });
  });
});

describe("list_recent_changes y undo_change", () => {
  it("listan y deshacen una sugerencia de memoria aceptada (GYM-299)", async () => {
    const h = harness();
    const before = plainPersonalDataFields(h.personal.fields);
    const operationId = "c".repeat(64);
    h.personal = applyMemorySuggestion(h.personal, {
      operationId,
      type: "correct",
      targetIds: [h.personal.fields[0].id],
      change: { value: "ganar fuerza" },
      source: { threadId: THREAD, messageId: "m1" },
    }, h.now);

    const { cambios } = await list(h);
    expect(cambios).toMatchObject([{ change_id: operationId, estado: "se_puede_deshacer" }]);
    const undone = await h.run("undo_change", { change_id: operationId });

    expect(JSON.parse(undone.output).status).toBe("undone");
    expect(plainPersonalDataFields(h.personal.fields)).toEqual(before);
  });

  const list = async (h: Harness, thread?: string) => JSON.parse((await h.run("list_recent_changes", {}, { thread })).output);

  it("sin cambios, lo dice en vez de devolver una lista muda", async () => {
    const h = harness();
    const result = await list(h);
    expect(result.cambios).toEqual([]);
    expect(result.mensaje).toMatch(/No hay cambios tuyos/);
  });

  it("lista los cambios, del más reciente al más antiguo, con un resumen legible", async () => {
    const h = harness();
    await h.run("write_measurement", { date: "2026-11-22", data: { weight_kg: 70 } });
    h.advance(1_000);
    await h.run("add_meal_food", { date: "2026-11-20", meal: "Comida", data: JSON.stringify({ ...riceRef, grams: 60 }) });
    h.advance(1_000);
    await h.run("save_personal_data", { personal_data: JSON.stringify([{ key: "objetivo", description: "", value: "fuerza" }]) });
    const { cambios } = await list(h);
    expect(cambios.map((change: { herramienta: string }) => change.herramienta)).toEqual([
      "save_personal_data",
      "add_meal_food",
      "write_measurement",
    ]);
    expect(cambios[0].resumen).toEqual(["Memoria personal: cambió «objetivo»."]);
    expect(cambios[1].resumen).toEqual(["Comida del 2026-11-20: añadió Arroz blanco (60 g)."]);
    expect(cambios[2].resumen).toEqual(["Registró medidas el 2026-11-22."]);
    expect(cambios.every((change: { estado: string }) => change.estado === "se_puede_deshacer")).toBe(true);
    expect(cambios.every((change: { en_esta_conversacion: boolean }) => change.en_esta_conversacion)).toBe(true);
    const desdeOtra = (await list(h, "thread_b")).cambios;
    expect(desdeOtra).toHaveLength(3);
    expect(desdeOtra.some((change: { en_esta_conversacion: boolean }) => change.en_esta_conversacion)).toBe(false);
  });

  it("deshace una medida, la retira de la lista y no se apunta a sí mismo", async () => {
    const h = harness();
    const before = userState(h);
    await h.run("write_measurement", { date: "2026-11-22", data: { weight_kg: 70 } });
    const [{ change_id: changeId }] = (await list(h)).cambios;
    const operationId = "d".repeat(64);
    const outcome = await h.run("undo_change", { change_id: changeId }, { operationId });
    expect(outcome.status).toBe("committed");
    expect(JSON.parse(outcome.output)).toMatchObject({ status: "undone", deshecho: ["Registró medidas el 2026-11-22."] });
    expect(userState(h)).toBe(before);
    expect((await list(h)).cambios).toEqual([]);
    expect(h.store.toolOperationReceipts).toContainEqual(expect.objectContaining({ operationId, toolName: "undo_change" }));

    // Un reintento de la misma llamada no vuelve a tocar nada.
    const replay = await h.run("undo_change", { change_id: changeId }, { operationId });
    expect(JSON.parse(replay.output)).toMatchObject({ status: "already_applied" });
    expect(userState(h)).toBe(before);
  });

  it("deshace un cambio de la memoria personal en su propio almacén", async () => {
    const h = harness();
    await h.run("delete_personal_data", { key: "lesion" });
    const [{ change_id: changeId }] = (await list(h)).cambios;
    const operationId = "f".repeat(64);
    const outcome = await h.run("undo_change", { change_id: changeId }, { operationId });
    expect(JSON.parse(outcome.output)).toMatchObject({ status: "undone" });
    expect(plainPersonalDataFields(h.personal.fields)).toEqual(plainPersonalDataFields(initialPersonalData().fields));
    expect(h.personal.toolUndoJournal).toEqual([]);
    expect(h.personal.toolOperationReceipts).toContainEqual(expect.objectContaining({ operationId, toolName: "undo_change" }));
    const replay = await h.run("undo_change", { change_id: changeId }, { operationId });
    expect(JSON.parse(replay.output)).toMatchObject({ status: "already_applied" });
  });

  it("si el dato cambió después, lo marca en la lista y no toca nada al deshacer", async () => {
    const h = harness();
    await h.run("add_meal_food", { date: "2026-11-21", meal: "Cena", data: JSON.stringify({ ...riceRef, grams: 120 }) });
    const day = h.store.dietByDate["2026-11-21"];
    h.store = {
      ...h.store,
      dietByDate: { ...h.store.dietByDate, "2026-11-21": { ...day, meals: day.meals.map((meal) => ({ ...meal, items: meal.items.map((item) => ({ ...item, grams: 90 })) })) } },
    };
    const [change] = (await list(h)).cambios;
    expect(change.estado).toBe("cambiado_despues");
    const snapshot = userState(h);
    const outcome = await h.run("undo_change", { change_id: change.change_id });
    expect(outcome.isError).toBe(true);
    expect(outcome.status).toBe("no_effect");
    expect(outcome.output).toMatch(/Cena del 2026-11-21/);
    expect(userState(h)).toBe(snapshot);
    expect((await list(h)).cambios).toHaveLength(1);
  });

  it("deshace cambios hechos en otra conversación, en los datos y en la memoria", async () => {
    const h = harness();
    const before = userState(h);
    const fields = plainPersonalDataFields(h.personal.fields);
    await h.run("write_measurement", { date: "2026-11-22", data: { weight_kg: 70 } }, { thread: "thread_b" });
    h.advance(1_000);
    await h.run("delete_personal_data", { key: "lesion" }, { thread: "thread_b" });
    for (const { change_id: changeId } of (await list(h)).cambios) {
      const outcome = await h.run("undo_change", { change_id: changeId });
      expect(JSON.parse(outcome.output)).toMatchObject({ status: "undone" });
    }
    expect(userState(h)).toBe(before);
    expect(plainPersonalDataFields(h.personal.fields)).toEqual(fields);
    expect((await list(h)).cambios).toEqual([]);
  });

  it("no deshace identificadores inventados ni cambios caducados", async () => {
    const h = harness();
    await h.run("write_measurement", { date: "2026-11-22", data: { weight_kg: 70 } });
    const [{ change_id: changeId }] = (await list(h)).cambios;
    const snapshot = userState(h);
    h.advance(TOOL_UNDO_TTL_MS);
    expect((await list(h)).cambios).toEqual([]);
    for (const id of [changeId, "inventado"]) {
      const outcome = await h.run("undo_change", { change_id: id });
      expect(outcome.isError).toBe(true);
      expect(outcome.output).toMatch(/list_recent_changes/);
    }
    expect(userState(h)).toBe(snapshot);
  });

  it("no deshace un cambio sobre la rutina que se está entrenando", async () => {
    const h = harness();
    const routineId = await createRoutine(h);
    await h.run("update_routine", { routine_id: routineId, data: { name: "Espalda B" } });
    const [{ change_id: changeId }] = (await list(h)).cambios;
    const outcome = await h.run("undo_change", { change_id: changeId }, { activeTemplateId: routineId });
    expect(outcome.isError).toBe(true);
    expect(h.store.templates[0].name).toBe("Espalda B");
    const done = await h.run("undo_change", { change_id: changeId });
    expect(done.isError).not.toBe(true);
    expect(h.store.templates[0].name).toBe("Espalda");
  });

  it("recupera una medida borrada sin su foto, y lo dice", async () => {
    const h = harness();
    h.store = { ...h.store, measurements: h.store.measurements.map((measurement) => ({ ...measurement, photo_uri: "file:///fotos/m_20.jpg" })) };
    await h.run("delete_measurement", { date: "2026-11-20" });
    const [{ change_id: changeId }] = (await list(h)).cambios;
    const outcome = JSON.parse((await h.run("undo_change", { change_id: changeId })).output);
    expect(outcome).toMatchObject({ status: "undone", fotos_no_recuperadas: 1 });
    expect(h.store.measurements).toEqual([expect.objectContaining({ id: "m_20", weight_kg: 80, photo_uri: null })]);
  });

  it("una medida que solo tenía foto no se puede recuperar", async () => {
    const h = harness();
    h.store = {
      ...h.store,
      measurements: [{
        ...h.store.measurements[0],
        weight_kg: null,
        body_fat_pct: null,
        waist_cm: null,
        photo_uri: "file:///fotos/m_20.jpg",
      }],
    };
    await h.run("delete_measurement", { date: "2026-11-20" });
    const [{ change_id: changeId }] = (await list(h)).cambios;
    const outcome = await h.run("undo_change", { change_id: changeId });
    expect(outcome.isError).toBe(true);
    expect(outcome.output).toMatch(/solo tenía una foto/);
    expect(h.store.measurements).toEqual([]);
  });
});
