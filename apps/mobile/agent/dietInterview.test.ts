import { readFileSync } from "node:fs";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createDefaultDietSettings, type DietSettings } from "../diet/model";
import { classifyHealthSafetyText } from "./healthSafety";
import { blockedByHealthSafety } from "./healthSafetyToolGate";
import { assessDiet, dietInterviewStatus, loadDietInterviewContext } from "./dietInterview";
import { applyPersonalDataUpsert, applyProfileResolutions, plainPersonalDataFields } from "./personalData";
import { createPersonalDataRepository } from "./personalDataRepository";
import type { ProfileDatumId } from "./profileDatum";
import { createAnthropicStreamParser, createGoogleStreamParser, createOpenAIStreamParser } from "./providerStreamParsers";
import { runAnthropicToolLoop, runGoogleToolLoop, runOpenAIToolLoop } from "./providerToolLoop";
import { createDetailedAgentToolExecutor, type ToolMeasurement, type ToolStore } from "./toolExecutor";
import { TRAINING_DATUM_IDS } from "./trainingInterview";
import { MINIMUM_DATA } from "./userProfile";

const NOW = Date.UTC(2026, 11, 31, 10);
const DAY = 86_400_000;
const DIET_MEMORY = MINIMUM_DATA.diet.filter((id) => id !== "diet_goal");
const HEALTH = ["pregnancy_breastfeeding", "medical_conditions", "medication", "eating_disorder_history"] as const;

/** El ejecutor y el repositorio de memoria reales, sobre almacenes en variables. */
function harness(settings: Partial<DietSettings> = {}, initial: string | null = null) {
  let raw = initial;
  let now = NOW;
  let operation = 0;
  let store: ToolStore = {
    templates: [], dietByDate: {}, measurements: [], dietSettings: { ...createDefaultDietSettings(), ...settings },
  };
  const open = () => createPersonalDataRepository({
    read: async () => raw,
    write: async (next) => { raw = next; },
    original: { read: async () => null, write: async () => {}, remove: async () => {} },
  });
  let repository = open();
  const sources = async () => {
    const current = await repository.read();
    return {
      memory: plainPersonalDataFields(current.fields), resolutions: current.profileResolutions,
      dietSettings: store.dietSettings as DietSettings, measurements: store.measurements,
    };
  };
  const execute = createDetailedAgentToolExecutor({
    loadPersonalData: async () => (await sources()).memory,
    savePersonalData: async (patches, operationId, undo) => repository.update((current) => applyPersonalDataUpsert(
      current, patches, { operationId, now, update: undo ? { mode: "record", ...undo } : { mode: "keep" } },
    )),
    loadProfileSources: sources,
    saveProfileResolutions: async (ids, status, operationId) => repository.update(
      (current) => applyProfileResolutions(current, ids, status, { operationId, now }),
    ),
    loadMeasurements: async () => store.measurements,
    createId: (prefix) => `${prefix}_${operation}`,
    getExerciseImageUrl: () => "",
    submitFeedbackIssue: async () => ({ status: "canceled" as const }),
  });
  const run = (name: string, args: Record<string, unknown>, userText = "") => execute(name, args, {
    store, commitStore: async (update) => { store = update(store); },
    threadId: "t", sourceMessageId: "m", sourceMessageText: userText, operationId: `op_${++operation}`, now: () => now,
  });
  return {
    run,
    save: (datum: string, value: string) => run("save_personal_data", {
      personal_data: JSON.stringify([{ key: `dato ${datum}`, description: "d", value, kind: "stable", profile_datum: datum }]),
    }),
    answer: (data: readonly ProfileDatumId[], status: string, quote: string) => run(
      "answer_profile_question", { data, status, user_quote: quote }, quote,
    ),
    goal: (goal: string, quote: string, userText = quote) => run("set_diet_goal", { goal, user_quote: quote }, userText),
    interview: async () => assessDiet(await sources(), new Date(now)),
    status: async () => dietInterviewStatus(assessDiet(await sources(), new Date(now))),
    context: () => loadDietInterviewContext(sources, new Date(now)),
    restart: () => { repository = open(); },
    advance: (days: number) => { now += days * DAY; },
    get store() { return store; },
    get settings() { return store.dietSettings as DietSettings; },
  };
}

const ids = (value: unknown) => (value as Array<{ dato: string }> | undefined)?.map(({ dato }) => dato) ?? [];

describe("entrevista de dieta: recorrido", () => {
  it("sin datos pregunta por el objetivo, que de fábrica no lo ha elegido nadie", async () => {
    const status = await harness().status();
    expect(status).toMatchObject({ estado: "faltan_respuestas", siguiente: "diet_goal" });
    expect(ids(status.preguntar_si_sigue_igual)).toEqual(["diet_goal"]);
    expect(ids(status.sin_respuesta)).toEqual(DIET_MEMORY);
  });

  it("decir que quiere perder grasa cambia el ajuste y activa las preguntas de salud", async () => {
    const h = harness({ daily_calories: "2400" });
    const result = await h.goal("cut", "Quiero perder grasa");
    expect(result.status).toBe("committed");
    expect(result.output).toContain("definición");
    expect(result.output).toContain("revise en Ajustes → Dieta");
    expect(result.output).toContain("eating_disorder_history");
    expect(h.settings).toEqual({ ...createDefaultDietSettings(), daily_calories: "2400", goal: "cut" });
    expect(ids((await h.status()).sin_respuesta)).toEqual([...DIET_MEMORY, ...HEALTH]);
  });

  it("elegir mantenimiento deja de preguntarse aunque sea el valor de fábrica", async () => {
    const h = harness();
    expect((await h.goal("maintain", "Mantenerme")).status).toBe("committed");
    h.restart();
    expect(await h.status()).toMatchObject({ siguiente: "allergies_intolerances" });
    expect((await h.status()).preguntar_si_sigue_igual).toBeUndefined();
  });

  it("no cambia el objetivo sin palabras del usuario", async () => {
    const h = harness();
    const result = await h.goal("cut", "quiero perder grasa", "Hazme una dieta");
    expect(JSON.parse(result.output).error).toBe("invalid_user_quote");
    expect(h.settings.goal).toBe("maintain");
  });

  it("conserva una respuesta parcial al cerrar la app y termina con lo omitido a la vista", async () => {
    const h = harness({ goal: "bulk" });
    expect((await h.save("allergies_intolerances", "Frutos secos")).output).toContain('"siguiente":"diet_type"');
    h.restart();
    const rest = DIET_MEMORY.filter((id) => id !== "allergies_intolerances");
    expect((await h.answer(rest, "omitted", "hazla ya, sin preguntas")).output).toContain('"estado":"listo"');
    h.advance(200);
    const status = await h.status();
    expect(status.siguiente).toBeUndefined();
    expect(ids(status.omitidos)).toEqual(rest);
  });

  it("omitir las alergias obliga a avisar y nunca equivale a no tener", async () => {
    const h = harness({ goal: "bulk" });
    await h.answer(["allergies_intolerances"], "omitted", "Paso");
    const [omitted] = (await h.status()).omitidos as Array<{ dato: string; consecuencia: string }>;
    expect(omitted.dato).toBe("allergies_intolerances");
    expect(omitted.consecuencia).toMatch(/avisa claramente.*no des por hecho que no tiene/);
    await h.save("allergies_intolerances", "Ninguna");
    expect((await h.status()).omitidos).toBeUndefined();
  });

  it("reutiliza lo contestado para la rutina y no mezcla las dos entrevistas", async () => {
    const h = harness({ goal: "cut" });
    await h.save("medication", "Ninguna");
    const training = await h.save("main_goal", "Fuerza");
    expect(training.output).toContain("Datos para rutina");
    expect(training.output).not.toContain("Datos para dieta");
    expect(ids((await h.status()).sin_respuesta)).not.toContain("medication");
    expect(ids((await h.status()).sin_respuesta).some((id) => TRAINING_DATUM_IDS.includes(id as ProfileDatumId))).toBe(false);
  });

  it("apuntar una comida nunca se bloquea por la entrevista", async () => {
    const h = harness();
    const result = await h.run("add_meal_foods", { date: "2026-12-31", meal: "Cena", foods: [
      { kind: "manual", name: "Tortilla", grams: 150, calories_kcal: 230, protein_g: 16, carbs_g: 2, fat_g: 17 },
    ] });
    expect(result.status).toBe("committed");
  });
});

describe("datos corporales, edad y salud", () => {
  it("lo que falta para calcular calorías va aparte y no frena las preguntas", async () => {
    const h = harness({ goal: "bulk" });
    await h.answer(DIET_MEMORY, "omitted", "Paso");
    const status = await h.status();
    expect(status.estado).toBe("listo");
    expect(status.falta_para_calorias).toEqual([
      { dato: "birth_date", que: "edad", donde: "Ajustes → Dieta" },
      { dato: "sex", que: "sexo", donde: "Ajustes → Dieta" },
      { dato: "height", que: "altura", donde: "write_measurement" },
      { dato: "weight", que: "peso actual", donde: "write_measurement" },
      { dato: "activity_level", que: "nivel de actividad", donde: "Ajustes → Dieta" },
    ]);
  });

  it("la edad se pide para perder grasa, pero no se queda como pregunta sin fin", async () => {
    const h = harness({ goal: "cut" });
    await h.answer([...DIET_MEMORY, ...HEALTH], "omitted", "Paso");
    expect(await h.status()).toMatchObject({ estado: "listo", edad: expect.stringContaining("pregúntala") });
    await h.answer(["birth_date"], "omitted", "Prefiero no decirlo");
    expect((await h.status()).edad).toBeUndefined();
    expect(ids((await h.status()).omitidos)).toContain("birth_date");
  });

  it("dice si consta la edad con cualquier objetivo", async () => {
    for (const goal of ["cut", "bulk", "maintain"] as const) {
      expect((await harness({ goal }).status()).edad).toContain("no consta");
      expect((await harness({ goal, birth_date: "1990-05-20" }).status()).edad).toContain("no la preguntes");
    }
  });

  it("solo da por guardado un objetivo que haya elegido el usuario", async () => {
    expect(await harness().status()).not.toHaveProperty("objetivo");
    expect(await harness({ goal: "bulk" }).status()).toHaveProperty("objetivo");
    const chosen = harness();
    await chosen.goal("maintain", "quiero mantenerme");
    expect(await chosen.status()).toHaveProperty("objetivo");
  });

  it("avisa de un menor desde el día en que no ha cumplido 18, sin dar su fecha", async () => {
    const minor = harness({ goal: "cut", birth_date: "2009-01-02" });
    expect((await minor.status()).menor_de_edad).toBe(true);
    expect(await minor.context()).not.toContain("2009");
    expect((await harness({ birth_date: "2008-12-31" }).status()).menor_de_edad).toBeUndefined();
    expect((await harness({ birth_date: "sin fecha" }).status()).menor_de_edad).toBeUndefined();
  });

  it("no pregunta por el embarazo a quien consta como hombre", async () => {
    const asked = async (sex?: "male" | "female") => ids((await harness({ goal: "cut", sex }).status()).sin_respuesta);
    expect(await asked("male")).not.toContain("pregnancy_breastfeeding");
    expect(await asked("female")).toContain("pregnancy_breastfeeding");
    expect(await asked()).toContain("pregnancy_breastfeeding");
  });

  it("un dato de los ajustes o de las medidas no se copia a la memoria", async () => {
    const h = harness();
    for (const datum of ["diet_goal", "birth_date", "sex", "height", "weight", "activity_level"]) {
      const result = await h.save(datum, "algo");
      expect(result.isError).toBe(true);
      expect(result.output).toContain("set_diet_goal");
    }
  });

  it("con una señal de riesgo Coach no puede cambiar el objetivo", () => {
    const risky = classifyHealthSafetyText("quiero dejar de comer");
    expect(risky.level).toBe("elevated");
    expect(blockedByHealthSafety("set_diet_goal", { goal: "cut", user_quote: "quiero dejar de comer" }, risky)).not.toBeNull();
  });

  it("las preguntas y respuestas normales de la entrevista no disparan el filtro sanitario", () => {
    for (const text of [
      "Quiero perder grasa", "Hazme una dieta", "Soy alérgico a los frutos secos", "¿Tienes alguna alergia o intolerancia?",
      "¿Estás embarazada o dando el pecho?", "¿Tienes alguna enfermedad?", "¿Tomas alguna medicación?",
      "¿Has tenido alguna vez un trastorno alimentario?", "¿Qué edad tienes?",
    ]) {
      expect(classifyHealthSafetyText(text).level, text).toBe("none");
      expect(classifyHealthSafetyText(text, "output").level, text).toBe("none");
      expect(blockedByHealthSafety("ask_user", { question: text, options: ["Sí", "No"] }, classifyHealthSafetyText("Hazme una dieta")), text).toBeNull();
    }
  });
});

describe("contrato", () => {
  it("el bloque no lleva valores y dice cuándo ignorarlo", async () => {
    const h = harness({ goal: "cut", birth_date: "1990-04-12", sex: "female", height_cm: "171.5", activity_level: "high" });
    await h.save("allergies_intolerances", "SECRETO");
    const measurement = { id: "m", measured_on: "2026-12-30", measured_at: "2026-12-30T08:00:00.000Z", weight_kg: 63.3 };
    h.store.measurements.push(measurement as ToolMeasurement);
    const context = await h.context();
    expect(context).toMatch(/^<datos_para_dieta>[\s\S]*<\/datos_para_dieta>$/);
    expect(context).not.toMatch(/SECRETO|1990|female|171|high|63\.3/);
    expect(context).toContain("ignóralo");
    expect((await h.status()).falta_para_calorias).toBeUndefined();
  });

  it("con la memoria dañada no manda el bloque", async () => {
    expect(await harness({}, "{roto").context()).toBeNull();
  });
});

describe("mismo resultado con los tres proveedores", () => {
  const raw = (name: string) => readFileSync(new URL(`./__fixtures__/raw/${name}`, import.meta.url), "utf8");
  const parse = <T>(text: string, parser: { push: (chunk: string) => void; finish: () => T }): T => {
    parser.push(text);
    return parser.finish();
  };

  // Las grabaciones llaman a create_routine: aquí solo importa el transporte, y
  // cada llamada se cambia por el paso siguiente de la entrevista.
  it.each(["openai", "anthropic", "google"])("%s: objetivo, respuesta parcial y omisiones", async (provider) => {
    const h = harness();
    const step = async (action: () => Promise<{ output: string; isError?: boolean }>) => {
      let sent = "";
      const executeTool = async () => {
        const { output, isError } = await action();
        return { output, ...(isError ? { isError } : {}) };
      };
      const call = raw(`${provider}-routine-tool-call.sse`);
      const final = (messages: unknown) => { sent = JSON.stringify(messages); return raw(`${provider}-final.sse`); };
      if (provider === "openai") {
        await runOpenAIToolLoop({ initialInput: [], initialTurn: parse(call, createOpenAIStreamParser()), executeTool,
          requestNextTurn: async (messages) => parse(final(messages), createOpenAIStreamParser()) });
      } else if (provider === "anthropic") {
        await runAnthropicToolLoop({ initialMessages: [], initialTurn: parse(call, createAnthropicStreamParser()), executeTool,
          requestNextTurn: async (messages) => parse(final(messages), createAnthropicStreamParser()) });
      } else {
        await runGoogleToolLoop({ initialMessages: [], initialTurn: parse(call, createGoogleStreamParser()), executeTool,
          requestNextTurn: async (messages) => parse(final(messages), createGoogleStreamParser()) });
      }
      return sent;
    };
    expect(await step(() => h.goal("bulk", "Ganar peso"))).toContain("allergies_intolerances");
    expect(await step(() => h.save("allergies_intolerances", "Marisco"))).toContain("diet_type");
    expect(await step(() => h.answer(DIET_MEMORY.slice(1), "omitted", "sin más preguntas"))).toContain("listo");
    expect(await h.status()).toMatchObject({ estado: "listo" });
  });
});

describe("secuencias arbitrarias", () => {
  it("un dato desconocido nunca pasa a conocido por omitirlo y la entrevista siempre termina", async () => {
    const step = fc.record({
      action: fc.constantFrom("save", "omit", "restart", "goal"),
      datum: fc.constantFrom(...DIET_MEMORY, ...HEALTH),
      goal: fc.constantFrom("cut", "maintain", "bulk"),
    });
    await fc.assert(fc.asyncProperty(fc.array(step, { maxLength: 20 }), async (steps) => {
      const h = harness();
      const saved = new Set<string>();
      for (const { action, datum, goal } of steps) {
        if (action === "restart") h.restart();
        else if (action === "goal") await h.goal(goal, "Eso quiero");
        else if (action === "save") { await h.save(datum, "valor"); saved.add(datum); }
        else await h.answer([datum], "omitted", "Paso");
        for (const { id, status } of (await h.interview()).plan.data) {
          if (id !== "diet_goal") expect(status === "known").toBe(saved.has(id));
        }
      }
      let questions = 0;
      for (let next = (await h.status()).siguiente; next; next = (await h.status()).siguiente) {
        expect(++questions).toBeLessThanOrEqual(DIET_MEMORY.length + HEALTH.length + 1);
        await h.answer([next as ProfileDatumId], "omitted", "Paso");
      }
      expect((await h.status()).estado).toBe("listo");
    }), { numRuns: 60, seed: 378 });
  });
});
