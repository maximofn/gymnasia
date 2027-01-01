import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createProfileSummaries } from "../controllers/profileSummaryController";
import { createDefaultDietSettings, type DietSettings } from "../diet/model";
import type { Measurement } from "../measurements/measurementContract";
import { chatQuestionFromToolOutput, normalizeChatQuestion, questionContextNote } from "./chatQuestions";
import { classifyHealthSafetyText } from "./healthSafety";
import { blockedByHealthSafety } from "./healthSafetyToolGate";
import { applyPersonalDataMutation, applyPersonalDataUpsert, applyProfileResolutions, type PersonalDataStore } from "./personalData";
import { createPersonalDataRepository } from "./personalDataRepository";
import { sanitizeConfirmedProfiles, type ProfileDatumId, type ProfilePurpose } from "./profileDatum";
import { confirmProfile, dropForgottenAppData, forgetProfile, storedProfile, summarizeProfile } from "./profileSummary";
import { createDetailedAgentToolExecutor, type ToolStore } from "./toolExecutor";
import { loadTrainingInterviewContext } from "./trainingInterview";
import { MINIMUM_DATA } from "./userProfile";

const NOW = Date.UTC(2026, 11, 31, 10);
const DIET_MEMORY = MINIMUM_DATA.diet.filter((id) => id !== "diet_goal");
const ROUTINE = {
  data: { name: "Fuerza", category: "strength", icon: "activity", exercises: [{
    kind: "custom", name: "Sentadilla", muscle: "Cuádriceps", series: [{ type: "normal", reps: 8, weight_kg: 40, rest_seconds: 90 }],
  }] },
};

const measurement = (weight: number, extra: Partial<Measurement> = {}): Measurement => ({
  id: `m${weight}`, measured_at: "2026-12-30T12:00:00.000Z", measured_on: "2026-12-30", weight_kg: weight, height_cm: null, ...extra,
} as Measurement);

/** Repositorio, tools y controlador reales sobre almacenes en variables. */
function harness(settings: Partial<DietSettings> = { goal: "bulk" }) {
  let raw: string | null = null;
  let writes = 0;
  let operation = 0;
  let store: ToolStore = { templates: [], dietByDate: {}, measurements: [], dietSettings: { ...createDefaultDietSettings(), ...settings } };
  const open = () => createPersonalDataRepository({
    read: async () => raw,
    write: async (next) => { raw = next; writes += 1; },
    original: { read: async () => null, write: async () => {}, remove: async () => {} },
  });
  let repository = open();
  const app = () => ({ dietSettings: store.dietSettings as DietSettings, measurements: store.measurements as Measurement[] });
  const load = async () => ({ ...storedProfile(await repository.read()), ...app() });
  const execute = createDetailedAgentToolExecutor({
    loadPersonalData: async () => (await load()).memory,
    savePersonalData: async (patches, operationId) => repository.update((current) => applyPersonalDataUpsert(
      current, patches, { operationId, now: NOW, update: { mode: "keep" } },
    )),
    loadProfileSources: load,
    saveProfileResolutions: async (ids, status, operationId) => repository.update(
      (current) => applyProfileResolutions(current, ids, status, { operationId, now: NOW }),
    ),
    loadMeasurements: async () => app().measurements,
    createId: (prefix) => `${prefix}_${++operation}`,
    getExerciseImageUrl: () => "",
    submitFeedbackIssue: async () => ({ status: "canceled" as const }),
  });
  const profile = createProfileSummaries({
    load,
    confirm: async (purpose, shown) => {
      let outcome: ReturnType<typeof confirmProfile>["outcome"] = "changed";
      await repository.update((current) => {
        const result = confirmProfile(current, { purpose, shown, ...app(), now: new Date(NOW) });
        outcome = result.outcome;
        return result.store;
      });
      return outcome;
    },
    forget: (purpose) => repository.update((current) => forgetProfile(current, purpose)),
  }, () => new Date(NOW));
  return {
    profile,
    run: (name: string, args: Record<string, unknown>, claim: () => boolean = () => true) => execute(name, args, {
      store, commitStore: async (update) => { store = update(store); }, exercisesRepo: [],
      threadId: "t", sourceMessageId: "m", sourceMessageText: "", operationId: `op_${++operation}`, now: () => NOW,
      claimQuestionSlot: claim,
    }),
    save: (datum: ProfileDatumId, value: string, key = `dato ${datum}`) => repository.update((current) => applyPersonalDataUpsert(
      current, [{ key, description: "d", value, kind: "stable", profileDatum: datum }], { now: NOW, update: { mode: "keep" } },
    )),
    omit: (ids: readonly ProfileDatumId[]) => repository.update((current) => applyProfileResolutions(current, ids, "omitted", { now: NOW })),
    confirm: async (purpose: ProfilePurpose) => { await profile.refresh(); return profile.confirm(purpose); },
    summary: async (purpose: ProfilePurpose) => summarizeProfile(purpose, await load(), new Date(NOW)),
    read: () => repository.read(),
    update: (change: (current: PersonalDataStore) => PersonalDataStore) => repository.update(change),
    settings: (change: Partial<DietSettings>) => { store = { ...store, dietSettings: { ...app().dietSettings, ...change } }; },
    measure: (list: Measurement[]) => { store = { ...store, measurements: list }; },
    context: () => loadTrainingInterviewContext(load, new Date(NOW)),
    restart: () => { repository = open(); },
    get raw() { return raw ?? ""; },
    get writes() { return writes; },
    get store() { return store; },
  };
}

const changed = (summary: Awaited<ReturnType<ReturnType<typeof harness>["summary"]>>) => (
  summary.items.filter((item) => item.changed).map(({ id }) => id)
);

async function ready(settings?: Partial<DietSettings>) {
  const h = harness(settings);
  await h.save("main_goal", "Ganar fuerza");
  await h.omit(MINIMUM_DATA.training.filter((id) => id !== "main_goal"));
  await h.save("allergies_intolerances", "Frutos secos");
  await h.omit(DIET_MEMORY.filter((id) => id !== "allergies_intolerances"));
  return h;
}

describe("contenido del resumen", () => {
  it("cada plan enseña solo sus datos, y lo omitido con su consecuencia", async () => {
    const h = await ready();
    const training = await h.summary("training");
    expect(training.items.map(({ id }) => id)).toEqual([...MINIMUM_DATA.training]);
    expect(training.items[0]).toMatchObject({ label: "Objetivo", text: "Ganar fuerza", status: "known" });
    expect(training.items[1].text).toContain("sin dar por hecho que no te duele nada");
    const diet = await h.summary("diet");
    expect(diet.items.map(({ id }) => id)).toEqual([...MINIMUM_DATA.diet, "birth_date", "sex", "height", "weight", "activity_level"]);
    expect(diet.items[0].text).toBe("volumen");
    expect(diet.items.find(({ id }) => id === "weight")?.text).toContain("sin cifras de calorías");
  });

  it("un peso antiguo se dice, en vez de darlo por no contestado", async () => {
    const h = await ready();
    h.measure([measurement(80, { measured_at: "2026-10-01T12:00:00.000Z", measured_on: "2026-10-01" })]);
    expect((await h.summary("diet")).items.find(({ id }) => id === "weight")?.text).toContain("80 kg, de hace más de 30 días");
  });

  it("con preguntas pendientes no se enseña ni se confirma, pero la edad que falta no lo impide", async () => {
    const h = harness({ goal: "cut" });
    expect(JSON.parse((await h.run("show_profile_summary", { purpose: "diet" })).output)).toMatchObject({
      error: "profile_incomplete", datos_para_dieta: { siguiente: "allergies_intolerances" },
    });
    expect(await h.confirm("diet")).toBe(false);
    expect(h.profile.getState().notice?.text).toContain("Quedan preguntas");
    await h.omit([...DIET_MEMORY, "pregnancy_breastfeeding", "medical_conditions", "medication", "eating_disorder_history"]);
    expect(await h.summary("diet")).toMatchObject({ state: "unconfirmed" });
    expect((await h.summary("diet")).items.find(({ id }) => id === "birth_date")?.text).toContain("sin contestar");
  });
});

describe("confirmación", () => {
  it("fija una versión, sobrevive al reinicio y repetirla no escribe", async () => {
    const h = await ready();
    expect(await h.confirm("training")).toBe(true);
    const { writes } = h;
    expect(await h.confirm("training")).toBe(true);
    expect(h.writes).toBe(writes);
    h.restart();
    expect((await h.read()).confirmedProfiles.training).toMatchObject({ schemaVersion: 1, version: 1, confirmedAt: new Date(NOW).toISOString() });
    expect((await h.summary("training")).state).toBe("confirmed");
    expect((await h.summary("diet")).state).toBe("unconfirmed");
    await h.save("main_goal", "Correr 10 km");
    await h.confirm("training");
    expect((await h.read()).confirmedProfiles.training?.version).toBe(2);
  });

  it("no confirma datos que cambiaron mientras se miraban", async () => {
    const h = await ready();
    await h.profile.refresh();
    await h.save("main_goal", "Correr 10 km");
    expect(await h.profile.confirm("training")).toBe(false);
    expect((await h.read()).confirmedProfiles).toEqual({});
    expect(h.profile.getState().notice?.text).toContain("han cambiado");
    // Ahora se ve el dato nuevo y ya se puede confirmar.
    expect(h.profile.getState().summaries?.training.items[0].text).toBe("Correr 10 km");
    expect(await h.profile.confirm("training")).toBe(true);
    expect(h.profile.getState().notice).toBeNull();
  });

  it("si falla el guardado lo dice y no queda confirmado", async () => {
    const profile = createProfileSummaries({
      load: async () => ({ memory: [], resolutions: {}, confirmed: {}, dietSettings: null, measurements: null }),
      confirm: async () => { throw new Error("disco lleno"); },
      forget: async () => {},
    });
    await profile.refresh();
    expect(await profile.confirm("training")).toBe(false);
    expect(profile.getState()).toMatchObject({ busy: false, notice: { tone: "error" } });
  });
});

describe("qué invalida cada cambio", () => {
  it("una alergia afecta a la dieta y no a la rutina; el material, al revés", async () => {
    const h = await ready();
    await h.confirm("training");
    await h.confirm("diet");
    await h.save("allergies_intolerances", "Frutos secos y marisco");
    expect(changed(await h.summary("diet"))).toEqual(["allergies_intolerances"]);
    expect((await h.summary("training")).state).toBe("confirmed");
    await h.confirm("diet");
    await h.save("training_place_equipment", "Mancuernas");
    expect(changed(await h.summary("training"))).toEqual(["training_place_equipment"]);
    expect((await h.summary("diet")).state).toBe("confirmed");
  });

  it("un peso nuevo no pide confirmar otra vez, ni se copia; la altura y el objetivo sí", async () => {
    const h = await ready({ goal: "bulk", height_cm: "175" });
    h.measure([measurement(80.4)]);
    await h.confirm("diet");
    expect(h.raw).not.toContain("80.4");
    h.measure([measurement(79.1)]);
    expect(await h.summary("diet")).toMatchObject({ state: "confirmed" });
    h.measure([]);
    expect((await h.summary("diet")).state).toBe("confirmed");
    h.settings({ height_cm: "180" });
    expect(changed(await h.summary("diet"))).toEqual(["height"]);
    await h.confirm("diet");
    h.settings({ goal: "cut" });
    expect((await h.summary("diet")).state).toBe("incomplete");
  });

  it("otros recuerdos, o cambiarle el nombre a uno, no invalidan nada", async () => {
    const h = await ready();
    await h.confirm("training");
    await h.update((current) => applyPersonalDataUpsert(current, [{ key: "Mascota", value: "Un gato" }], { now: NOW, update: { mode: "keep" } }));
    const field = (await h.read()).fields.find(({ profileDatum }) => profileDatum === "main_goal")!;
    await h.update((current) => applyPersonalDataMutation(current, {
      type: "update", id: field.id, expectedRevision: field.revision, field: { ...field, key: "Mi meta" },
    }).store);
    expect((await h.summary("training")).state).toBe("confirmed");
  });
});

describe("lo que se borra no queda en lo confirmado", () => {
  it("borrar o corregir un recuerdo quita su texto, y hay que confirmar otra vez", async () => {
    const h = await ready();
    await h.confirm("diet");
    const field = (await h.read()).fields.find(({ profileDatum }) => profileDatum === "allergies_intolerances")!;
    await h.update((current) => applyPersonalDataMutation(current, { type: "delete", id: field.id }).store);
    expect(JSON.stringify((await h.read()).confirmedProfiles)).not.toContain("Frutos secos");
    await h.save("allergies_intolerances", "Frutos secos");
    expect((await h.summary("diet")).state).toBe("changed");
  });

  it("lo que se quita de los ajustes de dieta también, sin tocar lo que no se puede leer", async () => {
    const h = await ready({ goal: "bulk", birth_date: "1990-05-04" });
    await h.confirm("diet");
    const store = await h.read();
    expect(dropForgottenAppData(store, { dietSettings: null, measurements: null })).toBe(store);
    const cleared = dropForgottenAppData(store, { dietSettings: { ...createDefaultDietSettings(), goal: "bulk" }, measurements: [] });
    expect(JSON.stringify(cleared.confirmedProfiles)).not.toContain("1990");
  });

  it("borrar un perfil conserva el otro, los demás recuerdos y los ajustes, y se vuelve a preguntar", async () => {
    const h = await ready();
    await h.save("current_activity", "Camino mucho");
    await h.update((current) => applyPersonalDataUpsert(current, [{ key: "Mascota", value: "Un gato" }], { now: NOW, update: { mode: "keep" } }));
    await h.confirm("training");
    await h.confirm("diet");
    const settings = h.store.dietSettings;
    expect(await h.profile.forget("training")).toBe(true);
    const after = await h.read();
    expect(after.fields.map(({ key }) => key)).toEqual(["dato allergies_intolerances", "Mascota"]);
    expect(after.confirmedProfiles.training).toBeUndefined();
    expect(h.store.dietSettings).toBe(settings);
    expect((await h.summary("training")).items.every(({ status }) => status === "unknown")).toBe(true);
    expect((await h.summary("diet")).state).toBe("confirmed");
  });

  it("vaciar la memoria borra lo confirmado", async () => {
    const h = await ready();
    await h.confirm("training");
    await h.update((current) => applyPersonalDataMutation(current, { type: "clear" }).store);
    expect((await h.read()).confirmedProfiles).toEqual({});
  });
});

describe("Coach y la tarjeta", () => {
  it("no guarda la rutina sin confirmar, y un cambio a mitad obliga a rehacerla", async () => {
    const h = await ready();
    expect(JSON.parse((await h.run("create_routine", ROUTINE)).output)).toMatchObject({ error: "profile_not_confirmed", written: false });
    await h.confirm("training");
    await h.save("training_days", "2");
    const outdated = await h.run("create_routine", ROUTINE);
    expect(JSON.parse(outdated.output)).toMatchObject({ error: "profile_not_confirmed", datos_para_rutina: { cambios: ["training_days"] } });
    expect(outdated.output).toContain("rehacer la propuesta");
    expect(h.store.templates).toEqual([]);
    await h.confirm("training");
    expect((await h.run("create_routine", ROUTINE)).status).toBe("committed");
  });

  it("la rutina que dicta el usuario no necesita perfil", async () => {
    expect((await harness().run("create_routine", { ...ROUTINE, dictated_by_user: true })).status).toBe("committed");
  });

  it("la tarjeta no lleva valores, ocupa el turno y se guarda como una pregunta", async () => {
    const h = await ready();
    const { output } = await h.run("show_profile_summary", { purpose: "training" });
    expect(output).not.toContain("Ganar fuerza");
    const question = chatQuestionFromToolOutput(output)!;
    expect(question).toMatchObject({ profile_summary: "training", options: ["Confirmar", "Corregir"], status: "open" });
    expect(normalizeChatQuestion(JSON.parse(JSON.stringify(question)))).toEqual(question);
    expect(normalizeChatQuestion({ ...question, profile_summary: "otro" })).not.toHaveProperty("profile_summary");
    expect(questionContextNote(question)).toContain("sin contestar");
    expect(JSON.parse((await h.run("show_profile_summary", { purpose: "training" }, () => false)).output).error).toBe("question_already_pending");
  });

  it("Coach no puede hacer pasar una pregunta suya por la tarjeta del perfil", async () => {
    const { output } = await harness().run("ask_user", { question: "¿Confirmas?", options: ["Confirmar", "Corregir"] });
    expect(chatQuestionFromToolOutput(output)).not.toHaveProperty("profile_summary");
  });

  it("Coach sabe si está confirmado, sin que viaje la copia", async () => {
    const h = await ready();
    expect(await h.context()).toContain("sin confirmar");
    await h.confirm("training");
    const context = await h.context();
    expect(context).toContain('"resumen":"confirmado"');
    expect(context).not.toContain("Ganar fuerza");
  });

  it("se enseña aunque el usuario cuente una enfermedad, pero no ante una emergencia", () => {
    const elevated = { ...classifyHealthSafetyText("Tengo diabetes, hazme una dieta"), level: "elevated" as const };
    expect(blockedByHealthSafety("show_profile_summary", { purpose: "diet" }, elevated)).toBeNull();
    const critical = { ...elevated, level: "critical" as const };
    expect(blockedByHealthSafety("show_profile_summary", { purpose: "diet" }, critical)).not.toBeNull();
  });
});

describe("contrato de lo guardado", () => {
  it("vuelve igual de una copia y descarta lo que no entiende", async () => {
    const h = await ready();
    await h.confirm("training");
    await h.confirm("diet");
    const { confirmedProfiles } = await h.read();
    expect(sanitizeConfirmedProfiles(JSON.parse(JSON.stringify(confirmedProfiles)))).toEqual(confirmedProfiles);
    const { training } = confirmedProfiles;
    for (const broken of [
      null, [], "x", { training: null }, { training: { ...training, schemaVersion: 2 } }, { training: { ...training, version: 0 } },
      { training: { ...training, confirmedAt: "ayer" } }, { training: { ...training, data: [{ id: "otro", status: "known" }] } },
      { training: { ...training, data: [{ id: "main_goal", status: "known", values: [3] }] } }, { training: { ...training, data: null } },
    ]) expect(sanitizeConfirmedProfiles(broken)).toEqual({});
  });

  it("una memoria anterior a esta versión se lee sin perder nada", async () => {
    const h = await ready();
    const { confirmedProfiles: _none, ...previous } = await h.read();
    const repository = createPersonalDataRepository({
      read: async () => JSON.stringify(previous), write: async () => {},
      original: { read: async () => null, write: async () => {}, remove: async () => {} },
    });
    expect(await repository.read()).toEqual({ ...previous, confirmedProfiles: {} });
  });
});

describe("secuencias arbitrarias", () => {
  it("nunca pierden datos ajenos ni mezclan dos versiones en lo confirmado", async () => {
    const ids = [...MINIMUM_DATA.training, ...DIET_MEMORY];
    const step = fc.record({
      action: fc.constantFrom("save", "omit", "refresh", "confirm", "restart"),
      datum: fc.constantFrom(...ids), purpose: fc.constantFrom<ProfilePurpose>("training", "diet"), concurrent: fc.boolean(),
    });
    await fc.assert(fc.asyncProperty(fc.array(step, { maxLength: 20 }), async (steps) => {
      const h = await ready();
      await h.update((current) => applyPersonalDataUpsert(current, [{ key: "Mascota", value: "Un gato" }], { now: NOW, update: { mode: "keep" } }));
      const values = new Map<string, string>([["main_goal", "Ganar fuerza"], ["allergies_intolerances", "Frutos secos"]]);
      for (const [index, { action, datum, purpose, concurrent }] of steps.entries()) {
        const save = async () => { values.set(datum, `valor ${index}`); await h.save(datum, `valor ${index}`); };
        if (action === "save") await save();
        else if (action === "omit") await h.omit([datum]);
        else if (action === "refresh") await h.profile.refresh();
        else if (action === "restart") h.restart();
        else {
          await h.profile.refresh();
          const shown = h.profile.getState().summaries![purpose].items.map(({ id, status, values: seen }) => ({ id, status, ...(seen ? { values: seen } : {}) }));
          const [confirmed] = await Promise.all([h.profile.confirm(purpose), ...(concurrent ? [save()] : [])]);
          if (confirmed && !concurrent) {
            const stored = (await h.read()).confirmedProfiles[purpose]!.data;
            // Lo confirmado es exactamente lo que se veía, no una mezcla.
            expect(stored.map(({ id, status, values: kept }) => ({ id, status, ...(kept ? { values: kept } : {}) }))).toEqual(shown);
          }
        }
      }
      const { fields } = await h.read();
      expect(fields.find(({ key }) => key === "Mascota")?.value).toBe("Un gato");
      expect(Object.fromEntries(fields.flatMap(({ profileDatum, value }) => (profileDatum ? [[profileDatum, value]] : [])))).toEqual(Object.fromEntries(values));
      await h.profile.refresh();
      expect(await h.confirm("training")).toBe(true);
      expect((await h.summary("training")).state).toBe("confirmed");
    }), { numRuns: 40, seed: 379 });
  });
});
