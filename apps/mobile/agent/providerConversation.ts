/**
 * Qué parte de una conversación guardada puede salir del dispositivo (GYM-296,
 * ticket para que un mensaje frenado por el filtro sanitario no llegue después
 * al proveedor; GYM-303, ticket para que una respuesta bloqueada tampoco vuelva
 * a enviarse a Google).
 *
 * Todo envío de conversación a un proveedor pasa por `messagesForProvider`. El
 * usuario sigue viendo sus mensajes: aquí solo se transforma lo que viaja.
 */
import { excludeLocalDisclosureMessages } from "./aiTransparency";
import type { ChatMessage } from "./chatModel";
import { memorySuggestionContextNote, memorySuggestionIdOf } from "./chatQuestions";

/** Ocupa el sitio del mensaje frenado, para que los turnos sigan alternando. */
export const STOPPED_MESSAGE_NOTE =
  "[La app detuvo este mensaje por seguridad antes de enviarlo. No conoces su contenido.]";
/** Sustituye al aviso local, cuyo texto diría de qué trataba el mensaje. */
export const STOPPED_NOTICE_NOTE = "[La app mostró un aviso de seguridad.]";
export const STOPPED_ANSWER_NOTE = "respuesta retenida por la app";

/**
 * Cuando el filtro frena el mensaje del usuario, el aviso que le sigue no tiene
 * proveedor, porque no se llamó a ninguno. Si lo frenado fue la respuesta, sí
 * lo tiene, y el mensaje del usuario ya había salido.
 */
export function isStoppedBeforeSending(messages: readonly ChatMessage[], index: number): boolean {
  const next = messages[index + 1];
  return messages[index]?.role === "user"
    && next?.kind === "health_safety_intervention"
    && !next.report_context?.provider;
}

/**
 * Intervención sanitaria que sustituye a una respuesta bloqueada del asistente.
 * Al pasarla por `placeholder` se conserva el aviso visible (`content`) y se
 * descarta `googleTurn` (pasos de modelo, pensamiento y herramientas), tanto en
 * turnos nuevos como en conversaciones ya guardadas.
 */
export function isBlockedResponse(message: ChatMessage): boolean {
  return message.role === "assistant" && message.kind === "health_safety_intervention";
}

/** Solo lo necesario para mantener el turno: nada más del original. */
function placeholder(message: ChatMessage, content: string): ChatMessage {
  return {
    id: message.id,
    role: message.role,
    content,
    created_at: message.created_at,
    ...(message.utc_offset_minutes === undefined ? {} : { utc_offset_minutes: message.utc_offset_minutes }),
  };
}

/**
 * Las preguntas de la app sobre la memoria no son respuestas de Coach: viajan
 * como nota en el siguiente mensaje del usuario. Sueltas podrían abrir la
 * conversación, y Anthropic exige que empiece el usuario.
 */
function foldMemorySuggestionQuestions(messages: readonly ChatMessage[]): ChatMessage[] {
  const folded: ChatMessage[] = [];
  let notes: string[] = [];
  for (const message of messages) {
    if (message.question && memorySuggestionIdOf(message)) {
      notes.push(memorySuggestionContextNote(message.question));
    } else if (message.role === "user" && notes.length > 0) {
      const text = notes.join("\n");
      folded.push({
        ...message,
        content: `${text}\n\n${message.content}`,
        ...(message.googleInput ? { googleInput: [{ type: "text", text }, ...message.googleInput] } : {}),
      });
      notes = [];
    } else {
      folded.push(message);
    }
  }
  return folded;
}

export function messagesForProvider(messages: readonly ChatMessage[]): ChatMessage[] {
  const stoppedIds = new Set(
    messages.filter((_, index) => isStoppedBeforeSending(messages, index)).map((message) => message.id),
  );
  return foldMemorySuggestionQuestions(excludeLocalDisclosureMessages(messages.map((message, index) => {
    if (stoppedIds.has(message.id)) return placeholder(message, STOPPED_MESSAGE_NOTE);
    if (isStoppedBeforeSending(messages, index - 1)) return placeholder(message, STOPPED_NOTICE_NOTE);
    if (isBlockedResponse(message)) return placeholder(message, message.content);
    // Una respuesta escrita a una pregunta con botones queda copiada dentro de
    // la pregunta, y viajaría con el mensaje de Coach que la hizo.
    const answer = message.question?.answer;
    if (message.question && answer && stoppedIds.has(answer.message_id)) {
      return { ...message, question: { ...message.question, answer: { ...answer, text: STOPPED_ANSWER_NOTE } } };
    }
    return message;
  })));
}
