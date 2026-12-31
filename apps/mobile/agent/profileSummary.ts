/**
 * Resumen confirmado del perfil (GYM-379, ticket para revisar, corregir y fijar
 * el perfil de cada plan).
 *
 * Antes de crear un plan el usuario ve lo que se va a usar y lo confirma. Lo
 * confirmado queda guardado, uno por tipo de plan, junto a la memoria. El plan
 * solo vale mientras los datos actuales sean los confirmados: si cambia uno que
 * ese plan usa, hay que volver a confirmarlo.
 */
import { DIET_GOAL_LABELS, type DietSettings } from "../diet/model";
import type { Measurement } from "../measurements/measurementContract";
import { plainPersonalDataFields, type PersonalDataField, type PersonalDataStore } from "./personalData";
import {
  CONFIRMED_PROFILE_SCHEMA_VERSION,
  isAppDatumId,
  type ConfirmedDatum,
  type ConfirmedProfile,
  type ConfirmedProfiles,
  type ProfileDatumId,
  type ProfilePurpose,
  type ProfileResolutions,
} from "./profileDatum";
import { assessUserProfile, ENERGY_DATA, profileDatumOf, profileDatumValues, WEIGHT_FRESH_DAYS } from "./userProfile";

/** De dónde sale el perfil, leído todo a la vez. */
export type ProfileSources = {
  memory: readonly PersonalDataField[];
  resolutions: ProfileResolutions;
  confirmed: ConfirmedProfiles;
  /** `null`: no se han podido leer. */
  dietSettings: DietSettings | null;
  measurements: readonly Measurement[] | null;
};

export type ProfileSummaryItem = ConfirmedDatum & {
  label: string;
  /** Lo que lee el usuario: su valor o qué pasa si no se conoce. */
  text: string;
  /** Distinto de lo que confirmó la última vez. */
  changed: boolean;
};

export type ProfileSummary = {
  purpose: ProfilePurpose;
  /**
   * `incomplete`: quedan preguntas por hacer. `unconfirmed`: nunca lo confirmó.
   * `changed`: algo ha cambiado desde que lo hizo.
   */
  state: "incomplete" | "unconfirmed" | "changed" | "confirmed";
  confirmedAt?: string;
  items: ProfileSummaryItem[];
};

const COPY: Record<ProfileDatumId, { label: string; ifOmitted: string }> = {
  main_goal: { label: "Objetivo", ifOmitted: "la rutina será general" },
  pain_limitations: { label: "Dolor, lesiones o limitaciones", ifOmitted: "la rutina será prudente, sin dar por hecho que no te duele nada" },
  training_experience: { label: "Experiencia", ifOmitted: "la rutina será de nivel principiante" },
  current_activity: { label: "Actividad actual", ifOmitted: "empezarás con poco volumen" },
  training_place_equipment: { label: "Lugar y material", ifOmitted: "los ejercicios serán sin material" },
  training_days: { label: "Días por semana", ifOmitted: "serán pocos días, fáciles de ampliar" },
  session_duration: { label: "Tiempo por sesión", ifOmitted: "las sesiones serán cortas" },
  training_preferences: { label: "Qué te gusta al entrenar", ifOmitted: "no se adaptará a tus gustos" },
  avoided_exercises: { label: "Ejercicios que evitar", ifOmitted: "puede incluir alguno que no te guste" },
  diet_goal: { label: "Objetivo de la dieta", ifOmitted: "no buscará un cambio de peso" },
  allergies_intolerances: { label: "Alergias e intolerancias", ifOmitted: "la dieta no las tiene en cuenta; revisa cada alimento" },
  diet_type: { label: "Tipo de alimentación", ifOmitted: "puede incluir alimentos que no comes" },
  disliked_foods: { label: "Alimentos que no quieres", ifOmitted: "puede incluir alguno que no te guste" },
  meal_schedule: { label: "Comidas y horarios", ifOmitted: "tendrá un reparto habitual" },
  cooking_resources: { label: "Tiempo y medios para cocinar", ifOmitted: "los platos serán sencillos" },
  eating_out: { label: "Comidas fuera de casa", ifOmitted: "no se adaptará a comer fuera" },
  birth_date: { label: "Fecha de nacimiento", ifOmitted: "sin metas de peso ni calorías" },
  sex: { label: "Sexo", ifOmitted: "sin cifras de calorías" },
  height: { label: "Altura", ifOmitted: "sin cifras de calorías" },
  weight: { label: "Peso", ifOmitted: "sin cifras de calorías" },
  activity_level: { label: "Nivel de actividad", ifOmitted: "sin cifras de calorías" },
  pregnancy_breastfeeding: { label: "Embarazo o lactancia", ifOmitted: "sin metas de peso ni calorías" },
  medical_conditions: { label: "Enfermedades", ifOmitted: "la propuesta será general; consúltala con un profesional" },
  medication: { label: "Medicación", ifOmitted: "la propuesta será general; consúltala con un profesional" },
  eating_disorder_history: { label: "Antecedentes de trastorno alimentario", ifOmitted: "sin metas de peso ni calorías" },
};

const CODE_LABELS: Partial<Record<ProfileDatumId, Record<string, string>>> = {
  diet_goal: DIET_GOAL_LABELS,
  sex: { male: "hombre", female: "mujer" },
  activity_level: { moderate: "moderado", intermediate: "intermedio", high: "alto" },
};

function displayValue(id: ProfileDatumId, value: string): string {
  if (id === "height") return `${value} cm`;
  if (id === "weight") return `${value} kg`;
  if (id === "birth_date") return value.split("-").reverse().join("/");
  return CODE_LABELS[id]?.[value] ?? value;
}

/**
 * El peso se ve en el resumen, pero no se copia ni invalida lo confirmado: quien
 * se pesa a diario tendría que confirmar cada vez. Ya se vuelve a pedir a los 30 días.
 */
const UNTRACKED: readonly ProfileDatumId[] = ["weight"];

/** Los datos de este plan, en el orden en que se preguntan. */
function currentData(purpose: ProfilePurpose, sources: ProfileSources, now: Date): { data: ConfirmedDatum[]; incomplete: boolean } {
  const plan = assessUserProfile({ ...sources, purpose, now }).data;
  // Coach no puede guardar la edad: si contara como pregunta pendiente, el
  // resumen no se podría enseñar nunca a quien no la tenga en los ajustes.
  const incomplete = plan.some(({ id, status }) => id !== "birth_date" && (status === "unknown" || status === "reconfirm"));
  const energy = purpose === "diet"
    ? assessUserProfile({ ...sources, purpose, needs: ["energy_targets"], now }).data
      .filter(({ id }) => ENERGY_DATA.includes(id) && !plan.some((datum) => datum.id === id))
    : [];
  const data = [...plan, ...energy].map(({ id, status }): ConfirmedDatum => {
    if (status === "known") return { id, status, values: profileDatumValues(id, sources) };
    return { id, status: status === "omitted" ? "omitted" : "unknown" };
  });
  return { data, incomplete };
}

function sameDatum(left: ConfirmedDatum, right: ConfirmedDatum | undefined): boolean {
  if (UNTRACKED.includes(left.id)) return true;
  return left.status === right?.status && JSON.stringify(left.values ?? []) === JSON.stringify(right.values ?? []);
}

/**
 * Solo cuentan los datos que el plan usa ahora: si deja de necesitar uno, lo que
 * queda ya estaba confirmado.
 */
function changedData(data: readonly ConfirmedDatum[], confirmed: readonly ConfirmedDatum[]): ProfileDatumId[] {
  return data
    .filter((datum) => !sameDatum(datum, confirmed.find(({ id }) => id === datum.id)))
    .map(({ id }) => id);
}

function unknownReason({ id, status }: ConfirmedDatum, sources: ProfileSources): string {
  if (status === "omitted") return "prefieres no decirlo";
  const [outdated] = id === "weight" ? profileDatumValues(id, sources) : [];
  return outdated ? `${displayValue(id, outdated)}, de hace más de ${WEIGHT_FRESH_DAYS} días` : "sin contestar";
}

export function summarizeProfile(purpose: ProfilePurpose, sources: ProfileSources, now: Date): ProfileSummary {
  const { data, incomplete } = currentData(purpose, sources, now);
  const confirmed = sources.confirmed[purpose];
  const changed = confirmed ? changedData(data, confirmed.data) : [];
  return {
    purpose,
    state: incomplete ? "incomplete" : !confirmed ? "unconfirmed" : changed.length > 0 ? "changed" : "confirmed",
    ...(confirmed ? { confirmedAt: confirmed.confirmedAt } : {}),
    items: data.map((datum) => {
      const { label, ifOmitted } = COPY[datum.id];
      return {
        ...datum,
        label,
        text: datum.status === "known"
          ? (datum.values ?? []).map((value) => displayValue(datum.id, value)).join(" · ")
          : `${unknownReason(datum, sources)}; ${ifOmitted}.`,
        changed: changed.includes(datum.id),
      };
    }),
  };
}

/** Para Coach: en qué punto está la confirmación, sin valores del usuario. */
export function confirmationStatus(summary: ProfileSummary): Record<string, unknown> {
  switch (summary.state) {
    case "incomplete":
      return {};
    case "confirmed":
      return { resumen: "confirmado" };
    case "unconfirmed":
      return { resumen: "sin confirmar: enséñaselo con show_profile_summary antes de proponer nada" };
    case "changed":
      return {
        resumen: "ha cambiado desde que lo confirmó: ofrécele rehacer la propuesta y enséñaselo con show_profile_summary",
        cambios: summary.items.filter(({ changed }) => changed).map(({ id }) => id),
      };
  }
}

export type ProfileConfirmationOutcome =
  | "confirmed"
  /** Lo guardado ya no es lo que el usuario tenía delante. No se ha escrito nada. */
  | "changed"
  | "incomplete";

/**
 * Fija lo que el usuario tiene delante, si sigue siendo lo guardado. Repetirlo
 * no escribe nada.
 */
export function confirmProfile(
  store: PersonalDataStore,
  { purpose, shown, dietSettings, measurements, now }: {
    purpose: ProfilePurpose;
    shown: readonly ConfirmedDatum[];
    dietSettings: DietSettings | null;
    measurements: readonly Measurement[] | null;
    now: Date;
  },
): { store: PersonalDataStore; outcome: ProfileConfirmationOutcome } {
  const { data, incomplete } = currentData(purpose, { ...storedProfile(store), dietSettings, measurements }, now);
  if (incomplete) return { store, outcome: "incomplete" };
  if (data.length !== shown.length || changedData(data, shown).length > 0) return { store, outcome: "changed" };
  const previous = store.confirmedProfiles[purpose];
  if (previous && changedData(data, previous.data).length === 0) return { store, outcome: "confirmed" };
  const confirmed: ConfirmedProfile = {
    schemaVersion: CONFIRMED_PROFILE_SCHEMA_VERSION,
    version: (previous?.version ?? 0) + 1,
    confirmedAt: now.toISOString(),
    data: data.map((datum) => (UNTRACKED.includes(datum.id) ? { id: datum.id, status: datum.status } : datum)),
  };
  return {
    store: { ...store, confirmedProfiles: { ...store.confirmedProfiles, [purpose]: confirmed } },
    outcome: "confirmed",
  };
}

/** La parte del perfil que vive en la memoria, de una misma lectura. */
export function storedProfile(
  store: PersonalDataStore,
): Pick<ProfileSources, "resolutions" | "confirmed"> & { memory: PersonalDataField[] } {
  return {
    memory: plainPersonalDataFields(store.fields),
    resolutions: store.profileResolutions,
    confirmed: store.confirmedProfiles,
  };
}

function forgetValues(store: PersonalDataStore, isForgotten: (datum: ConfirmedDatum, value: string) => boolean): PersonalDataStore {
  let forgotten = false;
  const profiles: ConfirmedProfiles = {};
  for (const [purpose, profile] of Object.entries(store.confirmedProfiles) as Array<[ProfilePurpose, ConfirmedProfile]>) {
    profiles[purpose] = {
      ...profile,
      data: profile.data.map((datum): ConfirmedDatum => {
        if (!datum.values?.some((value) => isForgotten(datum, value))) return datum;
        forgotten = true;
        return { id: datum.id, status: "forgotten" };
      }),
    };
  }
  return forgotten ? { ...store, confirmedProfiles: profiles } : store;
}

/** Quita de lo confirmado los textos que ya no están en la memoria, ni como valor anterior. */
export function dropForgottenMemory(store: PersonalDataStore): PersonalDataStore {
  const kept = new Set(store.fields.flatMap((field) => {
    const id = profileDatumOf(field);
    return [field.value, ...(field.history ?? []).map(({ value }) => value)].map((value) => `${id}\n${value}`);
  }));
  return forgetValues(store, ({ id }, value) => !isAppDatumId(id) && !kept.has(`${id}\n${value}`));
}

/** Lo mismo para lo que vive en los ajustes de dieta y las mediciones: solo lo borrado, no lo cambiado. */
export function dropForgottenAppData(
  store: PersonalDataStore,
  sources: Pick<ProfileSources, "dietSettings" | "measurements">,
): PersonalDataStore {
  // Sin poder leerlos no se sabe si se han borrado.
  if (!sources.dietSettings) return store;
  return forgetValues(store, ({ id }) => isAppDatumId(id) && profileDatumValues(id, { ...sources, memory: null }).length === 0);
}

/**
 * Borra las respuestas de un tipo de plan y su confirmación, para empezar de
 * cero. No toca el resto de la memoria, los ajustes de dieta ni las mediciones.
 */
export function forgetProfile(store: PersonalDataStore, purpose: ProfilePurpose): PersonalDataStore {
  const ids = new Set(assessUserProfile({
    purpose, needs: ["energy_targets", "health_screening"],
    memory: [], dietSettings: null, measurements: null, now: new Date(0),
  }).data.map(({ id }) => id));
  const { [purpose]: _confirmed, ...confirmedProfiles } = store.confirmedProfiles;
  const fields = store.fields.filter((field) => {
    const id = profileDatumOf(field);
    return id === null || !ids.has(id);
  });
  return {
    ...store,
    fields,
    toolUndoJournal: fields.length === 0 ? [] : store.toolUndoJournal,
    profileResolutions: Object.fromEntries(
      Object.entries(store.profileResolutions).filter(([id]) => !ids.has(id as ProfileDatumId)),
    ),
    confirmedProfiles,
  };
}
