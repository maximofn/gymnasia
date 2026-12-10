import {
  createDefaultDietSettings,
  parseNonNegativeNumberInput,
  roundNutritionValue,
  type DietGoal,
  type DietSettings,
} from "../diet/model";
import { evaluateDietPlan, type NutritionMacroKey } from "../diet/nutritionContract";
import {
  prepareMeasurementHistory,
  type Measurement,
} from "../measurements/measurementContract";

/**
 * GYM-282 (ticket para dar a Coach una tool que lea los ajustes de dieta).
 * Los objetivos salen del mismo cálculo que la pantalla de Dieta. Nunca incluye
 * sexo, fecha de nacimiento, altura ni nivel de actividad: no hacen falta para
 * comparar lo comido con lo previsto y lo que devuelve llega al proveedor de IA.
 */
export type DietSettingsReading =
  | { configurado: false; mensaje: string }
  | {
      configurado: true;
      objetivo: string;
      calorias_diarias_kcal: number | null;
      reparto_macros: "por_peso_corporal" | "calorias_por_macro";
      macros_diarios: Record<string, DietMacroReading>;
      peso_usado?: { kg: number; fecha: string };
      sin_configurar: string[];
      avisos?: string[];
    };

type DietMacroReading = {
  gramos: number | null;
  calorias_kcal: number | null;
  gramos_por_kg?: number;
};

const GOAL_LABELS: Record<DietGoal, string> = {
  cut: "definición",
  maintain: "mantenimiento",
  bulk: "volumen",
};

const MACROS: Array<{ key: NutritionMacroKey; label: string }> = [
  { key: "protein", label: "proteina" },
  { key: "carbs", label: "carbohidratos" },
  { key: "fat", label: "grasa" },
];

function text(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? `${value}` : "";
}

/**
 * Completa los huecos como vacíos, no con los valores de fábrica: así un 1,5 g/kg
 * que nadie ha guardado no se presenta como objetivo del usuario.
 */
function toDietSettings(raw: unknown): DietSettings {
  const value = raw && typeof raw === "object" ? raw as Partial<DietSettings> : {};
  const manual: Partial<DietSettings["manual_macro_calories"]> =
    value.manual_macro_calories && typeof value.manual_macro_calories === "object"
      ? value.manual_macro_calories
      : {};
  return {
    ...createDefaultDietSettings(),
    goal: value.goal === "cut" || value.goal === "bulk" ? value.goal : "maintain",
    macro_mode: value.macro_mode === "protein_by_weight" ? "protein_by_weight" : "manual_calories",
    daily_calories: text(value.daily_calories),
    manual_macro_calories: {
      protein: text(manual.protein),
      carbs: text(manual.carbs),
      fat: text(manual.fat),
    },
    protein_grams_per_kg: text(value.protein_grams_per_kg),
    carbs_grams_per_kg: text(value.carbs_grams_per_kg),
    fat_grams_per_kg: text(value.fat_grams_per_kg),
  };
}

export function buildDietSettingsReading(
  rawSettings: unknown,
  measurements: readonly Measurement[],
): DietSettingsReading {
  const settings = toDietSettings(rawSettings);
  const byWeight = settings.macro_mode === "protein_by_weight";
  const weighed = byWeight ? prepareMeasurementHistory(measurements).latestWeightMeasurement : null;
  const weightKg = weighed?.weight_kg && weighed.weight_kg > 0 ? weighed.weight_kg : null;
  const plan = evaluateDietPlan(settings, weightKg);

  const macros: Record<string, DietMacroReading> = {};
  const missing: string[] = [];
  if (plan.dailyCaloriesTarget === null) missing.push("calorias_diarias");
  for (const { key, label } of MACROS) {
    const perKg = `${key}_grams_per_kg` as const;
    const value = parseNonNegativeNumberInput(byWeight ? settings[perKg] : settings.manual_macro_calories[key]);
    if (value === null || value <= 0) {
      missing.push(label);
      continue;
    }
    const resolved = !byWeight || weightKg !== null;
    macros[label] = {
      gramos: resolved ? roundNutritionValue(plan.macroGrams[key]) : null,
      calorias_kcal: resolved ? roundNutritionValue(plan.macroCalories[key]) : null,
      ...(byWeight ? { gramos_por_kg: value } : {}),
    };
  }

  const hasMacros = Object.keys(macros).length > 0;
  // «Mantenimiento» es el valor de fábrica: por sí solo no dice que el usuario lo eligiera.
  if (plan.dailyCaloriesTarget === null && !hasMacros && settings.goal === "maintain") {
    return {
      configurado: false,
      mensaje:
        "Sin objetivo configurado: el usuario no ha puesto calorías ni macros en Ajustes > Dieta. " +
        "Díselo; si das una referencia general, deja claro que no es su objetivo.",
    };
  }

  const warnings: string[] = [];
  if (byWeight && hasMacros && weightKg === null) {
    warnings.push("No hay ningún peso registrado: no se pueden calcular los gramos diarios. Pide al usuario su peso.");
  }
  if (plan.budgetStatus === "exceeded") {
    warnings.push(`Los macros suman ${roundNutritionValue(plan.excessCalories)} kcal más que el objetivo de calorías.`);
  }
  return {
    configurado: true,
    objetivo: GOAL_LABELS[settings.goal],
    calorias_diarias_kcal: plan.dailyCaloriesTarget,
    reparto_macros: byWeight ? "por_peso_corporal" : "calorias_por_macro",
    macros_diarios: macros,
    ...(weighed && weightKg !== null ? { peso_usado: { kg: weightKg, fecha: weighed.measured_on } } : {}),
    sin_configurar: missing,
    ...(warnings.length > 0 ? { avisos: warnings } : {}),
  };
}
