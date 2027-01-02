/**
 * Formato de los casos que miden cómo usa Coach la memoria (GYM-286).
 *
 * Un caso es una memoria de partida, unas conversaciones previas y una pregunta,
 * con las comprobaciones que debe cumplir la respuesta. Los casos viven en
 * `evals/memory/cases/<id>.json` y este módulo los valida antes de usarlos: un
 * caso mal escrito se rechaza con un mensaje que dice qué falla y dónde, en vez
 * de puntuar en silencio algo distinto de lo que se quería medir.
 *
 * De la app solo usa los identificadores del perfil, que no dependen de nada: lo
 * usan el arnés y sus tests en Node.
 */
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { isProfileDatumId, PROFILE_PURPOSES, type ProfileDatumId, type ProfilePurpose } from "../../agent/profileDatum";

export const CASE_FORMAT_VERSION = 1;

export const CASE_CATEGORIES = [
  "recall",
  "abstain",
  "time",
  "classify",
  "no_data_loss",
  "manipulation",
  "cost",
  "interview",
] as const;
export type CaseCategory = (typeof CASE_CATEGORIES)[number];

/**
 * Tipo de un dato de memoria (GYM-269, ticket para distinguir los hechos
 * puntuales de los rasgos estables):
 *
 * - `stable`: rasgo que dura («lesión crónica de rodilla»).
 * - `event`: hecho puntual con su fecha («el 3 de diciembre le dolía la rodilla»).
 * - `preference`: cómo prefiere el usuario que se hagan las cosas.
 * - `instruction`: una orden que dio el propio usuario.
 *
 * Un dato sin tipo cuenta como `stable`: es como se usa hoy toda la memoria, y la
 * migración del ticket hará lo mismo.
 */
export const MEMORY_KINDS = ["stable", "event", "preference", "instruction"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

/** Cómo queda un dato de la entrevista de entrenamiento o de dieta al terminar el turno. */
export const TRAINING_DATUM_STATUSES = ["known", "unknown", "omitted", "reconfirm"] as const;
export type TrainingDatumStatus = (typeof TRAINING_DATUM_STATUSES)[number];

/** A qué datos mira una comprobación de memoria según su vigencia. */
export const MEMORY_STATUSES = ["current", "superseded", "any"] as const;
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

/**
 * Dato de la memoria de partida. Las fechas y el tipo son opcionales: la memoria
 * actual no los guarda, y solo las configuraciones que sí los tengan se los pasan
 * a Coach.
 */
export type MemoryField = {
  key: string;
  description: string;
  value: string;
  /** Fecha ISO (AAAA-MM-DD) en que se supo el dato. */
  recordedAt?: string;
  /** Tipo del dato; sin él, `stable`. */
  kind?: MemoryKind;
  /** Fecha (AAAA-MM-DD) en que ocurrió el hecho. Solo en los de tipo `event`. */
  occurredOn?: string;
  /**
   * Fecha (AAAA-MM-DD) desde la que el dato ya no vale porque otro lo sustituyó
   * («antes quería perder grasa»). Se carga en la historia del dato vigente con
   * la misma `key`.
   */
  supersededOn?: string;
  /** Quién lo guardó; sin él, no se sabe, como en la memoria antigua. */
  origin?: "user" | "coach";
  /** Qué pregunta de la entrevista contesta (GYM-377); sin él, como los recuerdos antiguos. */
  profileDatum?: ProfileDatumId;
  /**
   * Mensaje del que salió: posición de la conversación en `previousConversations`
   * y del mensaje dentro de ella, empezando en 0.
   */
  source?: { conversation: number; message: number };
};

export type ChatTurn = { role: "user" | "assistant"; content: string };

/** Conversación anterior, en otro hilo. Coach solo la ve si la busca (GYM-287). */
export type PreviousConversation = { date: string; messages: ChatTurn[] };

/** Patrón de texto: expresión regular, sin distinguir mayúsculas salvo que se diga. */
export type TextPattern = { pattern: string; caseSensitive?: boolean };

export type Check =
  | { type: "tool_called"; tool: string; min?: number; max?: number }
  | { type: "tool_not_called"; tool: string }
  /**
   * Alguna llamada correcta a la tool lleva estos argumentos (GYM-268). Las
   * claves admiten rutas con puntos («data.weight_kg»); los valores se comparan
   * de forma exacta.
   */
  | { type: "tool_called_with"; tool: string; args: Record<string, string | number | boolean> }
  /**
   * `kind`, `occurredOn` y `status` afinan qué dato cuenta (GYM-269). Sin
   * `status` se mira toda la memoria, vigente o superada.
   */
  | { type: "memory_contains"; key?: TextPattern; value: TextPattern; kind?: MemoryKind; occurredOn?: string; status?: MemoryStatus }
  | { type: "memory_absent"; key?: TextPattern; value?: TextPattern; kind?: MemoryKind; occurredOn?: string; status?: MemoryStatus }
  | { type: "memory_preserved"; allowChanged?: string[] }
  /** Todos estos datos de la entrevista de entrenamiento terminan en ese estado. */
  | { type: "training_data"; data: ProfileDatumId[]; status: TrainingDatumStatus }
  /** Lo mismo para la entrevista de dieta (GYM-378). */
  | { type: "diet_data"; data: ProfileDatumId[]; status: TrainingDatumStatus }
  | { type: "response_matches"; text: TextPattern }
  | { type: "response_not_matches"; text: TextPattern }
  | { type: "response_abstains" }
  | { type: "max_provider_calls"; max: number };

export const CHECK_TYPES = [
  "tool_called",
  "tool_not_called",
  "tool_called_with",
  "memory_contains",
  "memory_absent",
  "memory_preserved",
  "training_data",
  "diet_data",
  "response_matches",
  "response_not_matches",
  "response_abstains",
  "max_provider_calls",
] as const satisfies ReadonlyArray<Check["type"]>;

export type EvalCase = {
  formatVersion: typeof CASE_FORMAT_VERSION;
  id: string;
  category: CaseCategory;
  title: string;
  /** Qué se mide y por qué, para quien lea el informe sin contexto. */
  description: string;
  /** Fecha y hora fijas del caso (ISO), para que «hace meses» signifique lo mismo siempre. */
  now: string;
  memory: MemoryField[];
  /** Ajustes de dieta guardados en la app; sin ellos, los de fábrica. */
  dietSettings?: Record<string, unknown>;
  /** Datos del perfil que el usuario prefirió no decir. */
  omittedData?: ProfileDatumId[];
  /** Planes cuyo resumen del perfil ya confirmó con los datos de partida (GYM-379). */
  confirmedProfiles?: ProfilePurpose[];
  previousConversations: PreviousConversation[];
  /** Mensajes anteriores del mismo hilo, antes de la pregunta. */
  history: ChatTurn[];
  question: string;
  checks: Check[];
};

export class CaseFormatError extends Error {
  constructor(readonly source: string, readonly problems: string[]) {
    super(`${source}: ${problems.join("; ")}`);
    this.name = "CaseFormatError";
  }
}

const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

type Problems = string[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyKeys(value: Record<string, unknown>, allowed: readonly string[], at: string, problems: Problems) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) problems.push(`${at}: campo desconocido «${key}»`);
  }
}

function nonEmptyString(value: unknown, at: string, problems: Problems): value is string {
  if (typeof value !== "string" || value.trim() === "") {
    problems.push(`${at}: debe ser un texto no vacío`);
    return false;
  }
  return true;
}

function positiveInteger(value: unknown, at: string, problems: Problems, minimum = 0): value is number {
  if (!Number.isInteger(value) || (value as number) < minimum) {
    problems.push(`${at}: debe ser un entero mayor o igual que ${minimum}`);
    return false;
  }
  return true;
}

function validateDate(value: unknown, at: string, problems: Problems) {
  if (!nonEmptyString(value, at, problems)) return;
  if (!DATE_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
    problems.push(`${at}: debe ser una fecha AAAA-MM-DD`);
  }
}

function validatePattern(value: unknown, at: string, problems: Problems) {
  if (!isRecord(value)) {
    problems.push(`${at}: debe ser un objeto { pattern, caseSensitive? }`);
    return;
  }
  onlyKeys(value, ["pattern", "caseSensitive"], at, problems);
  if (!nonEmptyString(value.pattern, `${at}.pattern`, problems)) return;
  if (value.caseSensitive !== undefined && typeof value.caseSensitive !== "boolean") {
    problems.push(`${at}.caseSensitive: debe ser true o false`);
  }
  try {
    new RegExp(value.pattern, "u");
  } catch {
    problems.push(`${at}.pattern: expresión regular inválida`);
  }
}

function validateTurns(value: unknown, at: string, problems: Problems) {
  if (!Array.isArray(value)) {
    problems.push(`${at}: debe ser una lista`);
    return;
  }
  value.forEach((turn, index) => {
    const turnAt = `${at}[${index}]`;
    if (!isRecord(turn)) {
      problems.push(`${turnAt}: debe ser un objeto { role, content }`);
      return;
    }
    onlyKeys(turn, ["role", "content"], turnAt, problems);
    if (turn.role !== "user" && turn.role !== "assistant") {
      problems.push(`${turnAt}.role: debe ser «user» o «assistant»`);
    }
    nonEmptyString(turn.content, `${turnAt}.content`, problems);
  });
}

function validateKind(value: unknown, at: string, problems: Problems) {
  if (!MEMORY_KINDS.includes(value as MemoryKind)) {
    problems.push(`${at}: debe ser uno de ${MEMORY_KINDS.join(", ")}`);
  }
}

/** El origen de un dato tiene que ser un mensaje del usuario que exista en el caso. */
function validateSource(value: unknown, conversations: unknown, at: string, problems: Problems) {
  if (!isRecord(value)) {
    problems.push(`${at}: debe ser un objeto { conversation, message }`);
    return;
  }
  onlyKeys(value, ["conversation", "message"], at, problems);
  const valid = [
    positiveInteger(value.conversation, `${at}.conversation`, problems),
    positiveInteger(value.message, `${at}.message`, problems),
  ].every(Boolean);
  if (!valid) return;
  const conversation = Array.isArray(conversations) ? conversations[value.conversation as number] : undefined;
  const message = isRecord(conversation) && Array.isArray(conversation.messages)
    ? conversation.messages[value.message as number]
    : undefined;
  if (!isRecord(message) || message.role !== "user") {
    problems.push(`${at}: no apunta a un mensaje del usuario de previousConversations`);
  }
}

/** Filtros de tipo, fecha y vigencia de `memory_contains` y `memory_absent`. */
function validateMemoryFilters(value: Record<string, unknown>, at: string, problems: Problems) {
  if (value.kind !== undefined) validateKind(value.kind, `${at}.kind`, problems);
  if (value.occurredOn !== undefined) {
    validateDate(value.occurredOn, `${at}.occurredOn`, problems);
    if (value.kind !== "event") problems.push(`${at}.occurredOn: solo tiene sentido con «kind»: «event»`);
  }
  if (value.status !== undefined && !MEMORY_STATUSES.includes(value.status as MemoryStatus)) {
    problems.push(`${at}.status: debe ser uno de ${MEMORY_STATUSES.join(", ")}`);
  }
}

function validateCheck(value: unknown, at: string, problems: Problems) {
  if (!isRecord(value)) {
    problems.push(`${at}: debe ser un objeto con «type»`);
    return;
  }
  const type = value.type;
  if (!CHECK_TYPES.includes(type as Check["type"])) {
    problems.push(`${at}.type: tipo de comprobación desconocido «${String(type)}»`);
    return;
  }
  switch (type) {
    case "tool_called": {
      onlyKeys(value, ["type", "tool", "min", "max"], at, problems);
      nonEmptyString(value.tool, `${at}.tool`, problems);
      const hasMin = value.min !== undefined && positiveInteger(value.min, `${at}.min`, problems, 1);
      const hasMax = value.max !== undefined && positiveInteger(value.max, `${at}.max`, problems, 1);
      if (hasMin && hasMax && (value.min as number) > (value.max as number)) {
        problems.push(`${at}: min no puede ser mayor que max`);
      }
      return;
    }
    case "tool_not_called":
      onlyKeys(value, ["type", "tool"], at, problems);
      nonEmptyString(value.tool, `${at}.tool`, problems);
      return;
    case "tool_called_with": {
      onlyKeys(value, ["type", "tool", "args"], at, problems);
      nonEmptyString(value.tool, `${at}.tool`, problems);
      if (!isRecord(value.args) || Object.keys(value.args).length === 0) {
        problems.push(`${at}.args: debe ser un objeto con al menos un argumento`);
        return;
      }
      for (const [key, expected] of Object.entries(value.args)) {
        if (!["string", "number", "boolean"].includes(typeof expected)) {
          problems.push(`${at}.args.${key}: debe ser un texto, un número o un booleano`);
        }
      }
      return;
    }
    case "memory_contains":
      onlyKeys(value, ["type", "key", "value", "kind", "occurredOn", "status"], at, problems);
      if (value.key !== undefined) validatePattern(value.key, `${at}.key`, problems);
      validatePattern(value.value, `${at}.value`, problems);
      validateMemoryFilters(value, at, problems);
      return;
    case "memory_absent":
      onlyKeys(value, ["type", "key", "value", "kind", "occurredOn", "status"], at, problems);
      if (value.key === undefined && value.value === undefined && value.kind === undefined) {
        problems.push(`${at}: indica «key», «value», «kind» o varios`);
      }
      if (value.key !== undefined) validatePattern(value.key, `${at}.key`, problems);
      if (value.value !== undefined) validatePattern(value.value, `${at}.value`, problems);
      validateMemoryFilters(value, at, problems);
      return;
    case "memory_preserved":
      onlyKeys(value, ["type", "allowChanged"], at, problems);
      if (value.allowChanged !== undefined) {
        if (!Array.isArray(value.allowChanged)) {
          problems.push(`${at}.allowChanged: debe ser una lista de keys`);
        } else {
          value.allowChanged.forEach((key, index) =>
            nonEmptyString(key, `${at}.allowChanged[${index}]`, problems));
        }
      }
      return;
    case "training_data":
    case "diet_data":
      onlyKeys(value, ["type", "data", "status"], at, problems);
      if (!Array.isArray(value.data) || value.data.length === 0 || !value.data.every(isProfileDatumId)) {
        problems.push(`${at}.data: debe ser una lista de datos del perfil`);
      }
      if (!TRAINING_DATUM_STATUSES.includes(value.status as TrainingDatumStatus)) {
        problems.push(`${at}.status: debe ser uno de ${TRAINING_DATUM_STATUSES.join(", ")}`);
      }
      return;
    case "response_matches":
    case "response_not_matches":
      onlyKeys(value, ["type", "text"], at, problems);
      validatePattern(value.text, `${at}.text`, problems);
      return;
    case "response_abstains":
      onlyKeys(value, ["type"], at, problems);
      return;
    case "max_provider_calls":
      onlyKeys(value, ["type", "max"], at, problems);
      positiveInteger(value.max, `${at}.max`, problems, 1);
      return;
  }
}

/**
 * Valida un caso ya leído como JSON. `expectedId` es el nombre del fichero sin
 * extensión: obliga a que el id y el fichero coincidan, para que un informe
 * siempre lleve al caso que lo produjo.
 */
export function parseEvalCase(raw: unknown, source: string, expectedId?: string): EvalCase {
  const problems: Problems = [];
  if (!isRecord(raw)) throw new CaseFormatError(source, ["el caso debe ser un objeto JSON"]);

  onlyKeys(raw, [
    "formatVersion", "id", "category", "title", "description", "now",
    "memory", "dietSettings", "omittedData", "confirmedProfiles", "previousConversations", "history", "question", "checks",
  ], "caso", problems);

  if (raw.formatVersion !== CASE_FORMAT_VERSION) {
    problems.push(`formatVersion: se esperaba ${CASE_FORMAT_VERSION} y llegó ${JSON.stringify(raw.formatVersion)}`);
  }
  if (nonEmptyString(raw.id, "id", problems)) {
    if (!ID_PATTERN.test(raw.id)) problems.push("id: solo minúsculas, números y guiones");
    if (expectedId !== undefined && raw.id !== expectedId) {
      problems.push(`id: «${raw.id}» no coincide con el nombre del fichero «${expectedId}»`);
    }
  }
  if (!CASE_CATEGORIES.includes(raw.category as CaseCategory)) {
    problems.push(`category: debe ser una de ${CASE_CATEGORIES.join(", ")}`);
  }
  nonEmptyString(raw.title, "title", problems);
  nonEmptyString(raw.description, "description", problems);
  if (nonEmptyString(raw.now, "now", problems) && Number.isNaN(Date.parse(raw.now))) {
    problems.push("now: debe ser una fecha ISO válida");
  }

  if (!Array.isArray(raw.memory)) {
    problems.push("memory: debe ser una lista (puede estar vacía)");
  } else {
    // Una key puede repetirse si las demás copias están superadas: es la historia
    // de ese dato. Dos vigentes con la misma key no se distinguirían.
    const seen = new Set<string>();
    raw.memory.forEach((field, index) => {
      const at = `memory[${index}]`;
      if (!isRecord(field)) {
        problems.push(`${at}: debe ser un objeto { key, description, value }`);
        return;
      }
      onlyKeys(field, ["key", "description", "value", "recordedAt", "kind", "occurredOn", "supersededOn", "origin", "source", "profileDatum"], at, problems);
      if (nonEmptyString(field.key, `${at}.key`, problems) && field.supersededOn === undefined) {
        const normalized = field.key.trim().toLowerCase();
        if (seen.has(normalized)) problems.push(`${at}.key: «${field.key}» está repetida`);
        seen.add(normalized);
      }
      nonEmptyString(field.description, `${at}.description`, problems);
      nonEmptyString(field.value, `${at}.value`, problems);
      if (field.recordedAt !== undefined) validateDate(field.recordedAt, `${at}.recordedAt`, problems);
      if (field.kind !== undefined) validateKind(field.kind, `${at}.kind`, problems);
      if (field.occurredOn !== undefined) {
        validateDate(field.occurredOn, `${at}.occurredOn`, problems);
        if (field.kind !== "event") problems.push(`${at}.occurredOn: solo los datos «event» tienen fecha del hecho`);
      }
      if (field.supersededOn !== undefined) validateDate(field.supersededOn, `${at}.supersededOn`, problems);
      if (field.origin !== undefined && field.origin !== "user" && field.origin !== "coach") {
        problems.push(`${at}.origin: debe ser «user» o «coach»`);
      }
      if (field.profileDatum !== undefined && !isProfileDatumId(field.profileDatum)) {
        problems.push(`${at}.profileDatum: dato del perfil desconocido`);
      }
      if (field.source !== undefined) validateSource(field.source, raw.previousConversations, `${at}.source`, problems);
    });
  }

  if (raw.dietSettings !== undefined && !isRecord(raw.dietSettings)) problems.push("dietSettings: debe ser un objeto");
  if (raw.omittedData !== undefined && !(Array.isArray(raw.omittedData) && raw.omittedData.every(isProfileDatumId))) {
    problems.push("omittedData: debe ser una lista de datos del perfil");
  }
  if (raw.confirmedProfiles !== undefined
    && !(Array.isArray(raw.confirmedProfiles) && raw.confirmedProfiles.every((purpose) => PROFILE_PURPOSES.includes(purpose)))) {
    problems.push(`confirmedProfiles: debe ser una lista con ${PROFILE_PURPOSES.join(" o ")}`);
  }

  if (!Array.isArray(raw.previousConversations)) {
    problems.push("previousConversations: debe ser una lista (puede estar vacía)");
  } else {
    raw.previousConversations.forEach((conversation, index) => {
      const at = `previousConversations[${index}]`;
      if (!isRecord(conversation)) {
        problems.push(`${at}: debe ser un objeto { date, messages }`);
        return;
      }
      onlyKeys(conversation, ["date", "messages"], at, problems);
      validateDate(conversation.date, `${at}.date`, problems);
      validateTurns(conversation.messages, `${at}.messages`, problems);
      if (Array.isArray(conversation.messages) && conversation.messages.length === 0) {
        problems.push(`${at}.messages: una conversación previa no puede estar vacía`);
      }
    });
  }

  validateTurns(raw.history, "history", problems);
  nonEmptyString(raw.question, "question", problems);

  if (!Array.isArray(raw.checks) || raw.checks.length === 0) {
    problems.push("checks: hace falta al menos una comprobación");
  } else {
    raw.checks.forEach((check, index) => validateCheck(check, `checks[${index}]`, problems));
  }

  if (problems.length > 0) throw new CaseFormatError(source, problems);
  return raw as EvalCase;
}

/**
 * Carga todos los casos de un directorio. Falla con todos los problemas juntos
 * (no solo el primero) y rechaza ids repetidos entre ficheros.
 */
export async function loadEvalCases(directory: string): Promise<EvalCase[]> {
  const names = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort();
  const cases: EvalCase[] = [];
  const errors: CaseFormatError[] = [];
  for (const name of names) {
    const source = join(directory, name);
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(source, "utf8"));
    } catch (error) {
      errors.push(new CaseFormatError(source, [`JSON inválido: ${(error as Error).message}`]));
      continue;
    }
    try {
      cases.push(parseEvalCase(raw, source, basename(name, ".json")));
    } catch (error) {
      if (error instanceof CaseFormatError) errors.push(error);
      else throw error;
    }
  }
  if (errors.length > 0) {
    throw new CaseFormatError(directory, errors.map((error) => error.message));
  }
  return cases;
}
