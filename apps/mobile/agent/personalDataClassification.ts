/**
 * Lo que Coach manda a `save_personal_data` y lo que lee de vuelta, con el tipo,
 * las fechas y la vigencia de cada dato.
 *
 * Las reglas que protegen al usuario se comprueban aquí y no solo en las
 * instrucciones: un modelo puede ignorar una instrucción, pero no este filtro.
 */

import {
  PERSONAL_DATA_KINDS,
  findPersonalDataField,
  isCivilDate,
  personalDataKind,
  sanitizePersonalDataPatches,
  type PersonalDataField,
  type PersonalDataKind,
  type PersonalDataPatch,
} from "./personalData";
import { isAppDatumId, isProfileDatumId } from "./profileDatum";

export type PersonalDataClassification =
  | { ok: true; patches: PersonalDataPatch[] }
  | { ok: false; message: string };

/** Una cita de una sola palabra («siempre») aparece en casi cualquier mensaje. */
const MIN_QUOTE_WORDS = 2;

function comparableText(text: string): string {
  return text
    .normalize("NFC")
    .toLocaleLowerCase("es")
    .replace(/[“”«»"'‘’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Como `isUserQuote`, pero vale también el mensaje entero aunque sea una sola
 * palabra: «Paso» o «Sí» son respuestas completas a una pregunta.
 */
export function isUserAnswer(quote: unknown, userMessages: readonly string[]): boolean {
  if (typeof quote !== "string" || !comparableText(quote)) return false;
  return userMessages.some((message) => (
    comparableText(message) === comparableText(quote) || isUserQuote(quote, message)
  ));
}

/** La cita aparece literalmente en lo que escribió el usuario, sin contar mayúsculas, comillas ni espacios. */
export function isUserQuote(quote: unknown, userMessage: string | undefined): boolean {
  if (typeof quote !== "string" || !userMessage) return false;
  const wanted = comparableText(quote);
  return wanted.split(" ").length >= MIN_QUOTE_WORDS && comparableText(userMessage).includes(wanted);
}

function isAbsent(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

function classifyPatch(
  candidate: Record<string, unknown>,
  patch: PersonalDataPatch,
  previous: PersonalDataField | undefined,
  userMessage: string | undefined,
): PersonalDataPatch | string {
  const name = `«${patch.key}»`;
  const { kind: rawKind, occurred_on: rawDate, change, profile_datum: rawDatum } = candidate;

  if (!isAbsent(rawDatum)) {
    if (!isProfileDatumId(rawDatum)) return `${name}: profile_datum no es uno de los admitidos.`;
    // Se guardaría una copia que la app no mira: cada dato tiene una sola fuente.
    if (isAppDatumId(rawDatum)) {
      return `${name}: ${rawDatum} no se guarda en la memoria. El objetivo de dieta va con set_diet_goal y el peso y la altura con write_measurement; `
        + "la edad, el sexo y la actividad los pone el usuario en Ajustes → Dieta.";
    }
    const value = patch.value ?? previous?.value ?? "";
    if (!value.trim()) return `${name}: un dato con profile_datum necesita value.`;
    // Etiquetar lo que ya había sin que el usuario lo repita lo daría por actual.
    if (previous && value === previous.value && previous.profileDatum !== rawDatum) {
      return `${name} ya tenía ese valor. Si el usuario confirma que sigue igual, usa answer_profile_question con status confirmed.`;
    }
  }

  if (!isAbsent(rawKind) && !PERSONAL_DATA_KINDS.includes(rawKind as PersonalDataKind)) {
    return `${name}: kind debe ser stable, event, preference o instruction.`;
  }
  if (!isAbsent(change) && change !== "update" && change !== "correction") {
    return `${name}: change debe ser update o correction.`;
  }
  const requestedKind = isAbsent(rawKind) ? undefined : rawKind as PersonalDataKind;
  if (!previous && !requestedKind) {
    return `${name}: falta kind. Ante la duda entre stable y event, usa event con su fecha.`;
  }
  const previousKind = previous ? personalDataKind(previous) : undefined;
  const kind = requestedKind ?? previousKind!;
  const correction = change === "correction";

  if (kind === "event") {
    const occurredOn = isAbsent(rawDate) ? previous?.occurredOn : rawDate;
    if (!isCivilDate(occurredOn)) {
      return `${name}: un event necesita occurred_on con el día en que ocurrió, como AAAA-MM-DD.`;
    }
    if (previous && !correction && previousKind !== "event") {
      return `${name} ya guarda un dato que no es puntual y se perdería. Guarda este hecho con otra key. `
        + "Solo si ese dato estaba mal clasificado, repite con change correction.";
    }
    if (previous?.occurredOn && !correction && previous.occurredOn !== occurredOn) {
      return `${name} ya guarda lo que ocurrió el ${previous.occurredOn}. Guarda este otro hecho con otra key. `
        + "Solo si la fecha estaba mal, repite con change correction.";
    }
  } else if (!isAbsent(rawDate)) {
    return `${name}: occurred_on solo se usa con kind event.`;
  }

  // Una orden al coach solo puede salir de la boca del usuario, no de una deducción.
  const valueChanges = patch.value !== undefined && patch.value !== previous?.value;
  if (
    kind === "instruction"
    && (previousKind !== "instruction" || valueChanges)
    && !isUserQuote(candidate.user_quote, userMessage)
  ) {
    return `${name}: una instruction solo se guarda si el usuario la ha dado en su último mensaje. `
      + "Copia en user_quote sus palabras literales. Si no las ha dicho él, no la guardes como instruction.";
  }

  return {
    ...patch,
    ...(requestedKind ? { kind: requestedKind } : {}),
    ...(kind === "event" && !isAbsent(rawDate) ? { occurredOn: rawDate as string } : {}),
    ...(isProfileDatumId(rawDatum) ? { profileDatum: rawDatum } : {}),
    ...(correction ? {} : { supersede: true }),
  };
}

/**
 * Comprueba los datos que quiere guardar Coach contra los que ya hay. Si uno no
 * es válido no se guarda ninguno: así el modelo corrige la llamada entera y
 * nunca queda a medias.
 */
export function classifyPersonalDataPatches(
  input: readonly unknown[],
  current: readonly PersonalDataField[],
  userMessage: string | undefined,
): PersonalDataClassification {
  const patches: PersonalDataPatch[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const candidate of input) {
    const [patch] = sanitizePersonalDataPatches([candidate]);
    if (!patch) continue; // Sin nombre o sin forma: se cuenta aparte como descartado.
    const previous = findPersonalDataField(current, patch.key);
    const identity = (previous?.key ?? patch.key).trim().normalize("NFC");
    if (seen.has(identity)) {
      problems.push(`«${patch.key}» está repetido. Usa una key distinta para cada dato.`);
      continue;
    }
    seen.add(identity);
    const result = classifyPatch(candidate as Record<string, unknown>, patch, previous, userMessage);
    if (typeof result === "string") problems.push(result);
    else patches.push(result);
  }
  return problems.length > 0 ? { ok: false, message: problems.join(" ") } : { ok: true, patches };
}

function localCivilDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Cómo aparece un dato en la lista: lo justo para decidir si hay que leerlo. */
export function personalDataListEntry(field: PersonalDataField): Record<string, unknown> {
  return {
    key: field.key,
    kind: personalDataKind(field),
    ...(field.occurredOn ? { occurred_on: field.occurredOn } : {}),
    ...(field.endedOn ? { ended_on: field.endedOn } : {}),
  };
}

/**
 * Un dato tal como lo lee Coach. No incluye quién lo escribió ni de qué mensaje
 * salió: no le hace falta para responder, así que no se envía al proveedor salvo
 * que consulte el origen del dato con `read_memory_source`.
 */
export function personalDataForCoach(field: PersonalDataField, today: Date): Record<string, unknown> {
  const days = field.occurredOn ? daysBetween(field.occurredOn, localCivilDate(today)) : null;
  return {
    value: field.value,
    kind: personalDataKind(field),
    ...(field.occurredOn ? { occurred_on: field.occurredOn } : {}),
    ...(days === null ? {} : days >= 0 ? { days_ago: days } : { days_until: -days }),
    ...(field.endedOn ? { ended_on: field.endedOn } : {}),
    ...(field.profileDatum ? { profile_datum: field.profileDatum } : {}),
    ...(field.recordedAt ? { saved_on: localCivilDate(new Date(field.recordedAt)) } : {}),
    ...(field.history?.length
      ? {
          previous_values: field.history.map((past) => ({
            value: past.value,
            valid_until: localCivilDate(new Date(past.supersededAt)),
          })),
        }
      : {}),
  };
}
