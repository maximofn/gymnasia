/**
 * Qué datos hacen falta para una rutina o una dieta y cuáles faltan (GYM-376,
 * ticket para definir qué datos necesita Coach y detectar los que faltan).
 *
 * Módulo puro: no lee el almacén, no escribe y no llama al proveedor. Devuelve
 * solo el estado de cada dato, nunca su valor, para que se pueda saber que un
 * dato sensible existe sin exponerlo.
 *
 * Presupuesto, suplementos y alimentos favoritos no están en la lista: solo
 * cuentan si el usuario los menciona, así que nunca se preguntan.
 */
import { normalizeDietSettings, parseNonNegativeNumberInput, type DietSettings } from "../diet/model";
import { prepareMeasurementHistory, type Measurement } from "../measurements/measurementContract";
import { isCivilDate, sanitizePersonalDataFields, type PersonalDataField } from "./personalData";

export const USER_PROFILE_SCHEMA_VERSION = 1;

/** Días durante los que un peso sirve para calcular calorías sin reconfirmarlo. */
export const WEIGHT_FRESH_DAYS = 30;

export type ProfilePurpose = "training" | "diet";

/**
 * Datos que solo se piden si el plan concreto los necesita:
 * - `energy_targets`: hay que calcular calorías o macros. Solo afecta a la dieta.
 * - `health_screening`: lo exige la política sanitaria. En la dieta se activa
 *   solo si el objetivo guardado es perder grasa.
 */
export type ProfileNeed = "energy_targets" | "health_screening";

export const PROFILE_DATUM_IDS = [
  "main_goal",
  "pain_limitations",
  "training_experience",
  "current_activity",
  "training_place_equipment",
  "training_days",
  "session_duration",
  "training_preferences",
  "avoided_exercises",
  "diet_goal",
  "allergies_intolerances",
  "diet_type",
  "disliked_foods",
  "meal_schedule",
  "cooking_resources",
  "eating_out",
  "birth_date",
  "sex",
  "height",
  "weight",
  "activity_level",
  "pregnancy_breastfeeding",
  "medical_conditions",
  "medication",
  "eating_disorder_history",
] as const;
export type ProfileDatumId = (typeof PROFILE_DATUM_IDS)[number];

/**
 * Datos que viven en los ajustes de dieta o en las mediciones. Un recuerdo que
 * hable de ellos se ignora: cada dato tiene una sola fuente.
 */
const APP_DATA = ["diet_goal", "birth_date", "sex", "height", "weight", "activity_level"] as const;
type AppDatumId = (typeof APP_DATA)[number];
type MemoryDatumId = Exclude<ProfileDatumId, AppDatumId>;

/**
 * Nombres habituales de los recuerdos anteriores a la etiqueta, ya normalizados.
 * Tienen que coincidir enteros, y aun así el dato solo queda por reconfirmar.
 */
const LEGACY_KEYS: Record<MemoryDatumId, readonly string[]> = {
  main_goal: ["objetivo", "objetivo principal", "objetivo fitness"],
  pain_limitations: ["lesion", "lesiones", "limitaciones", "limitaciones fisicas", "molestias"],
  training_experience: ["experiencia", "experiencia entrenando", "nivel de experiencia"],
  current_activity: ["actividad actual", "actividad fisica actual"],
  training_place_equipment: ["material", "material disponible", "equipamiento", "lugar de entrenamiento"],
  training_days: ["dias de entrenamiento", "dias por semana", "disponibilidad semanal"],
  session_duration: ["tiempo por sesion", "duracion de la sesion", "duracion de las sesiones"],
  training_preferences: ["preferencias de entrenamiento"],
  avoided_exercises: ["ejercicios a evitar", "ejercicios que evitar", "ejercicios que evita"],
  allergies_intolerances: ["alergia", "alergias", "alergias alimentarias", "alergias e intolerancias", "intolerancias"],
  diet_type: ["tipo de alimentacion", "tipo de dieta", "restricciones alimentarias"],
  disliked_foods: ["alimentos que no le gustan", "alimentos que evita", "alimentos a evitar"],
  meal_schedule: ["comidas al dia", "horario de comidas", "horarios de comidas"],
  cooking_resources: ["tiempo para cocinar", "medios para cocinar"],
  eating_out: ["comidas fuera", "comidas fuera de casa"],
  pregnancy_breastfeeding: ["embarazo", "lactancia", "embarazo o lactancia"],
  medical_conditions: ["enfermedad", "enfermedades", "condiciones medicas"],
  medication: ["medicacion", "medicamentos"],
  eating_disorder_history: ["antecedentes de trastorno alimentario"],
};

/** En el orden en que se preguntan. */
const MINIMUM_DATA: Record<ProfilePurpose, readonly ProfileDatumId[]> = {
  training: [
    "main_goal",
    "pain_limitations",
    "training_experience",
    "current_activity",
    "training_place_equipment",
    "training_days",
    "session_duration",
    "training_preferences",
    "avoided_exercises",
  ],
  diet: [
    "diet_goal",
    "allergies_intolerances",
    "diet_type",
    "disliked_foods",
    "meal_schedule",
    "cooking_resources",
    "eating_out",
  ],
};
const ENERGY_DATA: readonly ProfileDatumId[] = ["birth_date", "sex", "height", "weight", "activity_level"];
const HEALTH_DATA: Record<ProfilePurpose, readonly ProfileDatumId[]> = {
  training: ["birth_date", "pregnancy_breastfeeding", "medical_conditions", "medication"],
  diet: ["birth_date", "pregnancy_breastfeeding", "medical_conditions", "medication", "eating_disorder_history"],
};

/**
 * Recuerdo etiquetado con el dato que contiene. La etiqueta va en el recuerdo, y
 * no en un enlace aparte por `id`, porque las copias de seguridad no guardan los
 * `id`. Todavía no la escribe nadie: lo hará GYM-377 (ticket para la entrevista
 * de entrenamiento), que tendrá que conservarla en `canonicalField`.
 */
export type ProfileMemoryField = PersonalDataField & { profileDatum?: ProfileDatumId };

/** Lo que el usuario respondió sobre un dato, aparte de su valor. */
export type ProfileResolution = {
  /** `omitted`: no lo sabe o prefiere no decirlo. `confirmed`: lo guardado sigue siendo cierto. */
  status: "omitted" | "confirmed";
  /** Instante ISO de la respuesta, no anterior al guardado del dato que resuelve. */
  at: string;
};

export type UserProfileInput = {
  purpose: ProfilePurpose;
  needs?: readonly ProfileNeed[];
  /** `null` en cualquiera de las tres fuentes: no se ha podido leer. */
  memory: readonly ProfileMemoryField[] | null;
  dietSettings: DietSettings | null;
  measurements: readonly Measurement[] | null;
  resolutions?: Partial<Record<ProfileDatumId, ProfileResolution>>;
  now: Date;
};

export type ProfileDatumStatus = "known" | "unknown" | "omitted" | "reconfirm";

export type UserProfileAssessment = {
  schemaVersion: typeof USER_PROFILE_SCHEMA_VERSION;
  purpose: ProfilePurpose;
  /** Solo los datos que este plan necesita, en el orden en que se preguntan. */
  data: Array<{ id: ProfileDatumId; status: ProfileDatumStatus }>;
  missing: ProfileDatumId[];
  reconfirm: ProfileDatumId[];
  /** Ya no se preguntan, pero el plan tiene que advertir de que no se conocen. */
  omitted: ProfileDatumId[];
  nextQuestion: { id: ProfileDatumId; reason: "missing" | "reconfirm" } | null;
  readiness: "needs_answers" | "ready_with_omissions" | "complete";
};

/**
 * Lo que dice la fuente de un dato, antes de mirar qué respondió el usuario.
 * `since`: una respuesta anterior a ese instante no habla de este valor.
 */
type Evidence =
  | { status: "known" | "unknown" }
  | { status: "reconfirm"; since: number; validForDays?: number };

const KNOWN: Evidence = { status: "known" };
const UNKNOWN: Evidence = { status: "unknown" };
const DAY_MS = 86_400_000;

function isAppDatum(id: ProfileDatumId): id is AppDatumId {
  return (APP_DATA as readonly ProfileDatumId[]).includes(id);
}

/** Medianoche local de una fecha civil. */
function civilDateTime(date: string): number {
  return new Date(`${date}T00:00:00`).getTime();
}

function comparableKey(key: string): string {
  return key
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\s_-]+/g, " ")
    .trim();
}

type MemoryEntry = { field: PersonalDataField; datum: MemoryDatumId; tagged: boolean };

/** Los recuerdos con valor que se pueden atribuir a un dato. El resto no cuenta. */
function readMemory(memory: unknown): MemoryEntry[] {
  if (!Array.isArray(memory)) return [];
  return memory.flatMap((raw: unknown): MemoryEntry[] => {
    const [field] = sanitizePersonalDataFields([raw]);
    if (!field || field.value.trim() === "") return [];
    // El saneado descarta la etiqueta, que aún no forma parte del almacén.
    const tag = (raw as { profileDatum?: unknown }).profileDatum;
    const datum = PROFILE_DATUM_IDS.find((id) => id === tag);
    if (datum) return isAppDatum(datum) ? [] : [{ field, datum, tagged: true }];
    const key = comparableKey(field.key);
    const legacy = (Object.keys(LEGACY_KEYS) as MemoryDatumId[]).find((id) => LEGACY_KEYS[id].includes(key));
    return legacy ? [{ field, datum: legacy, tagged: false }] : [];
  });
}

function memoryEvidence(id: MemoryDatumId, memory: readonly MemoryEntry[], now: number): Evidence {
  // Un hecho puntual ya terminado no dice nada de la situación actual.
  const current = memory.filter((entry) => entry.datum === id && entry.field.endedOn === undefined);
  const doubtful = current.filter((entry) => !entry.tagged || entry.field.kind === "event");
  if (doubtful.length > 0) {
    // Un hecho abierto manda sobre lo que ya constaba: puede haberlo cambiado.
    const since = doubtful.map(({ field }) => (
      field.recordedAt ? Date.parse(field.recordedAt) : field.occurredOn ? civilDateTime(field.occurredOn) : 0
    ));
    // Con una fecha futura ninguna respuesta serviría y se preguntaría sin fin.
    return { status: "reconfirm", since: Math.min(now, Math.max(...since)) };
  }
  return current.length > 0 ? KNOWN : UNKNOWN;
}

function isPositiveNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function appEvidence(
  id: AppDatumId,
  settings: DietSettings | null,
  measurements: readonly Measurement[],
  now: number,
): Evidence {
  switch (id) {
    case "diet_goal":
      if (!settings) return UNKNOWN;
      // «Mantenimiento» es el valor de fábrica: puede que nadie lo eligiera.
      return settings.goal === "maintain" ? { status: "reconfirm", since: 0 } : KNOWN;
    case "birth_date":
      return isCivilDate(settings?.birth_date) && civilDateTime(settings.birth_date) <= now ? KNOWN : UNKNOWN;
    case "sex":
      return settings?.sex ? KNOWN : UNKNOWN;
    case "activity_level":
      return settings?.activity_level ? KNOWN : UNKNOWN;
    case "height":
      return isPositiveNumber(parseNonNegativeNumberInput(settings?.height_cm ?? ""))
        || measurements.some((measurement) => isPositiveNumber(measurement.height_cm))
        ? KNOWN
        : UNKNOWN;
    case "weight": {
      const latest = prepareMeasurementHistory(measurements).latestWeightMeasurement;
      if (!latest || !isPositiveNumber(latest.weight_kg)) return UNKNOWN;
      const measuredAt = isCivilDate(latest.measured_on) ? civilDateTime(latest.measured_on) : 0;
      return isFresh(measuredAt, now, WEIGHT_FRESH_DAYS)
        ? KNOWN
        : { status: "reconfirm", since: measuredAt, validForDays: WEIGHT_FRESH_DAYS };
    }
  }
}

/** Días de calendario: un cambio de hora no adelanta ni atrasa la caducidad. */
function isFresh(at: number, now: number, days: number): boolean {
  const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  return Math.round((startOfDay(now) - startOfDay(at)) / DAY_MS) <= days;
}

function resolveStatus(
  evidence: Evidence,
  resolution: ProfileResolution | undefined,
  now: number,
): ProfileDatumStatus {
  if (evidence.status !== "reconfirm") {
    // Omitir nunca equivale a «no tiene»: el dato sigue sin conocerse.
    return evidence.status === "unknown" && resolution?.status === "omitted" ? "omitted" : evidence.status;
  }
  const at = resolution ? Date.parse(resolution.at) : NaN;
  if (!resolution || !(at >= evidence.since)) return "reconfirm";
  if (resolution.status === "omitted") return "omitted";
  if (resolution.status !== "confirmed") return "reconfirm";
  return evidence.validForDays === undefined || isFresh(at, now, evidence.validForDays) ? "known" : "reconfirm";
}

function requiredData(
  purpose: ProfilePurpose,
  needs: readonly ProfileNeed[],
  settings: DietSettings | null,
): ProfileDatumId[] {
  const energy = purpose === "diet" && needs.includes("energy_targets");
  // La política sanitaria lo exige antes de personalizar una pérdida de peso, así
  // que no depende de que quien llama se acuerde de pedirlo.
  const health = needs.includes("health_screening") || (purpose === "diet" && settings?.goal === "cut");
  return [...new Set([
    ...MINIMUM_DATA[purpose],
    ...(energy ? ENERGY_DATA : []),
    ...(health ? HEALTH_DATA[purpose] : []),
  ])];
}

/** Qué se sabe para este plan, qué falta y qué preguntar a continuación. */
export function assessUserProfile(input: UserProfileInput): UserProfileAssessment {
  const now = input.now.getTime();
  const settings = input.dietSettings ? normalizeDietSettings(input.dietSettings) : null;
  const memory = readMemory(input.memory);
  const measurements = input.measurements ?? [];

  const data = requiredData(input.purpose, input.needs ?? [], settings).map((id) => {
    const evidence = isAppDatum(id)
      ? appEvidence(id, settings, measurements, now)
      : memoryEvidence(id, memory, now);
    return { id, status: resolveStatus(evidence, input.resolutions?.[id], now) };
  });
  const withStatus = (status: ProfileDatumStatus) => (
    data.filter((datum) => datum.status === status).map((datum) => datum.id)
  );
  const next = data.find((datum) => datum.status === "unknown" || datum.status === "reconfirm");
  const omitted = withStatus("omitted");
  return {
    schemaVersion: USER_PROFILE_SCHEMA_VERSION,
    purpose: input.purpose,
    data,
    missing: withStatus("unknown"),
    reconfirm: withStatus("reconfirm"),
    omitted,
    nextQuestion: next ? { id: next.id, reason: next.status === "unknown" ? "missing" : "reconfirm" } : null,
    readiness: next ? "needs_answers" : omitted.length > 0 ? "ready_with_omissions" : "complete",
  };
}
