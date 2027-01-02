import { readFileSync } from "node:fs";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  applyMemorySuggestion,
  applyPersonalDataUndo,
  applyPersonalDataUpsert,
  applyProfileResolutions,
  buildPersonalDataStore,
  inspectPersonalDataFields,
  plainPersonalDataFields,
  type PersonalDataField,
} from "./personalData";
import { createPersonalDataRepository } from "./personalDataRepository";
import { confirmProfile, storedProfile, summarizeProfile } from "./profileSummary";
import { sanitizeProfileResolutions, type ProfileDatumId } from "./profileDatum";
import { createAnthropicStreamParser, createGoogleStreamParser, createOpenAIStreamParser } from "./providerStreamParsers";
import { runAnthropicToolLoop, runGoogleToolLoop, runOpenAIToolLoop } from "./providerToolLoop";
import { createDetailedAgentToolExecutor, type ToolExerciseRepoEntry, type ToolStore } from "./toolExecutor";
import { createTrainingInterviewContext, assessTraining, loadTrainingInterviewContext, TRAINING_DATUM_IDS } from "./trainingInterview";

const NOW = Date.UTC(2026, 11, 29, 10);
const DAY = 86_400_000;
const SAME_OPERATION = "a".repeat(64);
const exercise: ToolExerciseRepoEntry = {
  id: "sentadilla", sourceId: "gymnasia_exercises", source: "catalog", name: "Sentadilla", muscle: "Cuádriceps",
} as unknown as ToolExerciseRepoEntry;
const ROUTINE = {
  data: { name: "Fuerza", category: "strength", icon: "activity", exercises: [{
    kind: "custom", name: "Sentadilla", muscle: "Cuádriceps",
    series: [{ type: "normal", reps: 8, weight_kg: 40, rest_seconds: 90 }],
  }] },
};

/** El ejecutor y el repositorio de memoria reales, sobre un almacén en una variable. */
function harness(initial: string | null = null) {
  let raw = initial;
  let store: ToolStore = { templates: [], dietByDate: {}, measurements: [], messagesByThread: { t: [] } };
  let now = NOW;
  let operation = 0;
  const open = () => createPersonalDataRepository({
    read: async () => raw,
    write: async (next) => { raw = next; },
    original: { read: async () => null, write: async () => {}, remove: async () => {} },
  });
  let repository = open();
  const loadProfileSources = async () => {
    const current = await repository.read();
    return { ...storedProfile(current), dietSettings: null, measurements: null };
  };
  const execute = createDetailedAgentToolExecutor({
    loadPersonalData: async () => (await loadProfileSources()).memory,
    savePersonalData: async (patches, operationId, undo) => repository.update((current) => applyPersonalDataUpsert(
      current, patches, { operationId, now, update: undo ? { mode: "record", ...undo } : { mode: "keep" } },
    )),
    loadProfileSources,
    saveProfileResolutions: async (ids, status, operationId) => repository.update(
      (current) => applyProfileResolutions(current, ids, status, { operationId, now }),
    ),
    loadMeasurements: async () => [],
    createId: (prefix) => `${prefix}_test`,
    getExerciseImageUrl: () => "",
    submitFeedbackIssue: async () => ({ status: "canceled" as const }),
  });
  const run = (name: string, args: Record<string, unknown>, userText = "", operationId = `op_${++operation}`) => execute(name, args, {
    store, commitStore: async (update) => { store = update(store); },
    exercisesRepo: [exercise], threadId: "t", sourceMessageId: "m", sourceMessageText: userText,
    operationId, now: () => now,
  });
  return {
    run,
    save: (datum: ProfileDatumId, value: string, extra: Record<string, unknown> = {}) => run("save_personal_data", {
      personal_data: JSON.stringify([{ key: `dato ${datum}`, description: "d", value, kind: "stable", profile_datum: datum, ...extra }]),
    }),
    answer: (data: readonly ProfileDatumId[], status: string, quote: string, userText = quote) => run(
      "answer_profile_question", { data, status, user_quote: quote }, userText,
    ),
    status: async () => assessTraining(await loadProfileSources(), new Date(now)),
    context: () => loadTrainingInterviewContext(loadProfileSources, new Date(now)),
    /** El usuario pulsa «Confirmar» en la tarjeta. */
    confirm: async () => {
      const sources = await loadProfileSources();
      const shown = summarizeProfile("training", sources, new Date(now)).items;
      await repository.update((current) => confirmProfile(current, { ...sources, purpose: "training", shown, now: new Date(now) }).store);
    },
    repository: () => repository,
    restart: () => { repository = open(); },
    advance: (days: number) => { now += days * DAY; },
    say: (text: string) => { store = { ...store, messagesByThread: { t: [{ id: `u${operation}`, role: "user", content: text, created_at: new Date(now).toISOString() }] } }; },
    get raw() { return raw; },
    get store() { return store; },
  };
}

const legacy = (fields: PersonalDataField[]) => JSON.stringify({ schemaVersion: 4, revision: 0, fields, toolOperationReceipts: [], toolUndoJournal: [] });

describe("entrevista de entrenamiento: recorrido", () => {
  it("con la memoria vacía no guarda la rutina y dice qué preguntar", async () => {
    const h = harness();
    const result = await h.run("create_routine", ROUTINE);
    expect(result).toMatchObject({ isError: true, status: "no_effect" });
    expect(JSON.parse(result.output)).toMatchObject({
      error: "training_data_missing", recoverable: true, written: false, datos_para_rutina: { siguiente: "main_goal" },
    });
    expect(h.store.templates).toEqual([]);
  });

  it("conserva una respuesta parcial al cerrar la app, acepta omisiones y termina creando la rutina", async () => {
    const h = harness();
    const saved = await h.save("main_goal", "Ganar fuerza");
    expect(saved.output).toContain('"siguiente":"pain_limitations"');
    h.restart();
    expect((await h.status()).missing).not.toContain("main_goal");
    const pending = TRAINING_DATUM_IDS.filter((id) => id !== "main_goal");
    const omitted = await h.answer(pending, "omitted", "hazla ya, sin preguntas");
    expect(omitted.output).toContain('"estado":"listo"');
    expect(omitted.output).toContain("no des por hecho que no le duele nada");
    h.restart();
    expect((await h.status()).readiness).toBe("ready_with_omissions");
    expect(JSON.parse((await h.run("create_routine", ROUTINE)).output).error).toBe("profile_not_confirmed");
    await h.confirm();
    expect((await h.run("create_routine", ROUTINE)).status).toBe("committed");
    expect(h.store.templates).toHaveLength(1);
    // La segunda rutina no repite la entrevista.
    h.advance(200);
    expect((await h.status()).nextQuestion).toBeNull();
  });

  it("varios datos en un mensaje se guardan de una vez y una corrección sustituye al anterior", async () => {
    const h = harness();
    await h.run("save_personal_data", { personal_data: JSON.stringify([
      { key: "días", description: "d", value: "3", kind: "stable", profile_datum: "training_days" },
      { key: "tiempo", description: "d", value: "45 min", kind: "stable", profile_datum: "session_duration" },
    ]) });
    expect((await h.status()).missing).toHaveLength(7);
    await h.run("save_personal_data", { personal_data: JSON.stringify([{ key: "días", value: "4", change: "correction" }]) });
    const [days] = (await h.repository().read()).fields;
    expect(days).toMatchObject({ value: "4", profileDatum: "training_days" });
    expect(days.history).toBeUndefined();
  });

  it("dar después un dato omitido lo deja como conocido", async () => {
    const h = harness();
    await h.answer(["pain_limitations"], "omitted", "prefiero no decirlo");
    expect((await h.status()).omitted).toEqual(["pain_limitations"]);
    await h.save("pain_limitations", "Hernia lumbar");
    expect((await h.status()).data.find((datum) => datum.id === "pain_limitations")?.status).toBe("known");
  });

  it("una rutina dictada por el usuario y los cambios sueltos no pasan por la entrevista", async () => {
    const h = harness();
    expect((await h.run("create_routine", { ...ROUTINE, dictated_by_user: true })).status).toBe("committed");
    const [routine] = h.store.templates;
    expect((await h.run("update_routine", { routine_id: routine.id, data: { name: "Otra" } })).status).toBe("committed");
    expect((await h.run("create_routine", { ...ROUTINE, dictated_by_user: false })).isError).toBe(true);
  });

  it("con la memoria dañada no bloquea ni manda el bloque", async () => {
    const h = harness("{roto");
    expect(await h.context()).toBeNull();
    expect((await h.run("create_routine", ROUTINE)).status).toBe("committed");
    expect(JSON.parse((await h.answer(["main_goal"], "omitted", "ni idea")).output).error).toBe("memory_unavailable");
    expect(h.raw).toBe("{roto");
  });
});

describe("answer_profile_question", () => {
  it("exige palabras del usuario, recientes, y admite un mensaje de una sola palabra", async () => {
    const h = harness();
    expect(JSON.parse((await h.answer(["main_goal"], "omitted", "no lo sé", "Hazme una rutina")).output).error).toBe("invalid_user_quote");
    // Una palabra suelta dentro de un mensaje más largo no demuestra nada.
    expect((await h.answer(["main_goal"], "omitted", "paso", "Paso mucho tiempo sentado")).isError).toBe(true);
    expect((await h.status()).omitted).toEqual([]);
    expect((await h.answer(["main_goal"], "omitted", "Paso")).status).toBe("committed");
    h.say("Prefiero no decirlo");
    expect((await h.answer(["training_days"], "omitted", "prefiero no decirlo", "¿Y qué tal la dieta?")).status).toBe("committed");
  });

  it("no confirma lo que no está guardado ni reescribe lo que ya se sabe", async () => {
    const h = harness();
    expect(JSON.parse((await h.answer(["main_goal"], "confirmed", "Sí")).output).error).toBe("nothing_to_confirm");
    await h.save("main_goal", "Fuerza");
    const before = h.raw;
    expect((await h.answer(["main_goal"], "omitted", "Paso")).status).toBe("no_effect");
    expect(h.raw).toBe(before);
  });

  it("repetir la misma operación no escribe dos veces", async () => {
    const h = harness();
    const args = { data: ["main_goal"], status: "omitted", user_quote: "Paso" };
    await h.run("answer_profile_question", args, "Paso", SAME_OPERATION);
    const before = h.raw;
    h.advance(1);
    await h.repository().update((current) => applyProfileResolutions(current, ["main_goal"], "omitted", { operationId: SAME_OPERATION, now: NOW + 1000 }));
    expect(h.raw).toBe(before);
  });
});

describe("datos que hay que reconfirmar", () => {
  const old: PersonalDataField = { key: "lesiones", description: "", value: "Rodilla" };

  it("un recuerdo antiguo se confirma, pero etiquetarlo sin preguntar no vale", async () => {
    const h = harness(legacy([old]));
    expect((await h.status()).reconfirm).toEqual(["pain_limitations"]);
    const tagged = await h.run("save_personal_data", { personal_data: JSON.stringify([{ key: "lesiones", value: "Rodilla", profile_datum: "pain_limitations" }]) });
    expect(tagged.isError).toBe(true);
    expect(tagged.output).toContain("answer_profile_question");
    expect((await h.answer(["pain_limitations"], "confirmed", "Sí")).status).toBe("committed");
    expect((await h.status()).reconfirm).toEqual([]);
  });

  it("un dolor recién contado no se vuelve a preguntar; uno de hace un mes, sí", async () => {
    const recent = harness();
    await recent.save("pain_limitations", "Dolor de hombro", { kind: "event", occurred_on: "2026-12-28" });
    expect((await recent.status()).reconfirm).toEqual([]);
    const past = harness();
    await past.save("pain_limitations", "Dolor de hombro", { kind: "event", occurred_on: "2026-11-20" });
    expect((await past.status()).reconfirm).toEqual(["pain_limitations"]);
  });

  it("deshacer la respuesta vuelve a dejar la pregunta sin contestar", async () => {
    const h = harness(legacy([old]));
    await h.run("save_personal_data", { personal_data: JSON.stringify([{ key: "lesiones", value: "Ninguna", profile_datum: "pain_limitations" }]) });
    expect((await h.status()).reconfirm).toEqual([]);
    await h.repository().update((current) => applyPersonalDataUndo(current, { entryId: current.toolUndoJournal[0].id, now: NOW }).store);
    expect((await h.status()).reconfirm).toEqual(["pain_limitations"]);
  });

  it("juntar dos recuerdos conserva la pregunta que contestaban", () => {
    const store = buildPersonalDataStore([
      { key: "material", description: "", value: "Mancuernas" },
      { key: "casa", description: "", value: "En casa", profileDatum: "training_place_equipment" },
    ], []);
    const merged = applyMemorySuggestion(store, {
      operationId: "s", type: "merge", targetIds: store.fields.map((field) => field.id),
      change: { value: "En casa con mancuernas" }, source: { threadId: "t", messageId: "m" },
    }, NOW);
    expect(merged.fields).toHaveLength(1);
    expect(merged.fields[0].profileDatum).toBe("training_place_equipment");
  });
});

describe("contrato", () => {
  it("el bloque no contiene valores y dice cuándo ignorarlo", async () => {
    const h = harness();
    await h.save("pain_limitations", "SECRETO");
    const context = await h.context();
    expect(context).toMatch(/^<datos_para_rutina>[\s\S]*<\/datos_para_rutina>$/);
    expect(context).not.toContain("SECRETO");
    expect(context).toContain("Si no, ignóralo");
    expect(createTrainingInterviewContext(assessTraining({ memory: [], resolutions: {} }, new Date(NOW)))).toContain('"siguiente":"main_goal"');
  });

  it("sobrevive a una copia y a su restauración, y se borra al vaciar la memoria", async () => {
    const h = harness();
    await h.save("main_goal", "Fuerza");
    await h.answer(["training_days"], "omitted", "Ni idea");
    const stored = await h.repository().read();
    const backup = JSON.parse(JSON.stringify({ personalData: plainPersonalDataFields(stored.fields), profileResolutions: stored.profileResolutions }));
    expect(inspectPersonalDataFields(backup.personalData, true).issues).toEqual([]);
    const restored = harness(JSON.stringify({
      ...buildPersonalDataStore(backup.personalData, []), profileResolutions: sanitizeProfileResolutions(backup.profileResolutions),
    }));
    expect((await restored.status()).data).toEqual((await h.status()).data);
    await h.repository().mutate({ type: "clear" });
    expect(await h.repository().read()).toMatchObject({ fields: [], profileResolutions: {} });
  });

  it("lee la memoria de la versión 4 sin perder nada y descarta respuestas mal formadas", async () => {
    const h = harness(legacy([{ key: "nombre", description: "", value: "Ana" }]));
    expect((await h.repository().read()).profileResolutions).toEqual({});
    fc.assert(fc.property(fc.anything(), (value) => {
      const clean = sanitizeProfileResolutions(value);
      expect(sanitizeProfileResolutions(clean)).toEqual(clean);
    }), { seed: 377 });
  });
});

describe("mismo resultado con los tres proveedores", () => {
  const raw = (name: string) => readFileSync(new URL(`./__fixtures__/raw/${name}`, import.meta.url), "utf8");
  const parse = <T>(text: string, parser: { push: (chunk: string) => void; finish: () => T }): T => {
    parser.push(text);
    return parser.finish();
  };

  it.each(["openai", "anthropic", "google"])("%s: rechaza la rutina, y la crea cuando ya no falta nada", async (provider) => {
    const h = harness();
    const turn = async () => {
      const results: string[] = [];
      const executeTool = async (name: string, args: Record<string, unknown>) => {
        const result = await h.run(name, name === "create_routine" ? ROUTINE : args);
        return { output: result.output, ...(result.isError ? { isError: true } : {}) };
      };
      const call = raw(`${provider}-routine-tool-call.sse`);
      const final = (messages: unknown) => { results.push(JSON.stringify(messages)); return raw(`${provider}-final.sse`); };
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
      return results.join();
    };
    expect(await turn()).toContain("training_data_missing");
    expect(h.store.templates).toEqual([]);
    await h.save("main_goal", "Fuerza");
    await h.answer(TRAINING_DATUM_IDS.filter((id) => id !== "main_goal"), "omitted", "sin más preguntas");
    expect(await turn()).toContain("profile_not_confirmed");
    expect(h.store.templates).toEqual([]);
    await h.confirm();
    expect(await turn()).toContain("created");
    expect(h.store.templates).toHaveLength(1);
  });
});

describe("secuencias arbitrarias", () => {
  it("nunca pierden una respuesta y siempre terminan", async () => {
    const step = fc.record({
      action: fc.constantFrom("save", "omit", "restart", "wait"),
      datum: fc.constantFrom(...TRAINING_DATUM_IDS),
    });
    await fc.assert(fc.asyncProperty(fc.array(step, { maxLength: 25 }), async (steps) => {
      const h = harness();
      const values = new Map<string, string>();
      const answered = new Set<string>();
      for (const [index, { action, datum }] of steps.entries()) {
        if (action === "restart") h.restart();
        else if (action === "wait") h.advance(1);
        else {
          if (action === "save") { await h.save(datum, `valor ${index}`); values.set(datum, `valor ${index}`); }
          else await h.answer([datum], "omitted", "Paso");
          answered.add(datum);
        }
        const { data } = await h.status();
        for (const { id, status } of data) {
          expect(status).toBe(values.has(id) ? "known" : answered.has(id) ? "omitted" : "unknown");
        }
      }
      const { fields } = await h.repository().read();
      expect(Object.fromEntries(fields.map((field) => [field.profileDatum, field.value]))).toEqual(Object.fromEntries(values));
      let questions = 0;
      for (let next = (await h.status()).nextQuestion; next; next = (await h.status()).nextQuestion) {
        expect(++questions).toBeLessThanOrEqual(TRAINING_DATUM_IDS.length);
        await h.answer([next.id], "omitted", "Paso");
      }
      await h.confirm();
      expect((await h.run("create_routine", ROUTINE)).status).toBe("committed");
    }), { numRuns: 60, seed: 377 });
  });
});
