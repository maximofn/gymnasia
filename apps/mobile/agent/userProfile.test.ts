import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createDefaultDietSettings, type DietSettings } from "../diet/model";
import type { Measurement } from "../measurements/measurementContract";
import type { PersonalDataField } from "./personalData";
import {
  assessUserProfile,
  PROFILE_DATUM_IDS,
  type ProfileDatumId,
  type ProfileNeed,
  type ProfilePurpose,
  type ProfileResolution,
  type UserProfileInput,
} from "./userProfile";

const NOW = new Date(2026, 11, 29, 10, 0);
const TRAINING: ProfileDatumId[] = [
  "main_goal", "pain_limitations", "training_experience", "current_activity", "training_place_equipment",
  "training_days", "session_duration", "training_preferences", "avoided_exercises",
];
const DIET: ProfileDatumId[] = [
  "diet_goal", "allergies_intolerances", "diet_type", "disliked_foods", "meal_schedule", "cooking_resources", "eating_out",
];

function tagged(profileDatum: ProfileDatumId, extra: Partial<PersonalDataField> = {}): PersonalDataField {
  return { key: `dato ${profileDatum}`, description: "", value: "SECRETO", kind: "stable", profileDatum, ...extra };
}

function weighed(measured_on: string, extra: Partial<Measurement> = {}): Measurement {
  return {
    id: measured_on, measured_on, measured_at: `${measured_on}T08:00:00.000Z`, weight_kg: 77.7, body_fat_pct: null,
    photo_uri: null, neck_cm: null, chest_cm: null, waist_cm: null, hips_cm: null, biceps_cm: null,
    quadriceps_cm: null, calf_cm: null, height_cm: null, ...extra,
  };
}

function settings(extra: Partial<DietSettings> = {}): DietSettings {
  return { ...createDefaultDietSettings(), goal: "bulk", ...extra };
}

function assess(purpose: ProfilePurpose, extra: Partial<UserProfileInput> = {}) {
  return assessUserProfile({ purpose, memory: [], dietSettings: settings(), measurements: [], now: NOW, ...extra });
}

function statusOf(id: ProfileDatumId, purpose: ProfilePurpose, extra: Partial<UserProfileInput> = {}) {
  return assess(purpose, extra).data.find((datum) => datum.id === id)?.status;
}

const at = (iso: string, status: ProfileResolution["status"] = "confirmed"): ProfileResolution => ({ status, at: iso });

describe("datos que necesita Coach (GYM-376, ticket para detectar los datos que faltan)", () => {
  it.each([["training", TRAINING], ["diet", DIET]] as const)("%s: vacío, parcial y completo", (purpose, ids) => {
    const empty = assess(purpose, { dietSettings: null });
    expect(empty.missing).toEqual(ids);
    expect(empty.nextQuestion).toEqual({ id: ids[0], reason: "missing" });
    expect(empty.readiness).toBe("needs_answers");

    const partial = assess(purpose, { memory: [tagged(ids[0]), tagged(ids[1])] });
    expect(partial.nextQuestion).toEqual({ id: ids[2], reason: "missing" });

    const full = assess(purpose, { memory: ids.map((id) => tagged(id)) });
    expect(full).toMatchObject({ missing: [], reconfirm: [], omitted: [], nextQuestion: null, readiness: "complete" });
  });

  it("una rutina no exige datos de dieta ni una dieta los de entrenamiento", () => {
    expect(assess("training", { needs: ["energy_targets"] }).data.map(({ id }) => id)).toEqual(TRAINING);
    expect(assess("diet").data.map(({ id }) => id)).toEqual(DIET);
  });

  it("una alergia omitida no se vuelve a preguntar, pero no consta como conocida", () => {
    const resolutions = { allergies_intolerances: at("2026-12-28T10:00:00.000Z", "omitted") };
    const memory = DIET.filter((id) => id !== "allergies_intolerances").map((id) => tagged(id));
    const omitted = assess("diet", { memory, resolutions });
    expect(omitted).toMatchObject({
      omitted: ["allergies_intolerances"], nextQuestion: null, readiness: "ready_with_omissions",
    });
    const none = assess("diet", { memory: [...memory, tagged("allergies_intolerances", { value: "Ninguna" })], resolutions });
    expect(none).toMatchObject({ omitted: [], readiness: "complete" });
  });

  it("confirmar un dato que no existe no lo da por conocido", () => {
    expect(statusOf("allergies_intolerances", "diet", {
      resolutions: { allergies_intolerances: at("2026-12-28T10:00:00.000Z") },
    })).toBe("unknown");
  });

  it("«mantenimiento» de fábrica se reconfirma; los demás objetivos no", () => {
    const dietSettings = createDefaultDietSettings();
    expect(assess("diet", { dietSettings }).nextQuestion).toEqual({ id: "diet_goal", reason: "reconfirm" });
    expect(statusOf("diet_goal", "diet", {
      dietSettings, resolutions: { diet_goal: at("2026-12-28T10:00:00.000Z") },
    })).toBe("known");
    expect(statusOf("diet_goal", "diet")).toBe("known");
  });

  it("los datos corporales solo se piden para calcular y salen de ajustes y mediciones", () => {
    const needs: ProfileNeed[] = ["energy_targets"];
    const memory = [tagged("weight"), tagged("height"), { key: "Peso", description: "", value: "80" }];
    expect(assess("diet", { needs, memory }).missing).toEqual(
      expect.arrayContaining(["birth_date", "sex", "height", "weight", "activity_level"]),
    );
    const known = assess("diet", {
      needs,
      dietSettings: settings({ birth_date: "1990-04-12", sex: "male", activity_level: "high" }),
      measurements: [weighed("2026-12-20", { height_cm: 178 })],
    });
    expect(known.missing).toEqual(DIET.slice(1));
    expect(statusOf("height", "diet", { needs, dietSettings: settings({ height_cm: "178,5" }) })).toBe("known");
    expect(statusOf("birth_date", "diet", { needs, dietSettings: settings({ birth_date: "2027-01-01" }) })).toBe("unknown");
    expect(statusOf("birth_date", "diet", { needs, dietSettings: settings({ birth_date: "1990-4" }) })).toBe("unknown");
  });

  it("el peso se reconfirma pasados 30 días, y la confirmación también caduca", () => {
    const needs: ProfileNeed[] = ["energy_targets"];
    const status = (day: string, confirmed?: string) => statusOf("weight", "diet", {
      needs, measurements: [weighed(day)], resolutions: confirmed ? { weight: at(confirmed) } : {},
    });
    expect(status("2026-11-29")).toBe("known");
    expect(status("2026-11-28")).toBe("reconfirm");
    expect(status("2026-09-01", "2026-12-15T10:00:00.000Z")).toBe("known");
    expect(status("2026-09-01", "2026-10-01T10:00:00.000Z")).toBe("reconfirm");
  });

  it("perder grasa activa las preguntas sanitarias aunque nadie las pida", () => {
    const health = ["birth_date", "pregnancy_breastfeeding", "medical_conditions", "medication", "eating_disorder_history"];
    expect(assess("diet", { dietSettings: settings({ goal: "cut" }) }).data.map(({ id }) => id)).toEqual([...DIET, ...health]);
    expect(assess("training", { dietSettings: settings({ goal: "cut" }) }).data.map(({ id }) => id)).toEqual(TRAINING);
    expect(assess("training", { needs: ["health_screening"] }).data.map(({ id }) => id)).toEqual(
      [...TRAINING, ...health.slice(0, 4)],
    );
  });

  it("los datos corporales y sanitarios compartidos se piden una sola vez", () => {
    const ids = assess("diet", { needs: ["energy_targets", "health_screening"] }).data.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("una molestia abierta se reconfirma, aunque conste otra cosa; una terminada no cuenta", () => {
    const open = tagged("pain_limitations", {
      kind: "event", occurredOn: "2026-12-10", recordedAt: "2026-12-10T12:00:00.000Z",
    });
    const status = (memory: PersonalDataField[], resolution?: ProfileResolution) => statusOf(
      "pain_limitations", "training", { memory, resolutions: resolution ? { pain_limitations: resolution } : {} },
    );
    expect(status([open])).toBe("reconfirm");
    expect(status([open, tagged("pain_limitations")])).toBe("reconfirm");
    expect(status([{ ...open, endedOn: "2026-12-12" }])).toBe("unknown");
    expect(status([{ ...open, endedOn: "2026-12-12" }, tagged("pain_limitations")])).toBe("known");
    expect(status([open], at("2026-12-11T10:00:00.000Z"))).toBe("known");
    // Una respuesta anterior no habla de una molestia posterior.
    expect(status([open], at("2026-12-01T10:00:00.000Z"))).toBe("reconfirm");
    expect(status([open], at("2026-12-01T10:00:00.000Z", "omitted"))).toBe("reconfirm");
  });

  it("un recuerdo antiguo solo se reconoce por su nombre exacto y nunca se da por conocido", () => {
    const status = (key: string, value = "Cacahuetes") => statusOf("allergies_intolerances", "diet", {
      memory: [{ key, description: "", value }],
    });
    expect(status("Alergias")).toBe("reconfirm");
    expect(status("ALERGIAS_ALIMENTARIAS")).toBe("reconfirm");
    expect(status("alergias del perro")).toBe("unknown");
    expect(status("intolerancia_lactosa")).toBe("unknown");
    expect(status("Alergias", "  ")).toBe("unknown");
  });

  it("si una fuente no se puede leer, sus datos quedan desconocidos", () => {
    const result = assess("diet", { needs: ["energy_targets"], memory: null, dietSettings: null, measurements: null });
    expect(result.missing).toEqual(result.data.map(({ id }) => id));
  });

  it("no expone ningún valor y lleva versión", () => {
    const result = assess("diet", {
      needs: ["energy_targets", "health_screening"],
      memory: PROFILE_DATUM_IDS.map((id) => tagged(id)),
      dietSettings: settings({ birth_date: "1990-04-12", sex: "female", height_cm: "178.25", activity_level: "high" }),
      measurements: [weighed("2026-12-20")],
    });
    expect(result.schemaVersion).toBe(1);
    expect(result.readiness).toBe("complete");
    expect(JSON.stringify(result)).not.toMatch(/SECRETO|1990|female|178|77\.7|high/);
  });
});

describe("propiedades del perfil", () => {
  const datum = fc.constantFrom(...PROFILE_DATUM_IDS);
  const instant = fc.date({
    min: new Date("2020-01-01"), max: new Date("2035-01-01"), noInvalidDate: true,
  }).map((date) => date.toISOString());
  const memory = fc.array(fc.oneof(
    fc.anything(),
    fc.record({
      key: fc.oneof(fc.string(), fc.constantFrom("Alergias", "lesiones", "objetivo")),
      value: fc.string(),
      kind: fc.constantFrom("stable", "event", "preference", "instruction"),
      occurredOn: instant.map((value) => value.slice(0, 10)),
      recordedAt: instant,
      profileDatum: fc.oneof(datum, fc.anything()),
    }, { requiredKeys: ["key", "value"] }),
  ), { maxLength: 12 });
  const dietSettings = fc.oneof(fc.anything(), fc.record({
    goal: fc.constantFrom("cut", "bulk", "maintain", "otro"),
    height_cm: fc.oneof(fc.string(), fc.constant("180")),
    birth_date: fc.oneof(fc.string(), fc.constant("1990-04-12")),
  }));
  const input = fc.record({
    purpose: fc.constantFrom("training" as const, "diet" as const),
    needs: fc.subarray(["energy_targets" as const, "health_screening" as const]),
    memory: memory as fc.Arbitrary<PersonalDataField[]>,
    dietSettings: dietSettings as fc.Arbitrary<DietSettings>,
    measurements: fc.array(instant.map((value) => weighed(value.slice(0, 10))), { maxLength: 3 }),
    resolutions: fc.dictionary(datum, fc.record({
      status: fc.constantFrom("omitted" as const, "confirmed" as const),
      at: fc.oneof(instant, fc.string()),
    })) as fc.Arbitrary<UserProfileInput["resolutions"]>,
    now: fc.constant(NOW),
  });

  it("nunca lanza ni da por completo un mínimo insuficiente", () => {
    fc.assert(fc.property(input, (value) => {
      const result = assessUserProfile(value);
      const minimum = value.purpose === "training" ? TRAINING : DIET;
      expect(result.data.map(({ id }) => id)).toEqual(expect.arrayContaining(minimum));
      const statuses = result.data.map(({ status }) => status);
      expect(result.readiness === "complete").toBe(statuses.every((status) => status === "known"));
      expect(result.nextQuestion === null).toBe(result.missing.length + result.reconfirm.length === 0);
    }), { numRuns: 1000 });
  });

  it("sin ningún recuerdo atribuible, ningún dato de la memoria consta como conocido", () => {
    fc.assert(fc.property(input, (value) => {
      const result = assessUserProfile({ ...value, purpose: "training", needs: [], memory: [] });
      expect(result.data.some(({ status }) => status === "known")).toBe(false);
    }));
  });

  it("responder siempre avanza: ninguna pregunta se repite", () => {
    fc.assert(fc.property(input, fc.infiniteStream(fc.boolean()), (value, omits) => {
      let current = value;
      const asked = new Set<ProfileDatumId>();
      for (;;) {
        const next = assessUserProfile(current).nextQuestion;
        if (!next) break;
        expect(asked.has(next.id)).toBe(false);
        asked.add(next.id);
        const confirms = next.reason === "reconfirm" && !omits.next().value;
        current = {
          ...current,
          resolutions: { ...current.resolutions, [next.id]: at(NOW.toISOString(), confirms ? "confirmed" : "omitted") },
        };
      }
    }), { numRuns: 1000 });
  });
});
