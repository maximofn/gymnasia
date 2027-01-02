/**
 * Sugerencias de memoria dentro del chat, sin React: cuándo se pregunta, qué
 * pasa al pulsar un botón y «Deshacer». Pulsar un botón no llama a la IA.
 */
import type { ChatMessage } from "../agent/chatModel";
import { memorySuggestionIdOf, type ChatQuestionOutcome } from "../agent/chatQuestions";
import {
  answerSuggestionQuestion,
  askedSuggestionIds,
  createSuggestionQuestionMessage,
  insertSuggestionQuestion,
  isConversationFree,
  markSuggestionUndone,
  reconcileSuggestionQuestions,
  suggestionsAnsweredInWords,
  type MemorySuggestion,
} from "../agent/memorySuggestionChat";
import { chatMemorySuggestionQuestion } from "../agent/memorySuggestionPresentation";
import { memorySuggestionOperationId, type MemorySuggestionService } from "../agent/memorySuggestionService";
import { MEMORY_SUGGESTION_TOOL_NAME, type PersonalDataUndoOutcome } from "../agent/personalData";
import type { PersonalDataState } from "../agent/personalDataRepository";
import { listUndoEntries } from "../agent/toolUndoJournal";
import { FAILED, UNDO_NOTICES, type MemorySuggestionNotice } from "./memorySuggestionPanel";

export type MemorySuggestionChatState = {
  /** Hay una respuesta guardándose: los botones esperan. */
  busy: boolean;
  /** Entradas del historial que aún se pueden deshacer. */
  undoable: ReadonlySet<string>;
  /** Lo último que falló, junto a su tarjeta. */
  notice: (MemorySuggestionNotice & { messageId: string }) | null;
};

export type SuggestionCardStatus = {
  tone: "info" | "error";
  text: string;
  canUndo: boolean;
};

type Threads = Record<string, ChatMessage[]>;

export type MemorySuggestionChatSource = {
  service: Pick<
    MemorySuggestionService,
    "accept" | "acceptAsStable" | "reject" | "settleAsAnswered" | "expireStale" | "pending"
  >;
  suggestions(): Promise<readonly MemorySuggestion[]>;
  inspectMemory(): Promise<PersonalDataState>;
  undo(entryId: string): Promise<PersonalDataUndoOutcome>;
  threads(): Threads;
  /** Siempre sobre lo último guardado. */
  updateThreads(change: (threads: Threads) => Threads): void;
  /** Conversación a la vista y en reposo, o `null` si no se puede preguntar. */
  idleThreadId(): string | null;
  createId(): string;
  now?(): number;
};

const OUTCOME_TEXTS: Record<ChatQuestionOutcome, string | null> = {
  applied: "Memoria actualizada.",
  kept: "De acuerdo, se queda como estaba.",
  answered: null,
  expired: "Ya no hace falta contestar: el dato o la conversación han cambiado.",
  undone: "Cambio deshecho. El dato vuelve a estar como antes.",
};

/** Lo que se lee bajo una pregunta de la app; `null` en las que hace Coach. */
export function suggestionCardStatus(
  message: ChatMessage, state: MemorySuggestionChatState,
): SuggestionCardStatus | null {
  const id = memorySuggestionIdOf(message);
  const question = message.question;
  if (!id || !question) return null;
  const canUndo = question.outcome === "applied" && state.undoable.has(memorySuggestionOperationId(id));
  if (state.notice?.messageId === message.id) {
    return { tone: state.notice.tone, text: state.notice.text, canUndo };
  }
  const text = question.outcome
    ? OUTCOME_TEXTS[question.outcome]
    : question.status === "answered"
      ? null
      : question.status === "dismissed"
        ? "Puedes contestarla cuando quieras en Ajustes → Memoria."
        : "Es una sugerencia sobre tu memoria. La ves completa en Ajustes → Memoria.";
  return text ? { tone: "info", text, canUndo } : null;
}

const ANSWER_IN_SETTINGS: MemorySuggestionNotice = {
  tone: "error", text: "No se ha podido aplicar desde aquí. Contéstala en Ajustes → Memoria.",
};

export function createMemorySuggestionChat(source: MemorySuggestionChatSource) {
  const { service } = source;
  const findMessage = (messageId: string) => (
    Object.values(source.threads()).flat().find((message) => message.id === messageId)
  );
  const now = source.now ?? Date.now;
  const listeners = new Set<() => void>();
  let state: MemorySuggestionChatState = { busy: false, undoable: new Set(), notice: null };
  // Como mucho una por apertura; contestar la de otro día también cuenta.
  let doneThisLaunch = false;
  let asking = false;

  function set(next: Partial<MemorySuggestionChatState>): void {
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener();
  }

  /** Pone las tarjetas al día con la bandeja. Si no se puede leer, no toca nada. */
  async function sync(): Promise<void> {
    const { store: memory } = await source.inspectMemory();
    const undoable = new Set(listUndoEntries(memory?.toolUndoJournal ?? [], now())
      .filter((entry) => entry.toolName === MEMORY_SUGGESTION_TOOL_NAME)
      .map((entry) => entry.id));
    if (undoable.size !== state.undoable.size || [...undoable].some((id) => !state.undoable.has(id))) set({ undoable });
    let suggestions = await source.suggestions();
    // Con una respuesta a medias la tarjeta la termina quien la empezó.
    if (state.busy) return;
    const answered = suggestionsAnsweredInWords(source.threads(), suggestions);
    for (const id of answered) await service.settleAsAnswered(id);
    if (answered.length > 0) suggestions = await source.suggestions();
    source.updateThreads((threads) => reconcileSuggestionQuestions(threads, suggestions));
  }

  const safeSync = () => sync().catch(() => undefined);

  async function ask(): Promise<void> {
    const idle = () => {
      const threadId = source.idleThreadId();
      return threadId && isConversationFree(source.threads()[threadId] ?? []) ? threadId : null;
    };
    const threadId = idle();
    if (!threadId) return;
    await service.expireStale();
    const pending = await service.pending();
    const { store: memory } = await source.inspectMemory();
    if (!memory) return;
    const asked = askedSuggestionIds(source.threads());
    for (const suggestion of pending) {
      if (asked.has(suggestion.id)) continue;
      const message = createSuggestionQuestionMessage(suggestion, memory, source.createId(), new Date(now()).toISOString());
      if (!message) continue;
      if (idle() !== threadId) return;
      doneThisLaunch = true;
      source.updateThreads((threads) => insertSuggestionQuestion(threads, threadId, message));
      return;
    }
  }

  async function run(messageId: string, work: (id: string) => Promise<MemorySuggestionNotice | null>): Promise<void> {
    const message = findMessage(messageId);
    const id = message ? memorySuggestionIdOf(message) : null;
    if (!id || state.busy) return;
    doneThisLaunch = true;
    set({ busy: true, notice: null });
    const notice = await work(id).catch(() => FAILED);
    set({ busy: false, notice: notice && { ...notice, messageId } });
    await safeSync();
  }

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    sync: safeSync,

    /** Pregunta por la sugerencia más antigua que no haya salido ya, si es buen momento. */
    async maybeAsk(): Promise<void> {
      if (doneThisLaunch || asking) return;
      asking = true;
      await ask().catch(() => undefined);
      asking = false;
    },

    answerOption: (messageId: string, optionIndex: number) => run(messageId, async (id) => {
      const label = findMessage(messageId)?.question?.options[optionIndex];
      const suggestion = (await service.pending()).find((item) => item.id === id);
      const { store: memory } = await source.inspectMemory();
      if (!memory) return FAILED;
      const question = suggestion ? chatMemorySuggestionQuestion(suggestion, memory) : null;
      const action = question?.options.find((option) => option.label === label)?.action;
      if (!action) {
        // El dato cambió desde que se preguntó: se retira en vez de adivinar.
        await service.expireStale();
        return (await service.pending()).some((item) => item.id === id) ? ANSWER_IN_SETTINGS : null;
      }
      const result = action === "reject"
        ? await service.reject(id, "chat")
        : action === "stable"
          ? await service.acceptAsStable(id, "chat")
          : await service.accept(id, "chat");
      if (result === (action === "reject" ? "rejected" : "accepted")) {
        source.updateThreads((threads) => answerSuggestionQuestion(
          threads, messageId, optionIndex, action === "reject" ? "kept" : "applied", new Date(now()).toISOString(),
        ));
      }
      return null;
    }),

    /** El usuario contestó con texto y su mensaje ya está en la conversación. */
    async answeredInWords(messageId: string): Promise<void> {
      const message = findMessage(messageId);
      const id = message ? memorySuggestionIdOf(message) : null;
      if (!id) return;
      doneThisLaunch = true;
      await service.settleAsAnswered(id).catch(() => undefined);
    },

    /** Cerrar con la ✕ deja la sugerencia pendiente en Ajustes. */
    dismissed: (messageId: string) => {
      const message = findMessage(messageId);
      if (message && memorySuggestionIdOf(message)) doneThisLaunch = true;
    },

    undo: (messageId: string) => run(messageId, async (id) => {
      const { kind } = await source.undo(memorySuggestionOperationId(id));
      return kind === "undone" ? null : UNDO_NOTICES[kind];
    }),

    /** Alguien (el chat, Ajustes o Coach) deshizo un cambio de la memoria. */
    undone: (entryId: string) => source.updateThreads((threads) => markSuggestionUndone(threads, entryId)),
  };
}
