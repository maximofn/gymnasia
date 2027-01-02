/**
 * Preguntas con botones de respuesta que Coach hace en el chat con la tool
 * `ask_user`. La pregunta se guarda dentro del mensaje de Coach, igual que las
 * fichas de ejercicios, y la respuesta del usuario llega como un mensaje suyo
 * normal: así pasa por el mismo filtro sanitario que cualquier texto escrito.
 *
 * Estados guardados: `open`, `answered` y `dismissed` (el usuario cerró la
 * tarjeta). Lo demás se calcula al leer, sin escribir nada:
 * - una pregunta abierta deja de estar **pendiente** en cuanto el usuario
 *   envía cualquier mensaje después de ella, aunque no la conteste;
 * - una pregunta abierta deja de poder contestarse cuando Coach hace otra
 *   más reciente en la misma conversación.
 */

import { PROFILE_PURPOSES, type ProfilePurpose } from "./profileDatum";

export const ASK_USER_TOOL_NAME = "ask_user";
export const SHOW_PROFILE_SUMMARY_TOOL_NAME = "show_profile_summary";

/** Botones de la tarjeta del perfil. El primero lo aplica la app; el segundo abre el cuadro de texto. */
const PROFILE_SUMMARY_OPTIONS = ["Confirmar", "Corregir"];
export const PROFILE_CONFIRM_OPTION_INDEX = 0;
const PROFILE_SUMMARY_PROMPT: Record<ProfilePurpose, string> = {
  training: "Voy a usar estos datos para tu rutina. ¿Son correctos?",
  diet: "Voy a usar estos datos para tu dieta. ¿Son correctos?",
};

export const QUESTION_MIN_OPTIONS = 2;
export const QUESTION_MAX_OPTIONS = 4;
export const QUESTION_PROMPT_MAX_CHARS = 200;
export const QUESTION_OPTION_MAX_CHARS = 60;
export const QUESTION_ORIGIN_MAX_CHARS = 80;
export const QUESTION_FREE_TEXT_MAX_CHARS = 500;

export type ChatQuestionStatus = "open" | "answered" | "dismissed";

export type ChatQuestionAnswer = {
  text: string;
  /** Posición de la opción pulsada, o `null` si respondió con texto libre. */
  option_index: number | null;
  /** Mensaje del usuario que lleva la respuesta. */
  message_id: string;
  answered_at: string;
};

/** En qué quedó una pregunta de la app sobre una sugerencia de memoria. */
export const CHAT_QUESTION_OUTCOMES = ["applied", "kept", "answered", "expired", "undone"] as const;
export type ChatQuestionOutcome = (typeof CHAT_QUESTION_OUTCOMES)[number];

export type ChatQuestion = {
  id: string;
  prompt: string;
  options: string[];
  allow_free_text: boolean;
  /** Quién lanzó la pregunta (por ejemplo, una propuesta de consolidación). */
  origin?: string;
  /**
   * La tarjeta enseña el resumen del perfil para este plan. Los valores no se
   * guardan aquí: se leen al pintarla, para no dejar copias en la conversación.
   */
  profile_summary?: ProfilePurpose;
  status: ChatQuestionStatus;
  answer?: ChatQuestionAnswer;
  /** Solo en las preguntas de la app sobre la memoria. */
  outcome?: ChatQuestionOutcome;
};

const SUGGESTION_ORIGIN_PREFIX = "consolidation:";

export function memorySuggestionOrigin(suggestionId: string): string {
  return `${SUGGESTION_ORIGIN_PREFIX}${suggestionId}`;
}

/**
 * Sugerencia de memoria por la que pregunta este mensaje, o `null`. Estas
 * preguntas las pone la app, no Coach: el mensaje no tiene texto. Exigirlo evita
 * que una pregunta del modelo pueda hacerse pasar por una de ellas.
 */
export function memorySuggestionIdOf(message: { content: string; question?: ChatQuestion }): string | null {
  const origin = message.question?.origin;
  if (!origin?.startsWith(SUGGESTION_ORIGIN_PREFIX) || message.content.trim()) return null;
  return origin.slice(SUGGESTION_ORIGIN_PREFIX.length) || null;
}

/** Lo mínimo que hace falta de un mensaje para razonar sobre sus preguntas. */
export type QuestionCarrier = {
  id: string;
  role: "user" | "assistant" | "system";
  question?: ChatQuestion;
};

export type AskUserInput = {
  prompt: string;
  options: string[];
  allow_free_text: boolean;
  origin?: string;
};

export type AskUserValidation =
  | { ok: true; value: AskUserInput }
  | { ok: false; message: string };

/** Junta espacios y saltos de línea: una opción es un botón, no un párrafo. */
function collapseWhitespace(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

function characterCount(value: string): number {
  return Array.from(value).length;
}

/**
 * Valida los argumentos de `ask_user`. Cada error explica a Coach qué cambiar,
 * porque la tool devuelve el mensaje como error corregible.
 */
export function validateAskUserInput(args: Record<string, unknown>): AskUserValidation {
  const prompt = typeof args.question === "string" ? collapseWhitespace(args.question) : "";
  if (!prompt) return { ok: false, message: "Escribe la pregunta en question; no puede estar vacía." };
  if (characterCount(prompt) > QUESTION_PROMPT_MAX_CHARS) {
    return { ok: false, message: `La pregunta no puede pasar de ${QUESTION_PROMPT_MAX_CHARS} caracteres. Hazla más corta.` };
  }
  const rawOptions = Array.isArray(args.options) ? args.options : [];
  const options: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawOptions) {
    const option = typeof raw === "string" ? collapseWhitespace(raw) : "";
    if (!option) return { ok: false, message: "Ninguna opción puede estar vacía." };
    if (characterCount(option) > QUESTION_OPTION_MAX_CHARS) {
      return { ok: false, message: `Cada opción debe tener como mucho ${QUESTION_OPTION_MAX_CHARS} caracteres. Acorta: «${option.slice(0, 30)}…».` };
    }
    const key = option.toLocaleLowerCase("es");
    if (seen.has(key)) return { ok: false, message: `La opción «${option}» está repetida. Cada opción debe ser distinta.` };
    seen.add(key);
    options.push(option);
  }
  if (options.length < QUESTION_MIN_OPTIONS || options.length > QUESTION_MAX_OPTIONS) {
    return { ok: false, message: `Da entre ${QUESTION_MIN_OPTIONS} y ${QUESTION_MAX_OPTIONS} opciones.` };
  }
  const allowFreeText = args.allow_free_text === undefined ? true : args.allow_free_text === true;
  const origin = typeof args.origin === "string" ? collapseWhitespace(args.origin) : "";
  if (characterCount(origin) > QUESTION_ORIGIN_MAX_CHARS) {
    return { ok: false, message: `origin no puede pasar de ${QUESTION_ORIGIN_MAX_CHARS} caracteres.` };
  }
  return {
    ok: true,
    value: { prompt, options, allow_free_text: allowFreeText, ...(origin ? { origin } : {}) },
  };
}

/**
 * Salida de `ask_user`. La tarjeta se reconstruye a partir de la salida, como
 * las fichas de ejercicios, para que una respuesta repetida por el
 * coordinador de operaciones produzca la misma pregunta.
 */
export function askUserToolOutput(id: string, input: AskUserInput): string {
  return JSON.stringify({
    status: "shown",
    pregunta_id: id,
    pregunta: input.prompt,
    opciones: input.options,
    texto_libre: input.allow_free_text,
    ...(input.origin ? { origen: input.origin } : {}),
    nota:
      "El usuario ya ve la pregunta con sus botones debajo de tu respuesta. No repitas las opciones en el texto " +
      "y no esperes la respuesta en este turno: llegará como su siguiente mensaje, si decide contestar.",
  });
}

/** Salida de `show_profile_summary`. Coach no ve ni escribe el contenido de la tarjeta. */
export function profileSummaryToolOutput(id: string, purpose: ProfilePurpose): string {
  return JSON.stringify({
    status: "shown",
    pregunta_id: id,
    perfil: purpose,
    pregunta: PROFILE_SUMMARY_PROMPT[purpose],
    opciones: PROFILE_SUMMARY_OPTIONS,
    texto_libre: true,
    nota:
      "El usuario ya ve sus datos en una tarjeta con «Confirmar» y «Corregir». No los repitas en el texto ni propongas el plan todavía: " +
      "su respuesta llegará como su siguiente mensaje. Solo la tarjeta confirma; que lo diga por escrito no basta.",
  });
}

export function chatQuestionFromToolOutput(output: string): ChatQuestion | null {
  try {
    const parsed = JSON.parse(output) as Record<string, unknown>;
    if (parsed?.status !== "shown") return null;
    return normalizeChatQuestion({
      id: parsed.pregunta_id,
      prompt: parsed.pregunta,
      options: parsed.opciones,
      allow_free_text: parsed.texto_libre,
      origin: parsed.origen,
      profile_summary: parsed.perfil,
      status: "open",
    }) ?? null;
  } catch {
    return null;
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function normalizeAnswer(raw: unknown, optionCount: number): ChatQuestionAnswer | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  if (!isNonEmptyString(record.text) || !isNonEmptyString(record.message_id) || !isNonEmptyString(record.answered_at)) {
    return undefined;
  }
  const optionIndex = Number.isInteger(record.option_index)
    && (record.option_index as number) >= 0
    && (record.option_index as number) < optionCount
    ? record.option_index as number
    : null;
  return {
    text: record.text,
    option_index: optionIndex,
    message_id: record.message_id,
    answered_at: record.answered_at,
  };
}

/**
 * Lee a la defensiva una pregunta guardada (o de un backup manipulado). Lo que
 * no cuadra se descarta entero: es mejor no mostrar la tarjeta que mostrar una
 * con botones que no se corresponden con lo que Coach preguntó.
 */
export function normalizeChatQuestion(raw: unknown): ChatQuestion | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  if (!isNonEmptyString(record.id) || !isNonEmptyString(record.prompt)) return undefined;
  if (!Array.isArray(record.options)) return undefined;
  const validation = validateAskUserInput({
    question: record.prompt,
    options: record.options,
    allow_free_text: record.allow_free_text === true,
    ...(typeof record.origin === "string" ? { origin: record.origin } : {}),
  });
  if (!validation.ok) return undefined;
  const status: ChatQuestionStatus = record.status === "answered" || record.status === "dismissed"
    ? record.status
    : "open";
  const answer = status === "answered"
    ? normalizeAnswer(record.answer, validation.value.options.length)
    : undefined;
  return {
    id: record.id,
    prompt: validation.value.prompt,
    options: validation.value.options,
    allow_free_text: validation.value.allow_free_text,
    ...(validation.value.origin ? { origin: validation.value.origin } : {}),
    ...(PROFILE_PURPOSES.includes(record.profile_summary as ProfilePurpose)
      ? { profile_summary: record.profile_summary as ProfilePurpose }
      : {}),
    // Una pregunta «contestada» sin respuesta legible vuelve a estar abierta.
    status: status === "answered" && !answer ? "open" : status,
    ...(answer ? { answer } : {}),
    ...(CHAT_QUESTION_OUTCOMES.includes(record.outcome as ChatQuestionOutcome)
      ? { outcome: record.outcome as ChatQuestionOutcome }
      : {}),
  };
}

/** Índice del último mensaje que lleva una pregunta, o -1. */
function lastQuestionIndex(messages: ReadonlyArray<QuestionCarrier>): number {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].question) return index;
  }
  return -1;
}

/**
 * ¿Hay una pregunta esperando respuesta? Solo la última pregunta cuenta, y
 * deja de estar pendiente si se contestó, se cerró o el usuario escribió otra
 * cosa después.
 */
export function hasPendingQuestion(messages: ReadonlyArray<QuestionCarrier>): boolean {
  const index = lastQuestionIndex(messages);
  if (index < 0) return false;
  if (messages[index].question?.status !== "open") return false;
  return !messages.slice(index + 1).some((message) => message.role === "user");
}

/**
 * ¿Se puede contestar todavía esta pregunta? Sí mientras siga abierta y sea la
 * más reciente de la conversación, aunque el usuario haya escrito otra cosa.
 */
export function isQuestionAnswerable(
  messages: ReadonlyArray<QuestionCarrier>,
  messageId: string,
): boolean {
  const index = lastQuestionIndex(messages);
  if (index < 0) return false;
  const message = messages[index];
  return message.id === messageId && message.question?.status === "open";
}

export type QuestionReply =
  | { kind: "option"; optionIndex: number }
  | { kind: "free_text"; text: string };

/** Texto que se enviará como mensaje del usuario, o `null` si no es válido. */
export function questionReplyText(question: ChatQuestion, reply: QuestionReply): string | null {
  if (reply.kind === "option") {
    return question.options[reply.optionIndex] ?? null;
  }
  if (!question.allow_free_text) return null;
  const text = reply.text.trim();
  if (!text || characterCount(text) > QUESTION_FREE_TEXT_MAX_CHARS) return null;
  return text;
}

export function answerChatQuestion(
  question: ChatQuestion,
  reply: QuestionReply,
  messageId: string,
  answeredAt: string,
): ChatQuestion {
  if (question.status !== "open") return question;
  const text = questionReplyText(question, reply);
  if (text === null) return question;
  return {
    ...question,
    status: "answered",
    answer: {
      text,
      option_index: reply.kind === "option" ? reply.optionIndex : null,
      message_id: messageId,
      answered_at: answeredAt,
    },
  };
}

export function dismissChatQuestion(question: ChatQuestion): ChatQuestion {
  return question.status === "open" ? { ...question, status: "dismissed" } : question;
}

/**
 * Nota que se añade al mensaje de Coach cuando viaja al proveedor. Sin ella,
 * Coach solo vería en el turno siguiente un «Sí, sigue igual» sin saber a qué
 * pregunta responde: al proveedor solo le llega el texto de cada mensaje.
 */
export function questionContextNote(question: ChatQuestion): string {
  const options = question.options.map((option) => `«${option}»`).join(", ");
  const freeText = question.allow_free_text ? "; también podía responder con texto libre" : "";
  const state = question.status === "answered" && question.answer
    ? question.answer.option_index === null
      ? `contestada con texto libre: «${question.answer.text}»`
      : `contestada con la opción «${question.answer.text}»`
    : question.status === "dismissed"
      ? "el usuario la cerró sin contestar"
      : "sin contestar";
  return `[Pregunta con botones que mostraste al usuario: «${question.prompt}». Opciones: ${options}${freeText}. Estado: ${state}.]`;
}

/**
 * Lo que Coach sabe de una pregunta que puso la app. No repite el texto libre:
 * ya viaja en su propio mensaje, si el filtro sanitario lo dejó salir.
 */
export function memorySuggestionContextNote(question: ChatQuestion): string {
  const chosen = question.answer && question.answer.option_index !== null
    ? ` El usuario contestó «${question.answer.text}».`
    : "";
  const states: Record<ChatQuestionOutcome, string> = {
    applied: "La app ya aplicó el cambio en la memoria.",
    kept: "Lo dejó como estaba: la memoria no cambió.",
    answered: "El usuario contestó con sus propias palabras: la app no cambió la memoria.",
    expired: "La pregunta dejó de tener sentido y la app no cambió la memoria.",
    undone: "La app aplicó el cambio y el usuario lo deshizo después.",
  };
  const outcome = question.outcome ?? (question.status === "answered" ? "answered" : null);
  const state = outcome ? states[outcome] : "El usuario no ha contestado: la memoria no cambió.";
  return `[Nota de la app, no escrita por el usuario: la app le preguntó por un dato de la memoria: «${question.prompt}».${chosen} ${state}]`;
}

export function withQuestionContext<T extends { content: string; question?: ChatQuestion }>(message: T): T {
  if (!message.question) return message;
  const note = questionContextNote(message.question);
  return { ...message, content: message.content.trim() ? `${message.content}\n\n${note}` : note };
}

/** Preguntas contestadas de un origen concreto, para quien las lanzó. */
export function answeredQuestionsByOrigin(
  messages: ReadonlyArray<QuestionCarrier>,
  origin: string,
): ChatQuestion[] {
  return messages
    .map((message) => message.question)
    .filter((question): question is ChatQuestion => question?.origin === origin && question.status === "answered");
}
