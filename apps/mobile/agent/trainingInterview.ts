/**
 * Entrevista de entrenamiento (GYM-377): qué tiene que preguntar Coach antes de
 * proponer una rutina.
 *
 * No hay un estado de entrevista aparte. Lo que falta se calcula cada vez a
 * partir de la memoria y de lo que el usuario omitió o confirmó, así que cerrar
 * la app o cambiar de tema no puede perder ni descuadrar nada.
 */
import { PersonalDataUnavailableError, type PersonalDataField } from "./personalData";
import type { DietSettings } from "../diet/model";
import type { Measurement } from "../measurements/measurementContract";
import type { ProfileDatumId, ProfileResolutions } from "./profileDatum";
import { assessUserProfile, MINIMUM_DATA, type UserProfileAssessment } from "./userProfile";

export type ProfileSources = {
  memory: readonly PersonalDataField[];
  resolutions: ProfileResolutions;
  /** `null`: no se han podido leer. Solo los usa la entrevista de dieta. */
  dietSettings: DietSettings | null;
  measurements: readonly Measurement[] | null;
};

/** Qué hay que saber y qué pasa si el usuario prefiere no decirlo. */
export type InterviewQuestions = Partial<Record<ProfileDatumId, { ask: string; ifOmitted: string }>>;

export const TRAINING_DATUM_IDS = MINIMUM_DATA.training;

const TRAINING_QUESTIONS: InterviewQuestions = {
  main_goal: { ask: "objetivo principal", ifOmitted: "rutina general, sin orientarla a un objetivo" },
  pain_limitations: {
    ask: "dolor, lesiones o limitaciones, también si no tiene ninguna",
    ifOmitted: "rutina prudente: poca carga y sin ejercicios de riesgo; no des por hecho que no le duele nada",
  },
  training_experience: { ask: "experiencia entrenando", ifOmitted: "rutina de nivel principiante" },
  current_activity: { ask: "actividad física actual", ifOmitted: "volumen inicial bajo" },
  training_place_equipment: { ask: "lugar y material disponible", ifOmitted: "ejercicios sin material" },
  training_days: { ask: "días por semana", ifOmitted: "pocos días, fáciles de ampliar" },
  session_duration: { ask: "tiempo por sesión", ifOmitted: "sesiones cortas" },
  training_preferences: { ask: "qué le gusta al entrenar", ifOmitted: "sin adaptar a sus gustos" },
  avoided_exercises: { ask: "ejercicios que quiere evitar", ifOmitted: "puede incluir alguno que no le guste" },
};

export function assessTraining({ memory, resolutions }: Pick<ProfileSources, "memory" | "resolutions">, now: Date): UserProfileAssessment {
  return assessUserProfile({ purpose: "training", memory, resolutions, dietSettings: null, measurements: null, now });
}

/**
 * Lo que Coach necesita para seguir la entrevista: identificadores, nunca valores
 * del usuario. `aside`: datos sin respuesta que quien llama cuenta por su lado.
 */
export function interviewStatus(
  assessment: UserProfileAssessment,
  questions: InterviewQuestions,
  aside: readonly ProfileDatumId[] = [],
): Record<string, unknown> {
  const ask = (ids: readonly ProfileDatumId[]) => ids.map((id) => ({ dato: id, que: questions[id]?.ask ?? id }));
  const missing = assessment.missing.filter((id) => !aside.includes(id));
  const next = assessment.data.find(({ id }) => missing.includes(id) || assessment.reconfirm.includes(id))?.id;
  return {
    estado: next ? "faltan_respuestas" : "listo",
    ...(next ? { siguiente: next } : {}),
    ...(missing.length > 0 ? { sin_respuesta: ask(missing) } : {}),
    ...(assessment.reconfirm.length > 0
      ? {
        preguntar_si_sigue_igual: ask(assessment.reconfirm),
        si_dice_que_sigue_igual: "apúntalo primero con answer_profile_question (confirmed), aunque después preguntes más",
      }
      : {}),
    ...(assessment.omitted.length > 0
      ? { omitidos: assessment.omitted.map((id) => ({ dato: id, consecuencia: questions[id]?.ifOmitted ?? "" })) }
      : {}),
  };
}

export function trainingInterviewStatus(assessment: UserProfileAssessment): Record<string, unknown> {
  return interviewStatus(assessment, TRAINING_QUESTIONS);
}

const TAG = "datos_para_rutina";
const NOTE = "Lo añade la app; no lo ha escrito el usuario. Úsalo solo si su último mensaje pide crear, rehacer o adaptar por completo una rutina, o contesta a lo que le preguntaste para ella. "
  + "Si no, ignóralo: contesta a lo que dice y no preguntes por estos datos, aunque la rutina haya quedado a medias.";

export function createTrainingInterviewContext(assessment: UserProfileAssessment): string {
  return [`<${TAG}>`, NOTE, JSON.stringify(trainingInterviewStatus(assessment)), `</${TAG}>`].join("\n");
}

/** `null` si la memoria no se puede leer: de eso ya avisa el bloque de la memoria. */
export async function loadTrainingInterviewContext(
  load: () => Promise<ProfileSources>,
  now: Date,
): Promise<string | null> {
  try {
    return createTrainingInterviewContext(assessTraining(await load(), now));
  } catch (error) {
    if (error instanceof PersonalDataUnavailableError) return null;
    throw error;
  }
}
