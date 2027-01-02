import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import {
  createAgentToolExecutor,
  createDetailedAgentToolExecutor,
  type ToolExecutorDependencies,
  type ToolExerciseRepoEntry,
  type ToolFoodRepoEntry,
  type ToolStore,
} from "./toolExecutor";
import type { CatalogSearchAvailability } from "../catalogs/types";
import { AGENT_TOOL_DEFINITIONS, AGENT_TOOL_NAMES, validateToolInput } from "./toolDefinitions";

function createDependencies(
  overrides: Partial<ToolExecutorDependencies> = {},
): ToolExecutorDependencies {
  return {
    loadPersonalData: async () => [],
    savePersonalData: async () => {},
    loadMeasurements: async () => [],
    createId: (prefix) => `${prefix}_test`,
    getExerciseImageUrl: (exercise, sex) => `${sex}/${exercise.image_male}`,
    submitFeedbackIssue: async () => ({ status: "canceled" as const }),
    ...overrides,
  };
}

const foods: ToolFoodRepoEntry[] = [
  {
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
  },
  {
    id: "chicken",
    name: "Pechuga de pollo",
    category: "proteína",
    source: "alimento",
    sourceId: "gymnasia_foods",
    calories_per_100g: 165,
    protein_per_100g: 31,
    carbs_per_100g: 0,
    fat_per_100g: 3.6,
    fiber_per_100g: 0,
    serving_size_g: 150,
    serving_description: "1 filete",
  },
];

const exercises: ToolExerciseRepoEntry[] = [{
  id: "sentadilla",
  sourceId: "gymnasia_exercises",
  name: "Sentadilla",
  image_male: "images/sentadilla-male.webp",
  image_female: "images/sentadilla-female.webp",
  muscle_group: "Cuádriceps",
  secondary_muscles: ["Glúteos"],
  equipment: "Barra",
  difficulty: "Intermedio",
  instructions: "Baja con control.",
}];

function createEmptyStore(): ToolStore {
  return { templates: [], dietByDate: {}, measurements: [] };
}

function createMeasurement(id: string, measuredOn: string, weightKg: number | null = null) {
  return {
    id,
    measured_on: measuredOn,
    measured_at: `${measuredOn}T12:00:00.000Z`,
    weight_kg: weightKg,
    body_fat_pct: null,
    photo_uri: null,
    neck_cm: null,
    chest_cm: null,
    waist_cm: null,
    hips_cm: null,
    biceps_cm: null,
    quadriceps_cm: null,
    calf_cm: null,
    height_cm: null,
  };
}

async function runDispatchScenario(name: string, args: Record<string, unknown>) {
  let store: ToolStore = {
    ...createEmptyStore(),
    measurements: [createMeasurement("measurement_existing", "2026-09-01", 72)],
    threads: [{ id: "thread_old", title: "Gymnasia Coach" }],
    messagesByThread: {
      thread_old: [{ id: "msg_old", role: "user", content: "Me duele la rodilla", created_at: "2026-09-01T10:00:00.000Z" }],
    },
    dietByDate: {
      "2026-09-01": {
        day_date: "2026-09-01",
        meals: [{
          id: "meal_existing",
          title: "Comida",
          items: [{
            id: "food_existing",
            title: "Arroz blanco",
            grams: 100,
            calories_kcal: 130,
            protein_g: 2.7,
            carbs_g: 28,
            fat_g: 0.3,
          }],
        }],
      },
    },
  };
  const savedFields: unknown[] = [];
  const deletedKeys: string[] = [];
  const submittedDrafts: unknown[] = [];
  const execute = createAgentToolExecutor(createDependencies({
    loadPersonalData: async () => [{
      key: "Objetivo",
      description: "Meta principal",
      value: "Ganar masa",
    }],
    savePersonalData: async (fields) => { savedFields.push(fields); },
    deletePersonalData: async (key) => { deletedKeys.push(key); return "deleted"; },
    loadMeasurements: async () => [createMeasurement("measurement_existing", "2026-09-01", 72)],
    submitFeedbackIssue: async (draft) => {
      submittedDrafts.push(draft);
      return { status: "canceled" };
    },
  }));
  const output = await execute(name, args, {
    store,
    foodsRepo: foods,
    exercisesRepo: exercises,
    commitStore: async (updater) => { store = updater(store); },
    threadId: "thread_dispatch",
    sourceMessageText: "Quiero perder grasa",
    claimQuestionSlot: () => true,
  });
  return { output, store, savedFields, deletedKeys, submittedDrafts };
}

type DispatchResult = Awaited<ReturnType<typeof runDispatchScenario>>;

const dispatchScenarios: Record<string, {
  args: Record<string, unknown>;
  verify: (result: DispatchResult) => void;
}> = {
  save_personal_data: {
    args: { personal_data: JSON.stringify([{ key: "Objetivo", description: "Meta principal", value: "Ganar masa" }]) },
    verify: ({ output, savedFields }) => {
      expect(output).toBe("Datos personales guardados correctamente. Los demás datos se conservan.");
      expect(savedFields).toEqual([[{ key: "Objetivo", description: "Meta principal", value: "Ganar masa", supersede: true }]]);
    },
  },
  answer_profile_question: {
    args: { data: ["main_goal"], status: "omitted", user_quote: "Prefiero no decirlo" },
    // Sin acceso al perfil no se apunta nada; el recorrido real está en trainingInterview.test.ts.
    verify: ({ output }) => {
      expect(JSON.parse(output)).toMatchObject({ error: "storage_unavailable", recoverable: true });
    },
  },
  show_profile_summary: {
    args: { purpose: "training" },
    // El recorrido real está en profileSummary.test.ts.
    verify: ({ output }) => {
      expect(JSON.parse(output)).toMatchObject({ error: "storage_unavailable", recoverable: true });
    },
  },
  delete_personal_data: {
    args: { key: "Objetivo" },
    verify: ({ output, deletedKeys }) => {
      expect(output).toBe('Dato "Objetivo" borrado correctamente. Los demás datos se conservan.');
      expect(deletedKeys).toEqual(["Objetivo"]);
    },
  },
  list_personal_data_keys: {
    args: {},
    verify: ({ output }) => { expect(JSON.parse(output)).toEqual([{ key: "Objetivo", kind: "stable" }]); },
  },
  read_field_description: {
    args: { key: "Objetivo" },
    verify: ({ output }) => { expect(output).toBe("Meta principal"); },
  },
  read_field_value: {
    args: { key: "Objetivo" },
    verify: ({ output }) => { expect(JSON.parse(output)).toEqual({ value: "Ganar masa", kind: "stable" }); },
  },
  read_memory_source: {
    args: { key: "Objetivo" },
    verify: ({ output }) => { expect(JSON.parse(output)).toMatchObject({ key: "Objetivo", origen: "desconocido" }); },
  },
  search_past_conversations: {
    args: { query: "rodilla" },
    verify: ({ output }) => {
      expect(JSON.parse(output)).toMatchObject({ encontrados: 1, mensajes: [{ autor: "usuario", texto: "Me duele la rodilla" }] });
    },
  },
  read_measurement: {
    args: { date: "2026-09-01" },
    verify: ({ output }) => { expect(JSON.parse(output)).toMatchObject({ measured_on: "2026-09-01", weight_kg: 72 }); },
  },
  write_measurement: {
    args: { date: "2026-09-02", data: { weight_kg: 73 } },
    verify: ({ output, store }) => {
      expect(output).toContain("Medidas guardadas correctamente");
      expect(store.measurements).toContainEqual(expect.objectContaining({ measured_on: "2026-09-02", weight_kg: 73 }));
    },
  },
  delete_measurement: {
    args: { date: "2026-09-01" },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ status: "deleted", written: true, fecha: "2026-09-01" });
      expect(store.measurements).toEqual([]);
    },
  },
  read_meal_foods: {
    args: { date: "2026-09-01", meal: "Comida" },
    verify: ({ output }) => { expect(JSON.parse(output)).toEqual([expect.objectContaining({ entrada_id: "food_existing", nombre: "Arroz blanco" })]); },
  },
  read_measurements_period: {
    args: { from: "2026-08-01", to: "2026-09-30" },
    verify: ({ output }) => {
      expect(JSON.parse(output)).toMatchObject({
        dias_con_registro: 1,
        evolucion: { weight_kg: { sin_datos: false, diferencia: 0 } },
      });
    },
  },
  read_diet_period: {
    args: { from: "2026-08-31", to: "2026-09-02" },
    verify: ({ output }) => {
      const result = JSON.parse(output);
      expect(result.dias).toEqual([
        { fecha: "2026-08-31", sin_registro: true },
        expect.objectContaining({ fecha: "2026-09-01", sin_registro: false, calorias_kcal: 130 }),
        { fecha: "2026-09-02", sin_registro: true },
      ]);
      expect(result.resumen.media_por_dia_registrado.calorias_kcal).toBe(130);
    },
  },
  read_diet_settings: {
    args: {},
    verify: ({ output }) => { expect(JSON.parse(output)).toMatchObject({ configurado: false }); },
  },
  set_diet_goal: {
    args: { goal: "cut", user_quote: "Quiero perder grasa" },
    verify: ({ output, store }) => {
      expect(output).toContain("definición");
      expect(store.dietSettings).toMatchObject({ goal: "cut" });
    },
  },
  read_workout_history: {
    args: { from: "2026-09-01", to: "2026-09-30" },
    verify: ({ output }) => { expect(JSON.parse(output)).toMatchObject({ sesiones: [], resumen: { sesiones: 0 } }); },
  },
  search_foods: {
    args: { query: "Arroz" },
    verify: ({ output }) => { expect(JSON.parse(output).results).toEqual([expect.objectContaining({ item_id: "rice" })]); },
  },
  add_meal_food: {
    args: {
      date: "2026-09-01",
      meal: "Cena",
      data: JSON.stringify({ kind: "catalog", source_id: "gymnasia_foods", item_id: "rice", grams: 150 }),
    },
    verify: ({ output, store }) => {
      expect(output).toContain("añadido a Cena");
      expect(store.dietByDate["2026-09-01"].meals.find((meal) => meal.title === "Cena")?.items).toEqual([
        expect.objectContaining({ title: "Arroz blanco", grams: 150 }),
      ]);
    },
  },
  remove_meal_food: {
    args: { date: "2026-09-01", meal: "Comida", entry_id: "food_existing" },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ status: "removed", written: true, entrada_id: "food_existing" });
      expect(store.dietByDate["2026-09-01"].meals).toEqual([]);
    },
  },
  update_meal_food: {
    args: { date: "2026-09-01", meal: "Comida", entry_id: "food_existing", grams: 150, to_meal: "Cena" },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({
        status: "updated",
        antes: { comida: "Comida", gramos: 100 },
        ahora: { comida: "Cena", gramos: 150, calorias_kcal: 195 },
      });
      expect(store.dietByDate["2026-09-01"].meals).toEqual([
        expect.objectContaining({ title: "Cena", items: [expect.objectContaining({ id: "food_existing", grams: 150 })] }),
      ]);
    },
  },
  add_meal_foods: {
    args: {
      date: "2026-09-01",
      meal: "Desayuno",
      foods: [
        { kind: "catalog", source_id: "gymnasia_foods", item_id: "rice", grams: 50 },
        { kind: "manual", name: "Tostada", grams: 30, calories_kcal: 80, protein_g: 3, carbs_g: 15, fat_g: 1 },
      ],
    },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ status: "added", written: true, comida: "Desayuno", total_kcal_anadidas: 145 });
      expect(store.dietByDate["2026-09-01"].meals.map((meal) => meal.title)).toEqual(["Desayuno", "Comida"]);
      expect(store.dietByDate["2026-09-01"].meals[0].items).toEqual([
        expect.objectContaining({ title: "Arroz blanco", grams: 50, calories_kcal: 65 }),
        expect.objectContaining({ title: "Tostada", grams: 30, calories_kcal: 80 }),
      ]);
    },
  },
  copy_meal: {
    args: { from_date: "2026-09-01", from_meal: "Comida", to_date: "2026-09-02", to_meal: "Comida", mode: "copy" },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ status: "copied", written: true, total_kcal: 130, sustituidos: [] });
      expect(store.dietByDate["2026-09-02"].meals).toEqual([
        expect.objectContaining({ title: "Comida", items: [expect.objectContaining({ title: "Arroz blanco", grams: 100, calories_kcal: 130 })] }),
      ]);
      expect(store.dietByDate["2026-09-01"].meals[0].items).toEqual([expect.objectContaining({ id: "food_existing" })]);
    },
  },
  clear_meal: {
    args: { date: "2026-09-01", meal: "Comida" },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ status: "cleared", written: true, quitados: [expect.objectContaining({ entrada_id: "food_existing" })] });
      expect(store.dietByDate["2026-09-01"].meals).toEqual([]);
    },
  },
  search_exercises: {
    args: { query: "sentadilla" },
    verify: ({ output }) => { expect(JSON.parse(output).results).toEqual([expect.objectContaining({ item_id: "sentadilla" })]); },
  },
  show_exercises: {
    args: { exercises: [{ source_id: "gymnasia_exercises", item_id: "sentadilla" }] },
    verify: ({ output }) => {
      expect(JSON.parse(output)).toMatchObject({
        status: "shown",
        mostrados: [expect.objectContaining({ item_id: "sentadilla", nombre: "Sentadilla" })],
        no_encontrados: [],
      });
    },
  },
  ask_user: {
    args: { question: "¿Sigue doliéndote la rodilla?", options: ["Sí", "No", "A veces"] },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({
        status: "shown",
        pregunta_id: "question_test",
        pregunta: "¿Sigue doliéndote la rodilla?",
        opciones: ["Sí", "No", "A veces"],
        texto_libre: true,
      });
      // Solo muestra: no guarda nada en el almacén.
      expect(store.messagesByThread?.thread_dispatch).toBeUndefined();
    },
  },
  read_routines: {
    args: {},
    verify: ({ output }) => { expect(output).toBe("No hay rutinas de entrenamiento creadas."); },
  },
  create_routine: {
    args: { data: {
      name: "Pierna",
      category: "strength",
      icon: "activity",
      exercises: [{ kind: "catalog", source_id: "gymnasia_exercises", item_id: "sentadilla", series: [{ type: "normal", reps: 8 }] }],
    } },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ status: "created", written: true, name: "Pierna" });
      expect(store.templates).toEqual([expect.objectContaining({ name: "Pierna" })]);
    },
  },
  update_routine: {
    args: { routine_id: "template_missing", data: { name: "Pierna A" } },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ error: "not_found", status: "not_found", written: false });
      expect(store.templates).toEqual([]);
    },
  },
  delete_routine: {
    args: { routine_id: "template_missing" },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ error: "not_found", status: "not_found", written: false });
      expect(store.templates).toEqual([]);
    },
  },
  add_routine_exercise: {
    args: {
      routine_id: "template_missing",
      exercise: { kind: "custom", name: "Dominadas", series: [{ type: "normal", reps: 8 }] },
    },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ error: "not_found", status: "not_found", written: false });
      expect(store.templates).toEqual([]);
    },
  },
  update_routine_exercise: {
    args: { routine_id: "template_missing", exercise_id: "exercise_missing", all_series: { weight_kg: 60 } },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ error: "not_found", status: "not_found", written: false });
      expect(store.templates).toEqual([]);
    },
  },
  remove_routine_exercise: {
    args: { routine_id: "template_missing", exercise_id: "exercise_missing" },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ error: "not_found", status: "not_found", written: false });
      expect(store.templates).toEqual([]);
    },
  },
  list_recent_changes: {
    args: {},
    verify: ({ output }) => { expect(JSON.parse(output).cambios).toEqual([]); },
  },
  undo_change: {
    args: { change_id: "change_missing" },
    verify: ({ output, store }) => {
      expect(JSON.parse(output)).toMatchObject({ error: "not_found", status: "not_found", written: false });
      expect(store.measurements).toHaveLength(1);
    },
  },
  create_feature_issue: {
    args: { title: "Mejorar el historial", summary: "Permitir filtrar el historial de entrenamiento por fecha." },
    verify: ({ output, submittedDrafts }) => {
      expect(output.length).toBeGreaterThan(0);
      expect(submittedDrafts).toEqual([expect.objectContaining({ title: "Mejorar el historial" })]);
    },
  },
};

describe("contrato del despachador", () => {
  it("guardar un dato le dice a la memoria de qué mensaje salió, sin pedírselo al modelo (GYM-269)", async () => {
    const savePersonalData = vi.fn(async () => {});
    const execute = createDetailedAgentToolExecutor(createDependencies({ savePersonalData }));
    const personal_data = JSON.stringify([{ key: "Objetivo", description: "d", value: "Fuerza", kind: "stable" }]);
    await execute("save_personal_data", { personal_data }, { threadId: "hilo-1", sourceMessageId: "msg-1" });
    expect(savePersonalData).toHaveBeenLastCalledWith(
      [{ key: "Objetivo", description: "d", value: "Fuerza", kind: "stable", supersede: true }],
      undefined,
      expect.anything(),
      { threadId: "hilo-1", messageId: "msg-1" },
    );
    // Sin conversación no hay enlace posible.
    await execute("save_personal_data", { personal_data }, { sourceMessageId: "msg-1" });
    expect(savePersonalData.mock.lastCall).toHaveLength(1);
  });
  it("no convierte JSON ilegible de memoria en un borrado confirmado", async () => {
    const savePersonalData = vi.fn(async () => {});
    const execute = createDetailedAgentToolExecutor(createDependencies({ savePersonalData }));
    for (const personal_data of ["{broken", "null", "{}", '"texto"', "[]", '[{"value":"sin nombre"}]']) {
      const outcome = await execute("save_personal_data", { personal_data });
      expect(outcome).toMatchObject({ isError: true, status: "no_effect" });
      expect(JSON.parse(outcome.output)).toMatchObject({ error: "invalid_personal_data", recoverable: true });
    }
    expect(savePersonalData).not.toHaveBeenCalled();
  });
  it("borrar un dato que no existe no tiene efecto, y un fallo al guardar queda sin confirmar", async () => {
    const missing = await createDetailedAgentToolExecutor(createDependencies({
      deletePersonalData: async () => "missing",
    }))("delete_personal_data", { key: "Edad" });
    expect(missing).toMatchObject({ isError: true, status: "no_effect" });
    expect(JSON.parse(missing.output)).toMatchObject({ error: "not_found", recoverable: true });

    const broken = await createDetailedAgentToolExecutor(createDependencies({
      deletePersonalData: async () => { throw new Error("disco lleno"); },
    }))("delete_personal_data", { key: "Edad" });
    expect(broken.status).toBe("indeterminate");
    expect(broken.output).not.toContain("correctamente");
  });
  it("rechaza argumentos inválidos antes de lecturas, escrituras o efectos externos", async () => {
    const dependencies = createDependencies({
      loadPersonalData: vi.fn(async () => []),
      loadMeasurements: vi.fn(async () => []),
      savePersonalData: vi.fn(async () => {}),
      submitFeedbackIssue: vi.fn(async () => ({ status: "canceled" as const })),
      createId: vi.fn((prefix) => `${prefix}_test`),
    });
    const commitStore = vi.fn(async () => {});
    const resolveExerciseCatalogIds = vi.fn(async () => []);
    const markEffectCommitted = vi.fn();
    const execute = createDetailedAgentToolExecutor(dependencies);
    const assertRejected = async (name: string, args: unknown) => {
      const result = await execute(name, args as Record<string, unknown>, {
        commitStore, resolveExerciseCatalogIds, markEffectCommitted,
      });
      expect(result.status).toBe("no_effect");
      expect(JSON.parse(result.output)).toMatchObject({
        error: "invalid_tool_arguments", issues: expect.any(Array),
      });
    };
    for (const tool of AGENT_TOOL_DEFINITIONS) {
      await assertRejected(tool.name, null);
      for (const field of tool.inputSchema.required ?? []) {
        const args = { ...dispatchScenarios[tool.name].args };
        delete args[field];
        await assertRejected(tool.name, args);
      }
    }
    await fc.assert(fc.asyncProperty(
      fc.constantFrom(...AGENT_TOOL_DEFINITIONS), fc.anything(), async (tool, args) => {
        if (!validateToolInput(tool.inputSchema, args).valid) await assertRejected(tool.name, args);
      },
    ), { numRuns: 500, seed: 400040 });
    for (const dependency of [dependencies.loadPersonalData, dependencies.loadMeasurements,
      dependencies.savePersonalData, dependencies.submitFeedbackIssue, dependencies.createId]) {
      expect(dependency).not.toHaveBeenCalled();
    }
    expect(commitStore).not.toHaveBeenCalled();
    expect(resolveExerciseCatalogIds).not.toHaveBeenCalled();
    expect(markEffectCommitted).not.toHaveBeenCalled();
  });

  it("cubre todas las tools declaradas con llamadas válidas y rutas estables", async () => {
    expect(Object.keys(dispatchScenarios).sort()).toEqual([...AGENT_TOOL_NAMES].sort());
    for (const [name, scenario] of Object.entries(dispatchScenarios)) {
      const definition = AGENT_TOOL_DEFINITIONS.find((tool) => tool.name === name);
      expect(definition, name).toBeDefined();
      expect(validateToolInput(definition!.inputSchema, scenario.args), name).toEqual({ valid: true, errors: [] });
      const first = await runDispatchScenario(name, scenario.args);
      const repeated = await runDispatchScenario(name, scenario.args);
      expect(first.output, name).toBeTypeOf("string");
      expect(repeated.output, name).toBe(first.output);
      scenario.verify(first);
    }
  });

  it("rechaza cualquier nombre no declarado, incluidos los heredados del objeto", async () => {
    const savePersonalData = vi.fn(async () => {});
    const submitFeedbackIssue = vi.fn(async () => ({ status: "canceled" as const }));
    const execute = createDetailedAgentToolExecutor(createDependencies({
      savePersonalData,
      submitFeedbackIssue,
    }));
    const assertUnknown = async (name: string) => {
      const result = await execute(name, {});
      expect(result, name).toMatchObject({ isError: true, status: "no_effect" });
      expect(JSON.parse(result.output).error).toBe("unknown_tool");
    };

    for (const name of ["unknown_tool", "constructor", "toString", "__proto__"]) {
      await assertUnknown(name);
    }
    await fc.assert(fc.asyncProperty(
      fc.string().filter((name) => !AGENT_TOOL_NAMES.includes(name)),
      assertUnknown,
    ), { numRuns: 100 });
    expect(savePersonalData).not.toHaveBeenCalled();
    expect(submitFeedbackIssue).not.toHaveBeenCalled();
  });
});

describe("ejecutor de tools", () => {
  it("despacha una búsqueda pura con filtros y ordenación", async () => {
    const execute = createAgentToolExecutor(createDependencies());
    const result = await execute("search_foods", {
      min_protein: 2,
      sort_by: "protein_desc",
    }, { foodsRepo: foods });
    const parsed = JSON.parse(result) as { results: Array<{ item_id: string; proteina_por_100g: number }> };
    expect(parsed.results.map((food) => food.item_id)).toEqual(["chicken", "rice"]);
    expect(parsed.results[0].proteina_por_100g).toBe(31);
  });

  it("ignora los máximos a cero que OpenAI envía para filtros no solicitados", async () => {
    const execute = createAgentToolExecutor(createDependencies());
    const result = await execute("search_foods", {
      query: "arroz blanco",
      category: "",
      source: "",
      min_calories: 0,
      max_calories: 0,
      min_protein: 0,
      max_protein: 0,
      min_carbs: 0,
      max_carbs: 0,
      min_fat: 0,
      max_fat: 0,
      sort_by: "",
    }, { foodsRepo: foods });
    const parsed = JSON.parse(result) as { results: Array<{ item_id: string }> };
    expect(parsed.results.map((food) => food.item_id)).toEqual(["rice"]);
  });

  it("expone disponibilidad, fecha, fuentes y referencias en ambas búsquedas", async () => {
    const execute = createAgentToolExecutor(createDependencies());
    for (const availability of ["fresh", "cached", "partial", "unavailable"] as const) {
      const sourceAvailability = availability === "partial" ? "cached" : availability;
      const foodMetadata: CatalogSearchAvailability = {
        availability,
        fetchedAt: "2026-09-03T10:00:00.000Z",
        sources: [{
          sourceId: "gymnasia_foods",
          label: "Alimentos",
          availability: sourceAvailability,
          fetchedAt: "2026-09-03T10:00:00.000Z",
          refreshing: false,
          cachePersisted: true,
          warning: availability === "unavailable" ? "remote_failed" : null,
        }],
        warnings: availability === "unavailable" ? ["Alimentos: no disponible."] : [],
      };
      const exerciseMetadata: CatalogSearchAvailability = {
        ...foodMetadata,
        sources: foodMetadata.sources.map((source) => ({
          ...source,
          sourceId: "gymnasia_exercises",
          label: "Ejercicios",
        })),
      };
      const foodOutput = JSON.parse(await execute("search_foods", {}, {
        foodsRepo: foods,
        foodCatalogAvailability: foodMetadata,
      }));
      const exerciseOutput = JSON.parse(await execute("search_exercises", {}, {
        exercisesRepo: exercises,
        exerciseCatalogAvailability: exerciseMetadata,
      }));
      expect(foodOutput).toMatchObject({
        availability,
        fetched_at: "2026-09-03T10:00:00.000Z",
        sources: [{ source_id: "gymnasia_foods" }],
      });
      expect(foodOutput.results[0]).toMatchObject({ source_id: "gymnasia_foods", item_id: "rice" });
      expect(exerciseOutput).toMatchObject({
        availability,
        sources: [{ source_id: "gymnasia_exercises" }],
        results: [{ source_id: "gymnasia_exercises", item_id: "sentadilla" }],
      });
    }
  });

  it("mantiene respuestas controladas para tools y JSON desconocidos", async () => {
    const execute = createAgentToolExecutor(createDependencies());
    expect(JSON.parse(await execute("unknown_tool", {}))).toMatchObject({ is_error: true, error: "unknown_tool" });
    const output = await execute("write_measurement", {
      date: "2026-04-11",
      data: "{json roto",
    });
    expect(JSON.parse(output)).toMatchObject({
      error: "invalid_tool_arguments", issues: ['El campo "data" debe ser de tipo object.'],
    });
  });

  it("busca y resuelve ejercicios mediante el catálogo paginado", async () => {
    const execute = createAgentToolExecutor(createDependencies());
    const searchExerciseCatalog = vi.fn(async () => exercises);
    const searchOutput = JSON.parse(await execute("search_exercises", { query: "sentadilla" }, {
      searchExerciseCatalog,
      getExerciseCatalogAvailability: () => ({
        availability: "fresh",
        fetchedAt: "2026-09-10T10:00:00.000Z",
        sources: [],
        warnings: [],
      }),
    }));
    expect(searchExerciseCatalog).toHaveBeenCalledWith(expect.objectContaining({ query: "sentadilla" }));
    expect(searchOutput).toMatchObject({
      availability: "fresh",
      results: [{ item_id: "sentadilla" }],
    });

    let store = createEmptyStore();
    const resolveExerciseCatalogIds = vi.fn(async () => exercises);
    const routineOutput = JSON.parse(await execute("create_routine", {
      data: {
        name: "Pierna paginada",
        category: "strength",
        icon: "activity",
        exercises: [{
          kind: "catalog",
          source_id: "gymnasia_exercises",
          item_id: "sentadilla",
          series: [{ type: "normal", reps: 8 }],
        }],
      },
    }, {
      exercisesRepo: [],
      resolveExerciseCatalogIds,
      commitStore: async (updater) => { store = updater(store); },
    }));
    expect(resolveExerciseCatalogIds).toHaveBeenCalledWith(["sentadilla"]);
    expect(routineOutput.status).toBe("created");
    expect(store.templates[0].exercises[0].catalog_link).toMatchObject({ status: "linked" });
  });

  it("crea y completa la medición del día con entrada estructurada sin borrar lo omitido", async () => {
    let store = createEmptyStore();
    const commitStore = vi.fn(async (updater: (previous: ToolStore) => ToolStore) => {
      store = updater(store);
    });
    const execute = createAgentToolExecutor(createDependencies({
      loadMeasurements: async () => store.measurements,
    }));

    await expect(execute("write_measurement", {
      date: "2024-04-11",
      data: { weight_kg: 75.555, waist_cm: 82 },
    }, { commitStore })).resolves.toContain("guardadas correctamente");
    const id = store.measurements[0].id;
    expect(store.measurements[0]).toMatchObject({
      measured_on: "2024-04-11",
      weight_kg: 75.56,
      waist_cm: 82,
      body_fat_pct: null,
    });

    await expect(execute("write_measurement", {
      date: "2024-04-11",
      data: { body_fat_pct: 18.5 },
    }, { commitStore })).resolves.toContain("actualizadas correctamente");
    expect(store.measurements).toHaveLength(1);
    expect(store.measurements[0]).toMatchObject({
      id,
      weight_kg: 75.56,
      waist_cm: 82,
      body_fat_pct: 18.5,
    });

    expect(JSON.parse(await execute("read_measurement", { date: "2024-04-11" }))).toMatchObject({
      measured_on: "2024-04-11",
      weight_kg: 75.56,
      body_fat_pct: 18.5,
    });
  });

  it("regresión: las medidas usan el reloj del contexto para decidir qué es futuro (GYM-268)", async () => {
    // Sin esto, el 31 de diciembre se rechazaba como futuro si el reloj del
    // contexto decía 1 de enero pero el del sistema seguía en diciembre.
    let store = createEmptyStore();
    const commitStore = async (updater: (previous: ToolStore) => ToolStore) => {
      store = updater(store);
    };
    const execute = createAgentToolExecutor(createDependencies({ loadMeasurements: async () => store.measurements }));
    const now = () => new Date(2099, 0, 1, 12).getTime();
    await expect(execute("write_measurement", { date: "2098-12-31", data: { weight_kg: 80 } }, { commitStore, now }))
      .resolves.toContain("guardadas correctamente");
    expect(JSON.parse(await execute("read_measurement", { date: "2098-12-31" }, { now })))
      .toMatchObject({ measured_on: "2098-12-31", weight_kg: 80 });
    const future = JSON.parse(await execute("write_measurement", { date: "2099-01-02", data: { weight_kg: 80 } }, { commitStore, now }));
    expect(JSON.stringify(future)).toContain("futuro");
  });

  it("rechaza el JSON textual y permite corregirlo sin perder la medición existente", async () => {
    let store: ToolStore = {
      ...createEmptyStore(),
      measurements: [{ ...createMeasurement("existing", "2024-04-11", 75), waist_cm: 82 }],
    };
    const execute = createAgentToolExecutor(createDependencies());
    const context = {
      commitStore: async (updater: (previous: ToolStore) => ToolStore) => {
        store = updater(store);
      },
    };
    const invalid = await execute("write_measurement", {
      date: "2024-04-11",
      data: '{"body_fat_pct":"18,5"}',
      clear_fields: ["weight_kg"],
    }, context);
    expect(JSON.parse(invalid).error).toBe("invalid_tool_arguments");
    expect(store.measurements[0]).toMatchObject({ weight_kg: 75, body_fat_pct: null });
    await expect(execute("write_measurement", {
      date: "2024-04-11", data: { body_fat_pct: 18.5 }, clear_fields: ["weight_kg"],
    }, context)).resolves.toContain("actualizadas correctamente");
    expect(store.measurements[0]).toMatchObject({
      id: "existing",
      weight_kg: null,
      waist_cm: 82,
      body_fat_pct: 18.5,
    });
  });

  it("rechaza valores inválidos y fechas duplicadas heredadas sin persistir", async () => {
    let store: ToolStore = {
      ...createEmptyStore(),
      measurements: [
        createMeasurement("a", "2024-04-11", 75),
        createMeasurement("b", "2024-04-11", 76),
      ],
    };
    const commitStore = vi.fn(async (updater: (previous: ToolStore) => ToolStore) => {
      store = updater(store);
    });
    const execute = createAgentToolExecutor(createDependencies({
      loadMeasurements: async () => store.measurements,
    }));

    await expect(execute("write_measurement", {
      date: "2024-04-11",
      data: { body_fat_pct: 101 },
    }, { commitStore })).resolves.toContain("debe ser 100 o menor");
    expect(commitStore).not.toHaveBeenCalled();

    await expect(execute("write_measurement", {
      date: "2024-04-11",
      data: { waist_cm: 80 },
    }, { commitStore })).resolves.toContain("Hay varias mediciones");
    expect(store.measurements).toHaveLength(2);
    await expect(execute("read_measurement", { date: "2024-04-11" })).resolves.toContain(
      "Hay varias mediciones",
    );
  });

  it("no confirma ni muestra éxito si falla la persistencia de una medición", async () => {
    const execute = createDetailedAgentToolExecutor(createDependencies());
    const result = await execute("write_measurement", {
      date: "2024-04-11",
      data: { weight_kg: 75 },
    }, {
      commitStore: async () => {
        throw new Error("storage unavailable");
      },
    });
    expect(result.status).toBe("indeterminate");
    expect(result.output).not.toContain("correctamente");
  });

  it("inyecta almacenamiento y efectos externos para poder probarlos sin Expo", async () => {
    const savePersonalData = vi.fn(async () => {});
    const execute = createAgentToolExecutor(createDependencies({ savePersonalData }));
    const serialized = JSON.stringify([
      { key: "Objetivo", description: "Meta", value: "Ganar músculo", kind: "stable" },
    ]);
    await expect(execute("save_personal_data", { personal_data: serialized })).resolves.toBe(
      "Datos personales guardados correctamente. Los demás datos se conservan.",
    );
    expect(savePersonalData).toHaveBeenCalledWith([
      { key: "Objetivo", description: "Meta", value: "Ganar músculo", kind: "stable", supersede: true },
    ]);
  });

  it("guarda un alimento válido aunque todos sus valores nutricionales sean cero", async () => {
    let store = createEmptyStore();
    const commitStore = vi.fn(async (updater: (previous: ToolStore) => ToolStore) => {
      store = updater(store);
    });
    const execute = createAgentToolExecutor(createDependencies());
    const result = await execute("add_meal_food", {
      date: "2026-04-11",
      meal: "Desayuno",
      data: JSON.stringify({
        name: "Agua",
        grams: 0,
        calories_kcal: 0,
        protein_g: 0,
        carbs_g: 0,
        fat_g: 0,
      }),
    }, { commitStore });

    expect(result).toContain('Alimento "Agua"');
    expect(commitStore).toHaveBeenCalledOnce();
    expect(store.dietByDate["2026-04-11"].meals[0]).toEqual(expect.objectContaining({
      title: "Desayuno",
      items: [expect.objectContaining({ title: "Agua", calories_kcal: 0 })],
    }));
  });

  it("guarda una selección por referencia y calcula la instantánea para sus gramos", async () => {
    let store = createEmptyStore();
    const execute = createAgentToolExecutor(createDependencies());
    await execute("add_meal_food", {
      date: "2026-09-03",
      meal: "Comida",
      data: JSON.stringify({
        kind: "catalog",
        source_id: "gymnasia_foods",
        item_id: "rice",
        grams: 150,
      }),
    }, {
      foodsRepo: foods,
      commitStore: async (updater) => { store = updater(store); },
    });

    expect(store.dietByDate["2026-09-03"].meals[0].items[0]).toEqual(expect.objectContaining({
      title: "Arroz blanco",
      grams: 150,
      calories_kcal: 195,
      catalog_link: expect.objectContaining({
        status: "linked",
        ref: { schemaVersion: 1, sourceId: "gymnasia_foods", itemId: "rice" },
      }),
    }));
  });

  it("devuelve candidatos y no escribe ante un nombre de alimento ambiguo", async () => {
    const duplicate = { ...foods[0], id: "rice-product", sourceId: "gymnasia_products" as const, source: "producto_comercial" as const };
    const setStore = vi.fn();
    const execute = createAgentToolExecutor(createDependencies());
    const output = await execute("add_meal_food", {
      date: "2026-09-03",
      meal: "Comida",
      data: JSON.stringify({ name: "Arroz blanco", grams: 100, calories_kcal: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3 }),
    }, { foodsRepo: [...foods, duplicate], setStore });
    expect(JSON.parse(output)).toMatchObject({ status: "ambiguous", written: false });
    expect(setStore).not.toHaveBeenCalled();
  });

  it("crea rutinas por referencia y no guarda parcialmente si una referencia falla", async () => {
    const execute = createAgentToolExecutor(createDependencies());
    const setStore = vi.fn();
    const failed = await execute("create_routine", {
      data: {
        name: "Pierna",
        category: "strength",
        icon: "activity",
        exercises: [
          {
            kind: "catalog",
            source_id: "gymnasia_exercises",
            item_id: "sentadilla",
            series: [{ type: "normal", reps: 8 }],
          },
          {
            kind: "catalog",
            source_id: "gymnasia_exercises",
            item_id: "ausente",
            series: [{ type: "normal", reps: 10 }],
          },
        ],
      },
    }, { exercisesRepo: exercises, setStore });
    expect(JSON.parse(failed)).toMatchObject({
      status: "invalid_input",
      written: false,
      issues: [expect.objectContaining({ code: "catalog_not_found" })],
    });
    expect(setStore).not.toHaveBeenCalled();

    let store = createEmptyStore();
    const created = await execute("create_routine", {
      data: {
        name: "Pierna",
        category: "strength",
        icon: "activity",
        exercises: [{
          kind: "catalog",
          source_id: "gymnasia_exercises",
          item_id: "sentadilla",
          series: [{ type: "normal", reps: 10, weight_kg: 60, rest_seconds: 90 }],
        }],
      },
    }, {
      exercisesRepo: exercises,
      commitStore: async (updater) => { store = updater(store); },
    });
    expect(JSON.parse(created)).toMatchObject({
      status: "created",
      written: true,
      exercise_count: 1,
      execution_unit_count: 1,
    });
    expect(store.templates[0].exercises[0].catalog_link).toEqual(expect.objectContaining({ status: "linked" }));
    expect(store.templates[0].exercises[0].sets).toEqual([10]);
  });

  it("devuelve todas las incidencias de una rutina inválida sin mutar ni confirmar efectos", async () => {
    const createId = vi.fn((prefix: string) => `${prefix}_test`);
    const commitStore = vi.fn(async (updater: (previous: ToolStore) => ToolStore) => {
      updater(createEmptyStore());
    });
    const markEffectCommitted = vi.fn();
    const execute = createDetailedAgentToolExecutor(createDependencies({ createId }));
    const result = await execute("create_routine", {
      data: {
        name: "Pierna",
        category: "strength",
        icon: "activity",
        exercises: [{
          kind: "custom",
          name: "Sentadilla",
          series: [{ type: "tempo", reps: 0, weight_kg: -1 }],
        }],
      },
    }, { commitStore, markEffectCommitted });

    expect(result.status).toBe("no_effect");
    const output = JSON.parse(result.output);
    expect(output).toMatchObject({ error: "invalid_tool_arguments" });
    expect(output.issues).toEqual([
      'El campo "data.exercises[0].series[0].reps" debe ser 1 o mayor.',
      'El campo "data.exercises[0].series[0].weight_kg" debe ser 0 o mayor.',
    ]);
    expect(commitStore).not.toHaveBeenCalled();
    expect(markEffectCommitted).not.toHaveBeenCalled();
    expect(createId).not.toHaveBeenCalled();
  });

  it("no escribe ni crea ids cuando un nutriente es inválido", async () => {
    const setStore = vi.fn();
    const createId = vi.fn((prefix: string) => `${prefix}_test`);
    const execute = createAgentToolExecutor(createDependencies({ createId }));
    const result = await execute("add_meal_food", {
      date: "2026-04-11",
      meal: "Cena",
      data: JSON.stringify({
        name: "Cena imposible",
        grams: 100,
        calories_kcal: -20,
        protein_g: 10,
        carbs_g: 5,
        fat_g: 2,
      }),
    }, { setStore });

    expect(result).toContain("No se añadió el alimento");
    expect(result).toContain("Las calorías deben ser 0 o más");
    expect(setStore).not.toHaveBeenCalled();
    expect(createId).not.toHaveBeenCalled();
  });

  it("rechaza categorías arbitrarias sin alterar la dieta", async () => {
    const setStore = vi.fn();
    const execute = createAgentToolExecutor(createDependencies());
    const result = await execute("add_meal_food", {
      date: "2026-04-11",
      meal: "Picoteo nocturno",
      data: JSON.stringify({
        name: "Yogur",
        grams: 125,
        calories_kcal: 80,
        protein_g: 5,
        carbs_g: 8,
        fat_g: 3,
      }),
    }, { setStore });

    expect(JSON.parse(result).issues[0]).toContain('El campo "meal" debe ser uno de estos valores');
    expect(setStore).not.toHaveBeenCalled();
  });

  it("pide corregir una categoría que no coincide con el enum y permite volver a leer", async () => {
    const store = createEmptyStore();
    store.dietByDate["2026-04-11"] = {
      day_date: "2026-04-11",
      meals: [{
        id: "meal_test",
        title: "Desayuno",
        items: [{
          id: "food_test",
          title: "Agua",
          grams: 0,
          calories_kcal: 0,
          protein_g: 0,
          carbs_g: 0,
          fat_g: 0,
        }],
      }],
    };
    const execute = createAgentToolExecutor(createDependencies());
    const result = await execute("read_meal_foods", {
      date: "2026-04-11",
      meal: "  desayuno ",
    }, { store });

    expect(JSON.parse(result).error).toBe("invalid_tool_arguments");
    expect(JSON.parse(await execute("read_meal_foods", {
      date: "2026-04-11", meal: "Desayuno",
    }, { store }))).toEqual([expect.objectContaining({ nombre: "Agua" })]);
  });

  it("confirma el efecto solo después de persistir y usa ids estables", async () => {
    const execute = createDetailedAgentToolExecutor(createDependencies());
    let store: ToolStore = {
      templates: [],
      dietByDate: {},
      measurements: [],
    };
    const context = {
      operationId: "a".repeat(64),
      store,
      commitStore: async (updater: (previous: ToolStore) => ToolStore) => {
        store = updater(store);
      },
    };
    const args = {
      date: "2026-09-01",
      meal: "Comida",
      data: JSON.stringify({
        name: "Arroz blanco",
        grams: 150,
        calories_kcal: 195,
        protein_g: 4.1,
        carbs_g: 43.4,
        fat_g: 0.4,
      }),
    };

    await expect(execute("add_meal_food", args, context)).resolves.toMatchObject({
      status: "committed",
    });
    await expect(execute("add_meal_food", args, context)).resolves.toMatchObject({
      status: "committed",
    });

    expect(store.dietByDate["2026-09-01"].meals[0].items).toHaveLength(1);
    expect(store.dietByDate["2026-09-01"].meals[0].items[0].id).toBe(
      `food_op_${"a".repeat(24)}`,
    );
    expect(store.toolOperationReceipts).toEqual([
      expect.objectContaining({
        operationId: "a".repeat(64),
        toolName: "add_meal_food",
      }),
    ]);
  });

  it("no confirma una escritura si la persistencia falla", async () => {
    const execute = createDetailedAgentToolExecutor(createDependencies());
    const result = await execute("create_routine", {
      data: {
        name: "Pierna",
        category: "strength",
        icon: "activity",
        exercises: [{
          kind: "custom",
          name: "Sentadilla",
          series: [{ type: "normal", reps: 10, weight_kg: 60, rest_seconds: 90 }],
        }],
      },
    }, {
      operationId: "b".repeat(64),
      commitStore: async () => {
        throw new Error("storage unavailable");
      },
    });

    expect(result.status).toBe("indeterminate");
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.output)).toMatchObject({ recoverable: false, recovery: "stop_turn" });
    expect(result.output).toContain("No se puede confirmar");
  });

  it("solo confirma la incidencia cuando el backend devuelve una issue verificada", async () => {
    const unavailable = createDetailedAgentToolExecutor(createDependencies({
      submitFeedbackIssue: async () => ({ status: "unavailable", reason: "disabled" }),
    }));
    const created = createDetailedAgentToolExecutor(createDependencies({
      submitFeedbackIssue: async () => ({
        status: "created",
        issueNumber: 42,
        issueUrl: "https://example.test/42",
        deduplicated: false,
      }),
    }));
    const ambiguous = createDetailedAgentToolExecutor(createDependencies({
      submitFeedbackIssue: async () => ({ status: "error", reason: "operation_pending" }),
    }));
    const args = { title: "Mejora", summary: "Añadir una mejora solicitada." };

    await expect(unavailable("create_feature_issue", args)).resolves.toMatchObject({
      status: "no_effect",
    });
    await expect(created("create_feature_issue", args)).resolves.toMatchObject({
      status: "committed",
    });
    await expect(ambiguous("create_feature_issue", args)).resolves.toMatchObject({
      status: "indeterminate",
    });
  });
});

describe("lecturas por periodo (GYM-270)", () => {
  const execute = createDetailedAgentToolExecutor(createDependencies());

  it("rechaza un periodo demasiado largo con un error recuperable que explica cómo acotarlo", async () => {
    for (const [name, args, max] of [
      ["read_diet_period", { from: "2026-01-01", to: "2026-12-31" }, 92],
      ["read_diet_period", { from: "2026-11-01", to: "2026-11-30", include_foods: true }, 14],
      ["read_measurements_period", { from: "2024-01-01", to: "2026-01-01" }, 366],
      ["read_workout_history", { from: "2024-01-01", to: "2026-01-01" }, 366],
    ] as const) {
      const outcome = await execute(name, args, { store: createEmptyStore() });
      expect(outcome).toMatchObject({ isError: true, status: "no_effect" });
      expect(JSON.parse(outcome.output)).toMatchObject({
        kind: "tool_error",
        error: "period_too_long",
        recovery: "correct_arguments",
        recoverable: true,
        max_days: max,
      });
    }
  });

  it("rechaza periodos invertidos y tipos incorrectos antes de leer nada", async () => {
    const loadMeasurements = vi.fn(async () => []);
    const guarded = createDetailedAgentToolExecutor(createDependencies({ loadMeasurements }));
    const inverted = await guarded("read_measurements_period", { from: "2026-11-30", to: "2026-11-01" });
    expect(JSON.parse(inverted.output)).toMatchObject({ error: "invalid_period" });
    const badType = await guarded("read_diet_period", { from: "2026-11-01", to: "2026-11-02", include_foods: "sí" }, { store: createEmptyStore() });
    expect(JSON.parse(badType.output)).toMatchObject({ error: "invalid_tool_arguments" });
    expect(loadMeasurements).not.toHaveBeenCalled();
  });

  it("lee el historial de entrenamientos realizados del almacén", async () => {
    const store: ToolStore = {
      ...createEmptyStore(),
      workoutHistory: [{
        id: "s1",
        template_id: "tpl",
        template_name: "Torso",
        finished_at: new Date(2026, 10, 12, 18, 0).toISOString(),
        elapsed_seconds: 2700,
        completion_status: "completed",
        summary_schema_version: 2,
        calculation_version: 2,
        can_recalculate: false,
        prescription_snapshot: null,
        completed_effort_count: 10,
        total_effort_count: 10,
        effort_breakdown: null,
        estimated_calories: 250,
        total_volume_kg: 3500,
        total_reps: 80,
      } as NonNullable<ToolStore["workoutHistory"]>[number]],
    };
    const outcome = await execute("read_workout_history", { from: "2026-11-01", to: "2026-11-30" }, { store });
    expect(JSON.parse(outcome.output)).toMatchObject({
      sesiones: [{ fecha: "2026-11-12", rutina: "Torso", duracion_minutos: 45 }],
      resumen: { sesiones: 1, dias_con_entrenamiento: 1, volumen_total_kg: 3500 },
    });
  });

  it("read_workout_history valida el filtro por ejercicio y el tope del detalle completo (GYM-278)", async () => {
    const store = createEmptyStore();
    const year = { from: "2026-01-01", to: "2026-12-31" };
    const badType = await execute("read_workout_history", { ...year, exercise: 5 }, { store });
    expect(JSON.parse(badType.output)).toMatchObject({ error: "invalid_tool_arguments" });
    const tooLong = await execute("read_workout_history", { ...year, include_exercises: true }, { store });
    expect(JSON.parse(tooLong.output)).toMatchObject({ error: "period_too_long", recovery: "correct_arguments", max_days: 31 });
    // Filtrar por ejercicio admite el año entero aunque se pida también el detalle.
    const filtered = await execute("read_workout_history", { ...year, exercise: "press banca", include_exercises: true }, { store });
    expect(JSON.parse(filtered.output)).toMatchObject({ ejercicio_buscado: "press banca", ejercicios: [] });
    // Un filtro vacío equivale a no filtrar.
    const plain = await execute("read_workout_history", { ...year, exercise: " " }, { store });
    expect(plain.output).toBe((await execute("read_workout_history", year, { store })).output);
  });

  it("no inventa datos si no hay almacén", async () => {
    const outcome = await execute("read_diet_period", { from: "2026-11-01", to: "2026-11-02" });
    expect(JSON.parse(outcome.output)).toMatchObject({ error: "storage_unavailable", recovery: "stop_turn" });
  });
});
