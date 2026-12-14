import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { buildWorkoutExercisePeriod, buildWorkoutPeriod, validatePeriod, type ValidatedPeriod } from "./periodReads";
import { exerciseMatchesQuery, listSessionExercises } from "./workoutExerciseDetail";
import { SERIES_TYPES, isCompoundSeriesType } from "../training/seriesContract";
import {
  summarizeWorkoutPrescriptionSnapshot,
  type WorkoutPrescriptionSeriesSnapshot,
  type WorkoutPrescriptionSnapshot,
  type WorkoutSessionSummary,
} from "../training/workoutHistory";

type SeriesInput = Partial<WorkoutPrescriptionSeriesSnapshot>;

function series(values: SeriesInput = {}): WorkoutPrescriptionSeriesSnapshot {
  return {
    type: "normal",
    reps: 8,
    weight_kg: 60,
    rest_seconds: 90,
    tempo_contraction: null,
    tempo_pause: null,
    tempo_relaxation: null,
    completed: true,
    sub_series: [],
    ...values,
  };
}

function snapshot(exercises: Record<string, SeriesInput[]>): WorkoutPrescriptionSnapshot {
  return {
    schema_version: 1,
    execution_schema_version: 1,
    weight_unit: "kg",
    exercises: Object.entries(exercises).map(([name, list]) => ({ name, series: list.map(series) })),
  } as WorkoutPrescriptionSnapshot;
}

function session(
  month: number,
  day: number,
  prescription: WorkoutPrescriptionSnapshot | null,
  values: Partial<WorkoutSessionSummary> = {},
): WorkoutSessionSummary {
  const totals = prescription ? summarizeWorkoutPrescriptionSnapshot(prescription) : null;
  return {
    id: `s_${month}_${day}`,
    template_id: "tpl",
    template_name: "Empuje",
    finished_at: new Date(2026, month - 1, day, 19).toISOString(),
    elapsed_seconds: 3300,
    completion_status: "completed",
    prescription_snapshot: prescription,
    completed_effort_count: totals?.completedEffortCount ?? 1,
    total_effort_count: totals?.totalEffortCount ?? 1,
    total_volume_kg: totals?.totalVolumeKg ?? 100,
    total_reps: totals?.totalReps ?? 10,
    ...values,
  } as WorkoutSessionSummary;
}

function period(from: string, to: string): ValidatedPeriod {
  const result = validatePeriod(from, to, 366);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function bench(kg: number): WorkoutPrescriptionSnapshot {
  const set = { weight_kg: kg };
  return snapshot({ "Press banca": [set, set, set, set], "Press militar": [{ weight_kg: 40, reps: 10 }] });
}

// Misma progresión que la tarea T02 de docs/agent-patterns/react-baseline.
const BENCH_HISTORY = [
  session(11, 19, bench(70)),
  session(10, 29, bench(65)),
  session(11, 12, bench(67.5)),
  session(11, 5, bench(67.5)),
];

describe("buildWorkoutExercisePeriod", () => {
  it("responde al progreso en press banca de las últimas 4 semanas: 65 → 70 kg", () => {
    const result = buildWorkoutExercisePeriod(BENCH_HISTORY, period("2026-10-29", "2026-11-25"), "press de banca");
    expect(result.ejercicios).toHaveLength(1);
    expect(result.ejercicios[0]).toMatchObject({
      nombre: "Press banca",
      progreso: {
        primero: { fecha: "2026-10-29", kg: 65, repeticiones: 8 },
        ultimo: { fecha: "2026-11-19", kg: 70, repeticiones: 8 },
        diferencia_kg: 5,
        diferencia_repeticiones: 0,
      },
      mejor_serie: { fecha: "2026-11-19", kg: 70 },
      volumen_total_kg: 8640,
      repeticiones_totales: 128,
    });
    expect(result.ejercicios[0]!.sesiones[0]!.series).toEqual([
      { veces: 4, repeticiones: 8, kg: 65, tipo: "normal", completada: true },
    ]);
  });

  it("limitado a noviembre no cuenta el entreno de octubre", () => {
    const result = buildWorkoutExercisePeriod(BENCH_HISTORY, period("2026-11-01", "2026-11-25"), "press banca");
    expect(result.ejercicios[0]!.progreso).toMatchObject({ primero: { kg: 67.5 }, ultimo: { kg: 70 }, diferencia_kg: 2.5 });
  });

  it("separa los ejercicios que comparten palabras y no da progreso con una sola sesión", () => {
    const result = buildWorkoutExercisePeriod([BENCH_HISTORY[0]!], period("2026-11-01", "2026-11-25"), "press");
    expect(result.ejercicios.map((entry) => entry.nombre)).toEqual(["Press banca", "Press militar"]);
    expect(result.ejercicios.every((entry) => entry.progreso === null)).toBe(true);
  });

  it("sin coincidencias devuelve los nombres que sí hay", () => {
    const result = buildWorkoutExercisePeriod(BENCH_HISTORY, period("2026-11-01", "2026-11-25"), "bench press");
    expect(result.ejercicios).toEqual([]);
    expect(result.ejercicios_del_periodo).toEqual(["Press banca", "Press militar"]);
  });

  it("un periodo vacío o con entrenos antiguos sin detalle no inventa nada", () => {
    expect(buildWorkoutExercisePeriod([], period("2026-11-01", "2026-11-25"), "press")).toMatchObject({
      ejercicios: [], ejercicios_del_periodo: [], sesiones_del_periodo: 0, sesiones_sin_detalle: 0,
    });
    expect(buildWorkoutExercisePeriod([session(11, 3, null)], period("2026-11-01", "2026-11-25"), "press")).toMatchObject({
      ejercicios: [], sesiones_del_periodo: 1, sesiones_sin_detalle: 1,
    });
  });

  it("en una sesión parcial las series sin completar se ven pero no cuentan", () => {
    const partial = session(11, 3, snapshot({
      "Press banca": [{ weight_kg: 60 }, { weight_kg: 100, completed: false }],
    }), { completion_status: "partial" });
    const entry = buildWorkoutExercisePeriod([partial], period("2026-11-01", "2026-11-25"), "banca").ejercicios[0]!;
    expect(entry.sesiones[0]).toMatchObject({ estado: "parcial", volumen_kg: 480, mejor_serie: { kg: 60 } });
    expect(entry.sesiones[0]!.series).toContainEqual({ veces: 1, repeticiones: 8, kg: 100, tipo: "normal", completada: false });
  });

  it("con peso corporal compara repeticiones y no inventa kilos", () => {
    const pullUps = (reps: number) => snapshot({ Dominadas: [{ reps, weight_kg: null }] });
    const result = buildWorkoutExercisePeriod(
      [session(11, 3, pullUps(6)), session(11, 10, pullUps(9))], period("2026-11-01", "2026-11-25"), "dominada",
    );
    expect(result.ejercicios[0]!.progreso).toMatchObject({ diferencia_kg: null, diferencia_repeticiones: 3 });
  });
});

describe("listSessionExercises", () => {
  it("el calentamiento suma volumen pero nunca es la mejor serie", () => {
    const [entry] = listSessionExercises(snapshot({ Sentadilla: [{ type: "warmup", weight_kg: 100, reps: 5 }, { weight_kg: 80 }] }));
    expect(entry).toMatchObject({ mejor_serie: { kg: 80, repeticiones: 8 }, volumen_kg: 1140 });
  });

  it("separa los ejercicios de una superserie y conserva las mini-series de un drop-set", () => {
    const sub = (exercise_name: string | null, weight_kg: number) => ({ exercise_name, reps: 10, weight_kg, rest_seconds: 0, completed: true });
    const result = listSessionExercises(snapshot({
      "Press banca": [
        { type: "superset", sub_series: [sub("Remo con barra", 50), sub(null, 200)] },
        { type: "dropset", sub_series: [sub(null, 40)] },
      ],
    }));
    expect(result.map((entry) => [entry.nombre, entry.volumen_kg])).toEqual([
      ["Press banca", 1360],
      ["Remo con barra", 500],
      ["Ejercicio sin nombre (superserie con Press banca)", 2000],
    ]);
    expect(result[0]!.mejor_serie).toEqual({ kg: 60, repeticiones: 8 });
    expect(result[0]!.series).toContainEqual({ veces: 1, repeticiones: 10, kg: 40, tipo: "dropset", completada: true, mini_serie: true });
  });
});

describe("buildWorkoutPeriod con detalle", () => {
  it("solo añade ejercicios si se piden, y null cuando el entreno no los guardó", () => {
    const history = [session(11, 3, null), session(11, 5, bench(60))];
    const plain = buildWorkoutPeriod(history, period("2026-11-01", "2026-11-25"));
    expect(Object.keys(plain).sort()).toEqual(["from", "resumen", "sesiones", "to"]);
    expect(plain.sesiones.every((entry) => !("ejercicios" in entry))).toBe(true);
    const detailed = buildWorkoutPeriod(history, period("2026-11-01", "2026-11-25"), { includeExercises: true });
    expect(detailed.sesiones[0]!.ejercicios).toBeNull();
    expect(detailed.sesiones[1]!.ejercicios!.map((entry) => entry.nombre)).toEqual(["Press banca", "Press militar"]);
  });
});

describe("exerciseMatchesQuery", () => {
  it.each([
    ["Press banca", "press de banca", true],
    ["Sentadilla", "Sentadillas", true],
    ["Jalón al pecho", "jalon pecho", true],
    ["Press militar", "press banca", false],
    ["Press banca", "de la", false],
  ])("%s / %s → %s", (name, query, expected) => {
    expect(exerciseMatchesQuery(name, query)).toBe(expected);
  });
});

describe("propiedades (property-based)", () => {
  const subArb = fc.record({
    exercise_name: fc.constantFrom(null, "Remo", "Curl"),
    reps: fc.option(fc.integer({ min: 0, max: 30 })),
    weight_kg: fc.option(fc.integer({ min: 0, max: 400 }).map((value) => value / 2)),
    rest_seconds: fc.constant(null),
    completed: fc.boolean(),
  });
  const seriesArb = fc.record({
    type: fc.constantFrom(...SERIES_TYPES),
    reps: fc.option(fc.integer({ min: 0, max: 30 })),
    weight_kg: fc.option(fc.integer({ min: 0, max: 400 }).map((value) => value / 2)),
    completed: fc.boolean(),
    sub_series: fc.array(subArb, { maxLength: 3 }),
  }).map((value) => series({ ...value, sub_series: isCompoundSeriesType(value.type) ? value.sub_series : [] }));
  const snapshotArb = fc.array(fc.record({
    name: fc.constantFrom("Press banca", "Remo", "Sentadilla"),
    series: fc.array(seriesArb, { maxLength: 5 }),
  }), { maxLength: 5 }).map((exercises) => ({ ...snapshot({}), exercises }));

  it("el volumen y las repeticiones por ejercicio suman los de la sesión", () => {
    fc.assert(fc.property(snapshotArb, (value) => {
      const entries = listSessionExercises(value);
      const total = summarizeWorkoutPrescriptionSnapshot(value);
      expect(entries.reduce((sum, entry) => sum + entry.volumen_kg, 0)).toBeCloseTo(total.totalVolumeKg, 5);
      expect(entries.reduce((sum, entry) => sum + entry.repeticiones, 0)).toBe(total.totalReps);
    }));
  });

  it("nunca devuelve sesiones de fuera del periodo ni ejercicios que no encajan", () => {
    fc.assert(fc.property(fc.array(fc.tuple(fc.integer({ min: 1, max: 30 }), snapshotArb)), (days) => {
      const history = days.map(([day, value]) => session(11, day, value));
      const result = buildWorkoutExercisePeriod(history, period("2026-11-08", "2026-11-14"), "remo");
      for (const entry of result.ejercicios) {
        expect(entry.nombre).toContain("Remo");
        for (const { fecha } of entry.sesiones) expect(fecha >= "2026-11-08" && fecha <= "2026-11-14").toBe(true);
      }
    }));
  });
});
