/**
 * Identificadores de los datos del perfil y lo que el usuario respondió sobre
 * ellos. Aparte de `userProfile.ts` porque también los usa el almacén de memoria.
 *
 * Los `id` se guardan en el dispositivo. Una app anterior no reconocería uno
 * nuevo y daría la memoria por dañada: al añadir uno hay que subir
 * `PERSONAL_DATA_SCHEMA_VERSION`.
 */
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
const APP_DATUM_IDS = ["diet_goal", "birth_date", "sex", "height", "weight", "activity_level"] as const;
export type AppDatumId = (typeof APP_DATUM_IDS)[number];
export type MemoryDatumId = Exclude<ProfileDatumId, AppDatumId>;

export function isAppDatumId(id: ProfileDatumId): id is AppDatumId {
  return (APP_DATUM_IDS as readonly ProfileDatumId[]).includes(id);
}

export const MEMORY_DATUM_IDS = PROFILE_DATUM_IDS.filter((id): id is MemoryDatumId => !isAppDatumId(id));

/** Los que solo puede cambiar el usuario, en Ajustes → Dieta: Coach no tiene tool para ellos. */
export function isSettingsDatumId(id: ProfileDatumId): boolean {
  return id === "birth_date" || id === "sex" || id === "activity_level";
}

export function isProfileDatumId(value: unknown): value is ProfileDatumId {
  return PROFILE_DATUM_IDS.includes(value as ProfileDatumId);
}

/** Lo que el usuario respondió sobre un dato, aparte de su valor. */
export type ProfileResolution = {
  /** `omitted`: no lo sabe o prefiere no decirlo. `confirmed`: lo guardado sigue siendo cierto. */
  status: "omitted" | "confirmed";
  /** Instante ISO de la respuesta, no anterior al guardado del dato que resuelve. */
  at: string;
};

export type ProfileResolutions = Partial<Record<ProfileDatumId, ProfileResolution>>;

/**
 * Se queda con las respuestas bien formadas. Perder una solo hace que se vuelva
 * a preguntar, así que una mal formada no da la memoria por dañada.
 */
export function sanitizeProfileResolutions(input: unknown): ProfileResolutions {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const candidate = input as Record<string, unknown>;
  const resolutions: ProfileResolutions = {};
  for (const id of PROFILE_DATUM_IDS) {
    if (!Object.hasOwn(candidate, id)) continue;
    const { status, at } = (candidate[id] ?? {}) as Record<string, unknown>;
    if ((status === "omitted" || status === "confirmed") && typeof at === "string" && !Number.isNaN(Date.parse(at))) {
      resolutions[id] = { status, at };
    }
  }
  return resolutions;
}
