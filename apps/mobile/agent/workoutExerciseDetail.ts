/**
 * Detalle por ejercicio de los entrenamientos hechos, para Coach (GYM-278,
 * ticket para exponer a Coach el detalle de ejercicios de los entrenos).
 *
 * Sale de la foto que la app guarda al terminar cada sesión. Las cifras se
 * calculan aquí para que el modelo no sume ni compare por su cuenta, y el
 * volumen usa la misma función que la pantalla de historial.
 */
import { isCompoundSeriesType, type SeriesType } from "../training/seriesContract";
import { summarizeWorkoutEfforts } from "../training/workoutExecution";
import type { WorkoutPrescriptionSnapshot } from "../training/workoutHistory";

/** Una o varias series seguidas e idénticas. */
export type ExerciseSetGroup = {
  veces: number;
  repeticiones: number | null;
  kg: number | null;
  tipo: SeriesType;
  completada: boolean;
  mini_serie?: true;
};

export type ExerciseBestSet = { kg: number | null; repeticiones: number | null };

export type ExerciseSessionDetail = {
  series: ExerciseSetGroup[];
  /** Serie completada con más peso (a igual peso, más repeticiones), sin contar el calentamiento. */
  mejor_serie: ExerciseBestSet | null;
  volumen_kg: number;
  repeticiones: number;
};

export type NamedExerciseDetail = { nombre: string } & ExerciseSessionDetail;

export type ExerciseProgress = {
  primero: { fecha: string } & ExerciseBestSet;
  ultimo: { fecha: string } & ExerciseBestSet;
  diferencia_kg: number | null;
  diferencia_repeticiones: number | null;
};

export type ExercisePeriodDetail = {
  nombre: string;
  sesiones: Array<{ fecha: string; rutina: string; estado: "completado" | "parcial" } & ExerciseSessionDetail>;
  mejor_serie: ({ fecha: string } & ExerciseBestSet) | null;
  progreso: ExerciseProgress | null;
  volumen_total_kg: number;
  repeticiones_totales: number;
};

type RawSet = {
  reps: number | null;
  kg: number | null;
  type: SeriesType;
  completed: boolean;
  mini: boolean;
};

const IGNORED_SEARCH_WORDS = new Set(["a", "al", "con", "de", "del", "el", "en", "la", "las", "los", "para", "por", "y"]);

export function exerciseNameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function searchWords(text: string): string[] {
  return exerciseNameKey(text)
    .split(" ")
    .filter((word) => word && !IGNORED_SEARCH_WORDS.has(word))
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));
}

/** «press de banca» encuentra «Press banca»; «sentadillas» encuentra «Sentadilla». */
export function exerciseMatchesQuery(name: string, query: string): boolean {
  const wanted = searchWords(query);
  if (wanted.length === 0) return false;
  const available = searchWords(name);
  return wanted.every((word) => available.some((candidate) => candidate.startsWith(word)));
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function groupSets(sets: readonly RawSet[]): ExerciseSetGroup[] {
  const groups: ExerciseSetGroup[] = [];
  for (const set of sets) {
    const last = groups.at(-1);
    if (
      last
      && last.repeticiones === set.reps
      && last.kg === set.kg
      && last.tipo === set.type
      && last.completada === set.completed
      && Boolean(last.mini_serie) === set.mini
    ) {
      last.veces += 1;
      continue;
    }
    groups.push({
      veces: 1,
      repeticiones: set.reps,
      kg: set.kg,
      tipo: set.type,
      completada: set.completed,
      ...(set.mini ? { mini_serie: true as const } : {}),
    });
  }
  return groups;
}

function isBetter(candidate: ExerciseBestSet, current: ExerciseBestSet | null): boolean {
  if (!current) return true;
  const kgDifference = (candidate.kg ?? 0) - (current.kg ?? 0);
  return kgDifference > 0 || (kgDifference === 0 && (candidate.repeticiones ?? 0) > (current.repeticiones ?? 0));
}

function bestSet(sets: readonly RawSet[]): ExerciseBestSet | null {
  let best: ExerciseBestSet | null = null;
  for (const set of sets) {
    if (!set.completed || set.type === "warmup") continue;
    if (set.reps === null && set.kg === null) continue;
    const candidate = { kg: set.kg, repeticiones: set.reps };
    if (isBetter(candidate, best)) best = candidate;
  }
  return best;
}

/**
 * Ejercicios de una sesión, en su orden. Un ejercicio repetido se junta, y los
 * que acompañan a otro en una superserie salen con su propio nombre.
 */
export function listSessionExercises(snapshot: WorkoutPrescriptionSnapshot): NamedExerciseDetail[] {
  const byKey = new Map<string, { nombre: string; sets: RawSet[] }>();
  const add = (name: string, set: RawSet) => {
    const key = exerciseNameKey(name) || name;
    const entry = byKey.get(key) ?? { nombre: name, sets: [] };
    entry.sets.push(set);
    byKey.set(key, entry);
  };
  for (const exercise of snapshot.exercises) {
    for (const series of exercise.series) {
      add(exercise.name, {
        reps: series.reps,
        kg: series.weight_kg,
        type: series.type,
        completed: series.completed,
        mini: false,
      });
      for (const sub of series.sub_series) {
        // En una superserie sin nombre no sabemos qué ejercicio era: no se le
        // pueden atribuir esos kilos al principal.
        const name = sub.exercise_name
          ?? (series.type === "superset" ? `Ejercicio sin nombre (superserie con ${exercise.name})` : exercise.name);
        add(name, {
          reps: sub.reps,
          kg: sub.weight_kg,
          type: series.type,
          completed: sub.completed,
          mini: isCompoundSeriesType(series.type) && series.type !== "superset",
        });
      }
    }
  }
  return [...byKey.values()].map(({ nombre, sets }) => {
    const summary = summarizeWorkoutEfforts(sets.map((set, index) => ({
      key: String(index),
      kind: "primary" as const,
      reps: set.reps,
      weightKg: set.kg,
      completed: set.completed,
    })));
    return {
      nombre,
      series: groupSets(sets),
      mejor_serie: bestSet(sets),
      volumen_kg: summary.totalVolumeKg,
      repeticiones: summary.totalReps,
    };
  });
}

export type ExerciseHistorySession = {
  fecha: string;
  rutina: string;
  estado: "completado" | "parcial";
  snapshot: WorkoutPrescriptionSnapshot | null;
};

function buildProgress(sessions: ExercisePeriodDetail["sesiones"]): ExerciseProgress | null {
  const points = sessions.flatMap(({ fecha, mejor_serie }) => (mejor_serie ? [{ fecha, ...mejor_serie }] : []));
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < 2) return null;
  const difference = (from: number | null, to: number | null) => (
    from === null || to === null ? null : round(to - from)
  );
  return {
    primero: first,
    ultimo: last,
    diferencia_kg: difference(first.kg, last.kg),
    diferencia_repeticiones: difference(first.repeticiones, last.repeticiones),
  };
}

/** Las sesiones deben llegar ordenadas de la más antigua a la más reciente. */
export function buildExerciseHistory(
  sessions: readonly ExerciseHistorySession[],
  query: string,
): { ejercicios: ExercisePeriodDetail[]; ejercicios_del_periodo?: string[]; sesiones_sin_detalle: number } {
  const matches = new Map<string, ExercisePeriodDetail>();
  const allNames = new Map<string, string>();
  for (const session of sessions) {
    if (!session.snapshot) continue;
    for (const { nombre, ...detail } of listSessionExercises(session.snapshot)) {
      const key = exerciseNameKey(nombre) || nombre;
      allNames.set(key, nombre);
      if (!exerciseMatchesQuery(nombre, query)) continue;
      const entry = matches.get(key) ?? {
        nombre,
        sesiones: [],
        mejor_serie: null,
        progreso: null,
        volumen_total_kg: 0,
        repeticiones_totales: 0,
      };
      entry.nombre = nombre;
      entry.sesiones.push({ fecha: session.fecha, rutina: session.rutina, estado: session.estado, ...detail });
      if (detail.mejor_serie && isBetter(detail.mejor_serie, entry.mejor_serie)) {
        entry.mejor_serie = { fecha: session.fecha, ...detail.mejor_serie };
      }
      entry.volumen_total_kg = round(entry.volumen_total_kg + detail.volumen_kg);
      entry.repeticiones_totales += detail.repeticiones;
      matches.set(key, entry);
    }
  }
  const ejercicios = [...matches.values()].map((entry) => ({ ...entry, progreso: buildProgress(entry.sesiones) }));
  return {
    ejercicios,
    // Sin coincidencias, los nombres reales permiten corregir la búsqueda.
    ...(ejercicios.length === 0 ? { ejercicios_del_periodo: [...allNames.values()] } : {}),
    sesiones_sin_detalle: sessions.filter((session) => !session.snapshot).length,
  };
}
