import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createDefaultDietSettings, type DietSettings } from "../diet/model";
import { evaluateDietPlan } from "../diet/nutritionContract";
import type { Measurement } from "../measurements/measurementContract";
import { buildDietSettingsReading } from "./dietSettingsRead";

function weighing(measured_on: string, weight_kg: number | null): Measurement {
  return {
    id: `m_${measured_on}`, measured_on, measured_at: `${measured_on}T08:00:00.000Z`, weight_kg,
    body_fat_pct: null, photo_uri: null, neck_cm: null, chest_cm: null, waist_cm: null, hips_cm: null,
    biceps_cm: null, quadriceps_cm: null, calf_cm: null, height_cm: 178,
  };
}

function settings(values: Partial<DietSettings> = {}): DietSettings {
  return { ...createDefaultDietSettings(), ...values };
}

const WEIGHINGS = [weighing("2026-10-21", 81.2), weighing("2026-11-23", 78.9), weighing("2026-11-24", null)];

describe("read_diet_settings (GYM-282)", () => {
  it("por peso: devuelve los gramos con el último peso, como en T11 de la batería", () => {
    // Mismos ajustes que docs/agent-patterns/react-baseline/make-seed.ts.
    expect(buildDietSettingsReading(settings({
      goal: "cut", activity_level: "intermediate", sex: "male", height_cm: "178", birth_date: "1990-04-12",
      daily_calories: "2300", macro_mode: "protein_by_weight",
      protein_grams_per_kg: "2", carbs_grams_per_kg: "3", fat_grams_per_kg: "0.9",
    }), WEIGHINGS)).toEqual({
      configurado: true,
      objetivo: "definición",
      calorias_diarias_kcal: 2300,
      reparto_macros: "por_peso_corporal",
      macros_diarios: {
        proteina: { gramos: 157.8, calorias_kcal: 631.2, gramos_por_kg: 2 },
        carbohidratos: { gramos: 236.7, calorias_kcal: 946.8, gramos_por_kg: 3 },
        grasa: { gramos: 71, calorias_kcal: 639.1, gramos_por_kg: 0.9 },
      },
      peso_usado: { kg: 78.9, fecha: "2026-11-23" },
      sin_configurar: [],
    });
  });

  it("manual: devuelve calorías y gramos por macro, sin g/kg ni peso", () => {
    expect(buildDietSettingsReading(settings({
      goal: "bulk", daily_calories: "2200", manual_macro_calories: { protein: "600", carbs: "1000", fat: "" },
    }), WEIGHINGS)).toEqual({
      configurado: true,
      objetivo: "volumen",
      calorias_diarias_kcal: 2200,
      reparto_macros: "calorias_por_macro",
      macros_diarios: {
        proteina: { gramos: 150, calorias_kcal: 600 },
        carbohidratos: { gramos: 250, calorias_kcal: 1000 },
      },
      sin_configurar: ["grasa"],
    });
  });

  it.each([["de fábrica", createDefaultDietSettings()], ["ausentes", undefined], ["vacíos", {}], ["rotos", "x"]])(
    "ajustes %s: dice que no hay objetivo y no expone el 1,5 g/kg de fábrica",
    (_name, raw) => {
      const reading = buildDietSettingsReading(raw, WEIGHINGS);
      expect(reading.configurado).toBe(false);
      expect(JSON.stringify(reading)).toContain("Sin objetivo configurado");
      expect(JSON.stringify(reading)).not.toContain("1.5");
    },
  );

  it("por peso, el 1,5 g/kg que muestra la app cuenta como objetivo", () => {
    expect(buildDietSettingsReading(settings({ macro_mode: "protein_by_weight" }), WEIGHINGS)).toMatchObject({
      configurado: true,
      calorias_diarias_kcal: null,
      macros_diarios: { proteina: { gramos_por_kg: 1.5 } },
      sin_configurar: ["calorias_diarias", "carbohidratos", "grasa"],
    });
  });

  it("por peso y sin ningún peso: conserva los g/kg, no da gramos y avisa", () => {
    const reading = buildDietSettingsReading(
      settings({ macro_mode: "protein_by_weight", protein_grams_per_kg: "2" }), [weighing("2026-11-24", null)],
    );
    expect(reading).toMatchObject({
      macros_diarios: { proteina: { gramos: null, calorias_kcal: null, gramos_por_kg: 2 } },
      avisos: [expect.stringContaining("ningún peso")],
    });
    expect(reading).not.toHaveProperty("peso_usado");
  });

  it("conserva un objetivo elegido aunque no haya calorías, y avisa si los macros se pasan", () => {
    expect(buildDietSettingsReading(settings({ goal: "cut" }), [])).toMatchObject({
      configurado: true, objetivo: "definición", macros_diarios: {},
    });
    expect(buildDietSettingsReading(settings({
      daily_calories: "2000", manual_macro_calories: { protein: "800", carbs: "1000", fat: "500" },
    }), [])).toMatchObject({ avisos: [expect.stringContaining("300 kcal")] });
  });

  const entry = fc.oneof(
    fc.constantFrom("", "0", "-5", "abc", "1,8", "2", "2200"), fc.integer({ min: -10, max: 5000 }),
    fc.constant(undefined), fc.constant(null),
  );
  const anySettings = fc.record({
    goal: fc.constantFrom("cut", "maintain", "bulk", "otro", undefined),
    macro_mode: fc.constantFrom("manual_calories", "protein_by_weight", "gkg", undefined),
    daily_calories: entry, protein_grams_per_kg: entry, carbs_grams_per_kg: entry, fat_grams_per_kg: entry,
    manual_macro_calories: fc.oneof(
      fc.record({ protein: entry, carbs: entry, fat: entry }, { requiredKeys: [] }), fc.constant(null),
    ),
    sex: fc.constant("SECRETO"), birth_date: fc.constant("SECRETO"),
    height_cm: fc.constant("SECRETO"), activity_level: fc.constant("SECRETO"),
  }, { requiredKeys: [] });
  const TOP_LEVEL = [
    "configurado", "mensaje", "objetivo", "calorias_diarias_kcal", "reparto_macros", "macros_diarios",
    "peso_usado", "sin_configurar", "avisos",
  ];

  it("property: nunca lanza, nunca filtra datos personales y nunca devuelve un objetivo ajeno a los ajustes", () => {
    fc.assert(fc.property(anySettings, fc.option(fc.double({ min: 20, max: 300, noNaN: true })), (raw, weight) => {
      const reading = buildDietSettingsReading(raw, weight === null ? [] : [weighing("2026-11-23", weight)]);
      expect(JSON.stringify(reading)).not.toContain("SECRETO");
      for (const key of Object.keys(reading)) expect(TOP_LEVEL).toContain(key);
      if (!reading.configurado) return;
      const allowed = [raw.protein_grams_per_kg, raw.carbs_grams_per_kg, raw.fat_grams_per_kg,
        ...Object.values(raw.manual_macro_calories ?? {}), raw.daily_calories]
        .map((value) => Number(`${value ?? ""}`.replace(",", ".")));
      if (reading.calorias_diarias_kcal !== null) expect(allowed).toContain(reading.calorias_diarias_kcal);
      for (const macro of Object.values(reading.macros_diarios)) {
        expect(allowed).toContain(macro.gramos_por_kg ?? macro.calorias_kcal);
        expect(macro.gramos).not.toBe(0);
      }
    }));
  });

  it("property: con ajustes válidos, los gramos son los de la pantalla de Dieta", () => {
    const amount = fc.integer({ min: 1, max: 500 }).map(String);
    fc.assert(fc.property(
      fc.constantFrom("manual_calories" as const, "protein_by_weight" as const), amount, amount, amount,
      fc.integer({ min: 30, max: 200 }),
      (macro_mode, protein, carbs, fat, weight) => {
        const value = settings({
          macro_mode, daily_calories: "2000", manual_macro_calories: { protein, carbs, fat },
          protein_grams_per_kg: protein, carbs_grams_per_kg: carbs, fat_grams_per_kg: fat,
        });
        const reading = buildDietSettingsReading(value, [weighing("2026-11-23", weight)]);
        if (!reading.configurado) throw new Error("Debe estar configurado.");
        const screen = evaluateDietPlan(value, weight).macroGrams;
        expect(reading.macros_diarios.proteina.gramos).toBeCloseTo(screen.protein, 0);
        expect(reading.macros_diarios.carbohidratos.gramos).toBeCloseTo(screen.carbs, 0);
        expect(reading.macros_diarios.grasa.gramos).toBeCloseTo(screen.fat, 0);
      },
    ));
  });
});
