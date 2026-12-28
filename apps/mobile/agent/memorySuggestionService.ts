/**
 * Proponer, aceptar, rechazar y caducar sugerencias (GYM-299). La memoria solo
 * cambia en `accept` y `acceptAsStable`. Deshacer es el de siempre (`applyPersonalDataUndo`), con
 * `memorySuggestionOperationId` como identificador de la entrada.
 */
import { sha256 } from "@noble/hashes/sha2.js";

import type { StoredConversations } from "./conversationSearch";
import { civilDateOf, evaluateMemorySuggestion, type MemorySuggestionRejection } from "./memorySuggestionFilter";
import type { MemorySuggestionRepository } from "./memorySuggestionRepository";
import {
  emptyMemorySuggestionStore,
  readMemorySuggestionCandidate,
  type MemorySuggestion,
  type MemorySuggestionStore,
  type MemorySuggestionSurface,
  type PendingMemorySuggestion,
  type ResolvedMemorySuggestion,
} from "./memorySuggestions";
import { applyMemorySuggestion, MEMORY_SUGGESTION_TOOL_NAME, type PersonalDataStore } from "./personalData";
import { hasToolOperationReceipt } from "./toolOperationReceipts";

export function memorySuggestionOperationId(suggestionId: string): string {
  return Array.from(
    sha256(new TextEncoder().encode(`memory-suggestion:${suggestionId}`)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

function resolved(
  suggestion: MemorySuggestion,
  status: ResolvedMemorySuggestion["status"],
  now: number,
  surface?: MemorySuggestionSurface,
): ResolvedMemorySuggestion {
  return {
    id: suggestion.id,
    status,
    resolvedAt: new Date(now).toISOString(),
    ...(surface ? { resolvedIn: surface } : {}),
    fingerprints: suggestion.fingerprints,
  };
}

/** Cambia las pendientes que devuelva `change`; si ninguna cambia, el mismo almacén. */
function mapPending(
  store: MemorySuggestionStore,
  change: (suggestion: PendingMemorySuggestion) => MemorySuggestion,
): MemorySuggestionStore {
  let changed = false;
  const suggestions = store.suggestions.map((suggestion) => {
    if (suggestion.status !== "pending") return suggestion;
    const next = change(suggestion);
    if (next !== suggestion) changed = true;
    return next;
  });
  return changed ? { ...store, suggestions } : store;
}

/** Al borrar toda la memoria: un `add` no tiene revisión que lo pare. */
export function expirePendingMemorySuggestions(
  repository: MemorySuggestionRepository,
  now = Date.now(),
): Promise<void> {
  return repository.update((store) => mapPending(store, (item) => resolved(item, "expired", now)));
}

/**
 * Al importar una copia: las pendientes hablaban de otra memoria, y sus
 * conversaciones se dan por repasadas para que lo rechazado no vuelva.
 */
export function resetMemorySuggestions(
  repository: MemorySuggestionRepository,
  conversations: StoredConversations,
): Promise<void> {
  const cursors: Record<string, string> = {};
  for (const [threadId, messages] of Object.entries(conversations.messagesByThread ?? {})) {
    const last = messages[messages.length - 1];
    if (last) cursors[threadId] = last.id;
  }
  return repository.replace({ ...emptyMemorySuggestionStore(), cursors });
}

export type MemorySuggestionMemory = {
  read(): Promise<PersonalDataStore>;
  update(change: (current: PersonalDataStore) => PersonalDataStore): Promise<void>;
};

export type MemorySuggestionDependencies = {
  repository: MemorySuggestionRepository;
  memory: MemorySuggestionMemory;
  conversations(): Promise<StoredConversations>;
  /** Único e irrepetible: el recibo de la memoria sobrevive a la bandeja. */
  createId(): string;
  now?(): number;
};

export type MemorySuggestionProposal = {
  added: PendingMemorySuggestion[];
  rejected: Array<{ input: unknown; reason: MemorySuggestionRejection | "invalid_shape" }>;
};

export type MemorySuggestionResolution = MemorySuggestion["status"] | "missing";

export type MemorySuggestionService = ReturnType<typeof createMemorySuggestionService>;

export function createMemorySuggestionService(dependencies: MemorySuggestionDependencies) {
  const { repository, memory, conversations, createId } = dependencies;
  const now = dependencies.now ?? Date.now;
  let queue: Promise<unknown> = Promise.resolve();

  function exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  }

  function wasApplied(store: PersonalDataStore, id: string): boolean {
    return hasToolOperationReceipt(
      store.toolOperationReceipts, memorySuggestionOperationId(id), MEMORY_SUGGESTION_TOOL_NAME, now(),
    );
  }

  async function settle(id: string, status: ResolvedMemorySuggestion["status"], surface?: MemorySuggestionSurface) {
    await repository.update((store) => mapPending(store, (item) => (
      item.id === id ? resolved(item, status, now(), surface) : item
    )));
  }

  /** Termina las aceptaciones que se cortaron después de escribir la memoria. */
  async function finishInterrupted(): Promise<void> {
    const store = await repository.read();
    if (!store.suggestions.some((item) => item.status === "pending" && item.acceptingIn)) return;
    const stored = await memory.read();
    await repository.update((current) => mapPending(current, (item) => (
      item.acceptingIn && wasApplied(stored, item.id) ? resolved(item, "accepted", now(), item.acceptingIn) : item
    )));
  }

  async function find(id: string): Promise<MemorySuggestion | undefined> {
    return (await repository.read()).suggestions.find((item) => item.id === id);
  }

  /** `asStable`: el usuario dice que el hecho puntual es algo crónico. */
  function apply(id: string, surface: MemorySuggestionSurface, asStable: boolean): Promise<MemorySuggestionResolution> {
    return exclusive(async () => {
      await finishInterrupted();
      const suggestion = await find(id);
      if (!suggestion) return "missing";
      if (suggestion.status !== "pending") return suggestion.status;
      if (asStable && suggestion.type !== "mark_past") throw new Error("Solo un hecho puntual se puede guardar como rasgo.");
      const talked = await conversations();
      await repository.update((store) => mapPending(store, (item) => (
        item.id === id ? { ...item, acceptingIn: surface } : item
      )));
      let status: "accepted" | "expired" = "accepted";
      const { suggestions } = await repository.read();
      // Se comprueba y se escribe sobre la misma lectura de la memoria.
      await memory.update((current) => {
        if (wasApplied(current, id)) return current;
        const verdict = evaluateMemorySuggestion(suggestion, {
          fields: current.fields,
          conversations: talked,
          suggestions,
          today: civilDateOf(new Date(now())),
          ignoreId: id,
        });
        if (!verdict.ok) {
          status = "expired";
          return current;
        }
        return applyMemorySuggestion(current, {
          operationId: memorySuggestionOperationId(id),
          type: asStable ? "mark_stable" : suggestion.type,
          targetIds: suggestion.targets.map((target) => target.id),
          change: asStable ? {} : suggestion.change,
          source: { threadId: suggestion.origin.threadId, messageId: suggestion.origin.messageId },
        }, now());
      });
      await settle(id, status, surface);
      return status;
    });
  }

  function dismiss(
    id: string,
    status: "rejected" | "answered",
    surface: MemorySuggestionSurface,
  ): Promise<MemorySuggestionResolution> {
    return exclusive(async () => {
      await finishInterrupted();
      const suggestion = await find(id);
      if (!suggestion) return "missing";
      if (suggestion.status !== "pending") return suggestion.status;
      await settle(id, status, surface);
      return status;
    });
  }

  return {
    /**
     * Guarda las que pasan el filtro y, en la misma escritura, hasta dónde se ha
     * repasado cada conversación.
     */
    propose: (inputs: readonly unknown[], cursors: Readonly<Record<string, string>>): Promise<MemorySuggestionProposal> =>
      exclusive(async () => {
        await finishInterrupted();
        const [stored, talked] = await Promise.all([memory.read(), conversations()]);
        let proposal: MemorySuggestionProposal = { added: [], rejected: [] };
        await repository.update((store) => {
          proposal = { added: [], rejected: [] };
          const suggestions = [...store.suggestions];
          for (const input of inputs) {
            const candidate = readMemorySuggestionCandidate(input);
            if (!candidate) {
              proposal.rejected.push({ input, reason: "invalid_shape" });
              continue;
            }
            const verdict = evaluateMemorySuggestion(candidate, {
              fields: stored.fields, conversations: talked, suggestions, today: civilDateOf(new Date(now())),
            });
            if (!verdict.ok) {
              proposal.rejected.push({ input, reason: verdict.reason });
              continue;
            }
            const suggestion: PendingMemorySuggestion = {
              ...candidate,
              id: createId(),
              status: "pending",
              origin: { ...candidate.origin, date: verdict.date },
              createdAt: new Date(now()).toISOString(),
              fingerprints: verdict.fingerprints,
            };
            suggestions.push(suggestion);
            proposal.added.push(suggestion);
          }
          return { ...store, cursors: { ...store.cursors, ...cursors }, suggestions };
        });
        return proposal;
      }),

    accept: (id: string, surface: MemorySuggestionSurface) => apply(id, surface, false),

    /**
     * «Es algo crónico»: solo para `mark_past` y solo porque lo pulsa el usuario.
     * No es un tipo de sugerencia, así que el modelo no puede proponerlo.
     */
    acceptAsStable: (id: string, surface: MemorySuggestionSurface) => apply(id, surface, true),

    reject: (id: string, surface: MemorySuggestionSurface) => dismiss(id, "rejected", surface),

    /** Contestada con texto libre: se resuelve sin tocar la memoria. */
    settleAsAnswered: (id: string) => dismiss(id, "answered", "chat"),

    /** Caduca las que ya no pasan el filtro: datos cambiados o conversación borrada. */
    expireStale: (): Promise<void> => exclusive(async () => {
      await finishInterrupted();
      const [stored, talked] = await Promise.all([memory.read(), conversations()]);
      await repository.update((store) => mapPending(store, (item) => {
        const verdict = evaluateMemorySuggestion(item, {
          fields: stored.fields,
          conversations: talked,
          suggestions: [],
          today: civilDateOf(new Date(now())),
        });
        return verdict.ok ? item : resolved(item, "expired", now());
      }));
    }),

    /** Las que esperan respuesta. */
    pending: (): Promise<PendingMemorySuggestion[]> => exclusive(async () => {
      await finishInterrupted();
      return (await repository.read()).suggestions
        .filter((item): item is PendingMemorySuggestion => item.status === "pending");
    }),
  };
}
