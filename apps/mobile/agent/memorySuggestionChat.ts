/**
 * Preguntar por una sugerencia de memoria dentro del chat (GYM-301, ticket para
 * mostrar y resolver las sugerencias de memoria). Funciones puras: cuándo está
 * libre la conversación, qué mensaje se inserta y cómo se pone al día la tarjeta
 * con la bandeja, que es la que manda.
 */
import type { ChatMessage } from "./chatModel";
import {
  answerChatQuestion,
  hasPendingQuestion,
  memorySuggestionIdOf,
  memorySuggestionOrigin,
  type ChatQuestion,
  type ChatQuestionOutcome,
} from "./chatQuestions";
import { chatMemorySuggestionQuestion } from "./memorySuggestionPresentation";
import { memorySuggestionOperationId } from "./memorySuggestionService";
import type { MemorySuggestion, PendingMemorySuggestion } from "./memorySuggestions";
import type { PersonalDataStore } from "./personalData";

export type { MemorySuggestion } from "./memorySuggestions";

type Threads = Readonly<Record<string, ChatMessage[]>>;

/** Nada pendiente, nada en marcha y lo último no es un error ni un aviso de salud. */
export function isConversationFree(messages: readonly ChatMessage[]): boolean {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "assistant" || last.is_streaming) return false;
  if (last.kind === "technical_error" || last.kind === "health_safety_intervention") return false;
  return !hasPendingQuestion(messages);
}

export function createSuggestionQuestionMessage(
  suggestion: PendingMemorySuggestion,
  memory: PersonalDataStore,
  id: string,
  createdAt: string,
): ChatMessage | null {
  const question = chatMemorySuggestionQuestion(suggestion, memory);
  if (!question) return null;
  return {
    id,
    role: "assistant",
    // Sin texto: la pregunta no se repasa, no se busca y no se puede denunciar
    // como respuesta de la IA.
    content: "",
    question: {
      id: `question_${id}`,
      prompt: question.prompt,
      options: question.options.map((option) => option.label),
      allow_free_text: true,
      origin: memorySuggestionOrigin(suggestion.id),
      status: "open",
    },
    created_at: createdAt,
  };
}

/** Sugerencias por las que ya se preguntó: cada una sale en el chat una sola vez. */
export function askedSuggestionIds(threads: Threads): Set<string> {
  return new Set(Object.values(threads).flat().flatMap((message) => memorySuggestionIdOf(message) ?? []));
}

/** Vuelve a comprobarlo todo sobre lo último guardado; si algo cambió, no inserta. */
export function insertSuggestionQuestion<T extends Threads>(threads: T, threadId: string, message: ChatMessage): T {
  const id = memorySuggestionIdOf(message);
  const messages = threads[threadId];
  if (!id || !messages || !isConversationFree(messages) || askedSuggestionIds(threads).has(id)) return threads;
  return { ...threads, [threadId]: [...messages, message] };
}

/** Cambia la pregunta de una sugerencia. Si nada cambia, los mismos objetos. */
function mapSuggestionQuestions<T extends Threads>(
  threads: T,
  change: (question: ChatQuestion, suggestionId: string, message: ChatMessage) => ChatQuestion,
): T {
  let changed = false;
  const next = Object.fromEntries(Object.entries(threads).map(([threadId, messages]) => {
    let threadChanged = false;
    const mapped = messages.map((message) => {
      const id = memorySuggestionIdOf(message);
      if (!id || !message.question) return message;
      const question = change(message.question, id, message);
      if (question === message.question) return message;
      threadChanged = true;
      return { ...message, question };
    });
    changed = changed || threadChanged;
    return [threadId, threadChanged ? mapped : messages];
  }));
  return changed ? next as T : threads;
}

/** Deja puesta la opción pulsada. No hay mensaje del usuario: se guarda el propio. */
export function answerSuggestionQuestion<T extends Threads>(
  threads: T, messageId: string, optionIndex: number, outcome: ChatQuestionOutcome, answeredAt: string,
): T {
  return mapSuggestionQuestions(threads, (question, _id, message) => {
    if (message.id !== messageId) return question;
    const answered = answerChatQuestion(question, { kind: "option", optionIndex }, messageId, answeredAt);
    return answered === question ? question : { ...answered, outcome };
  });
}

/** `entryId`: la entrada del historial de deshacer, venga de donde venga la orden. */
export function markSuggestionUndone<T extends Threads>(threads: T, entryId: string): T {
  return mapSuggestionQuestions(threads, (question, id) => (
    question.outcome !== "undone" && memorySuggestionOperationId(id) === entryId
      ? { ...question, status: question.status === "open" ? "dismissed" : question.status, outcome: "undone" }
      : question
  ));
}

const OUTCOME_BY_STATUS: Record<Exclude<MemorySuggestion["status"], "pending">, ChatQuestionOutcome> = {
  accepted: "applied",
  rejected: "kept",
  answered: "answered",
  expired: "expired",
};

/**
 * Cierra las tarjetas cuya sugerencia ya se resolvió, caducó o no existe (tras
 * importar una copia, por ejemplo). Repetirla no cambia nada más.
 */
export function reconcileSuggestionQuestions<T extends Threads>(
  threads: T, suggestions: readonly MemorySuggestion[],
): T {
  const statuses = new Map(suggestions.map((item) => [item.id, item.status]));
  return mapSuggestionQuestions(threads, (question, id) => {
    if (question.outcome) return question;
    const status = statuses.get(id) ?? "expired";
    if (status === "pending") return question;
    const answeredInWords = question.status === "answered" && question.answer?.option_index === null;
    return {
      ...question,
      status: question.status === "open" ? "dismissed" : question.status,
      outcome: answeredInWords ? "answered" : OUTCOME_BY_STATUS[status],
    };
  });
}

/** Contestadas con texto en el chat y aún pendientes en la bandeja: hay que cerrarlas. */
export function suggestionsAnsweredInWords(threads: Threads, suggestions: readonly MemorySuggestion[]): string[] {
  const pending = new Set(suggestions.filter((item) => item.status === "pending").map((item) => item.id));
  return Object.values(threads).flat().flatMap((message) => {
    const id = memorySuggestionIdOf(message);
    return id && pending.has(id) && message.question?.status === "answered" && message.question.answer?.option_index === null
      ? [id]
      : [];
  });
}
