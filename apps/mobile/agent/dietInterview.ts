/**
 * Entrevista de dieta (GYM-378): qué tiene que preguntar Coach antes de proponer
 * un plan de comidas.
 *
 * Como en la de entrenamiento, lo que falta se calcula cada vez. Aquí la app no
 * bloquea nada: las comidas de un plan se guardan con las mismas tools que las ya
 * comidas, y un bloqueo impediría apuntar la cena.
 */
import { PersonalDataUnavailableError } from "./personalData";
import { isSettingsDatumId, type ProfileDatumId } from "./profileDatum";
import { confirmationStatus, summarizeProfile, type ProfileSummary } from "./profileSummary";
import { interviewStatus, type InterviewQuestions, type ProfileSources } from "./trainingInterview";
import { assessUserProfile, ENERGY_DATA, type ProfileDatumStatus, type UserProfileAssessment } from "./userProfile";

const DIET_QUESTIONS: InterviewQuestions = {
  diet_goal: {
    ask: "objetivo: perder grasa, mantener o ganar peso. Guárdalo con set_diet_goal",
    ifOmitted: "comidas equilibradas, sin buscar un cambio de peso",
  },
  allergies_intolerances: {
    ask: "alergias e intolerancias, también si no tiene ninguna",
    ifOmitted: "avisa claramente de que la propuesta no tiene en cuenta alergias ni intolerancias y de que revise cada alimento; no des por hecho que no tiene",
  },
  diet_type: {
    ask: "tipo de alimentación y restricciones personales, culturales o religiosas",
    ifOmitted: "puede incluir alimentos que no come; dilo",
  },
  disliked_foods: { ask: "alimentos que no le gustan o no quiere comer", ifOmitted: "puede incluir alguno que no le guste" },
  meal_schedule: { ask: "comidas al día y horarios", ifOmitted: "reparto habitual, fácil de cambiar" },
  cooking_resources: { ask: "tiempo y medios para cocinar", ifOmitted: "platos sencillos y rápidos" },
  eating_out: { ask: "comidas fuera de casa", ifOmitted: "sin adaptar a comidas fuera" },
  birth_date: { ask: "edad", ifOmitted: "sin metas de peso ni calorías" },
  sex: { ask: "sexo", ifOmitted: "" },
  height: { ask: "altura", ifOmitted: "" },
  weight: { ask: "peso actual", ifOmitted: "" },
  activity_level: { ask: "nivel de actividad", ifOmitted: "" },
  pregnancy_breastfeeding: { ask: "embarazo o lactancia", ifOmitted: "sin metas de peso ni calorías; recomienda consultarlo con un profesional" },
  medical_conditions: { ask: "enfermedades", ifOmitted: "propuesta general; recomienda consultarla con un profesional" },
  medication: { ask: "medicación", ifOmitted: "propuesta general; recomienda consultarla con un profesional" },
  eating_disorder_history: { ask: "antecedentes de trastorno alimentario", ifOmitted: "sin metas de peso ni calorías" },
};

const ADULT_AGE = 18;

export type DietInterview = {
  plan: UserProfileAssessment;
  /** Datos sin los que no se pueden calcular calorías ni macros. */
  missingForCalories: ProfileDatumId[];
  /** Con cualquier objetivo: el plan solo la exige para perder grasa. */
  age: ProfileDatumStatus | undefined;
  isMinor: boolean;
};

function isMinor(birthDate: string | undefined, now: Date): boolean {
  const [year, month, day] = (birthDate ?? "").split("-").map(Number);
  return Boolean(year && month && day) && new Date(year + ADULT_AGE, month - 1, day).getTime() > now.getTime();
}

export function assessDiet(sources: ProfileSources, now: Date): DietInterview {
  const input = { ...sources, purpose: "diet" as const, now };
  const energy = assessUserProfile({ ...input, needs: ["energy_targets"] });
  return {
    plan: assessUserProfile(input),
    missingForCalories: energy.data
      .filter(({ id, status }) => ENERGY_DATA.includes(id) && status !== "known")
      .map(({ id }) => id),
    age: energy.data.find(({ id }) => id === "birth_date")?.status,
    isMinor: isMinor(sources.dietSettings?.birth_date, now),
  };
}

/** Lo que Coach necesita para seguir la entrevista: qué falta, nunca lo que contestó el usuario. */
export function dietInterviewStatus(
  { plan, missingForCalories, age, isMinor: minor }: DietInterview,
  summary?: ProfileSummary,
): Record<string, unknown> {
  // Coach no puede guardar la edad: si contara como la siguiente pregunta, la
  // entrevista no avanzaría nunca aunque el usuario ya la hubiera dicho.
  const askAge = age === "unknown";
  // El objetivo vive en los ajustes, no en la memoria que ya recibe Coach. Solo
  // cuenta el elegido: el de fábrica no lo ha dicho nadie.
  const goalSaved = plan.data.some(({ id, status }) => id === "diet_goal" && status === "known");
  return {
    ...interviewStatus(plan, DIET_QUESTIONS, ["birth_date"]),
    ...(summary ? confirmationStatus(summary) : {}),
    ...(goalSaved
      ? { objetivo: "ya está guardado: léelo con read_diet_settings antes de proponer la dieta, en vez de preguntarlo de cero" }
      : {}),
    ...(askAge
      ? { edad: "no consta. Si no la ha dicho en esta conversación, pregúntala antes de proponer nada; no la guardes: dile que puede ponerla en Ajustes → Dieta" }
      : age === "known" ? { edad: "ya consta en los ajustes: no la preguntes" } : {}),
    ...(minor ? { menor_de_edad: true } : {}),
    ...(missingForCalories.length > 0
      ? {
        cifras: "no des calorías ni macros, tampoco cuántas subir o bajar",
        falta_para_calorias: missingForCalories.map((id) => ({
          dato: id,
          que: DIET_QUESTIONS[id]?.ask ?? id,
          donde: isSettingsDatumId(id) ? "Ajustes → Dieta" : "write_measurement",
        })),
      }
      : {}),
  };
}

const TAG = "datos_para_dieta";
const NOTE = "Lo añade la app; no lo ha escrito el usuario. Úsalo solo si su último mensaje pide crear o rehacer un plan de comidas o una estrategia nutricional, revisar su perfil para la dieta, o contesta a lo que le preguntaste para ello. "
  + "Si no (por ejemplo, si apunta, consulta o copia comidas, o tiene una duda general), ignóralo y no preguntes por estos datos.";

export function createDietInterviewContext(interview: DietInterview, summary?: ProfileSummary): string {
  return [`<${TAG}>`, NOTE, JSON.stringify(dietInterviewStatus(interview, summary)), `</${TAG}>`].join("\n");
}

/** `null` si la memoria no se puede leer: de eso ya avisa el bloque de la memoria. */
export async function loadDietInterviewContext(
  load: () => Promise<ProfileSources>,
  now: Date,
): Promise<string | null> {
  try {
    const sources = await load();
    return createDietInterviewContext(assessDiet(sources, now), summarizeProfile("diet", sources, now));
  } catch (error) {
    if (error instanceof PersonalDataUnavailableError) return null;
    throw error;
  }
}
