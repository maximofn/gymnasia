/**
 * Estado de «Sugerencias de Coach» en Ajustes → Memoria, sin React. Manda lo
 * guardado: cada acción pasa por el servicio y después se vuelve a leer.
 */
import {
  presentAppliedMemorySuggestions,
  presentMemorySuggestion,
  type AppliedMemorySuggestionView,
  type MemorySuggestionAction,
  type MemorySuggestionView,
} from "../agent/memorySuggestionPresentation";
import type { MemorySuggestionResolution, MemorySuggestionService } from "../agent/memorySuggestionService";
import type { PersonalDataUndoOutcome } from "../agent/personalData";
import type { PersonalDataState } from "../agent/personalDataRepository";

export type MemorySuggestionNotice = { tone: "info" | "error"; text: string };

export type MemorySuggestionPanelState = {
  pending: ReadonlyArray<MemorySuggestionView>;
  applied: ReadonlyArray<AppliedMemorySuggestionView>;
  /** Hay una respuesta guardándose: los botones esperan. */
  busy: boolean;
  notice: MemorySuggestionNotice | null;
  /** Junto a qué lista va el aviso: la del botón que se pulsó. */
  noticeArea: "pending" | "applied";
};

export type MemorySuggestionPanelSource = {
  service: Pick<MemorySuggestionService, "accept" | "acceptAsStable" | "reject" | "expireStale" | "pending">;
  inspectMemory(): Promise<PersonalDataState>;
  conversations(): Parameters<typeof presentMemorySuggestion>[2];
  undo(entryId: string): Promise<PersonalDataUndoOutcome>;
  /** Avisa cuando cambian la memoria o las sugerencias. */
  subscribe(listener: () => void): () => void;
  now?(): number;
};

const FAILED: MemorySuggestionNotice = { tone: "error", text: "No se ha podido guardar. Vuelve a intentarlo." };

function resolutionNotice(action: MemorySuggestionAction, result: MemorySuggestionResolution): MemorySuggestionNotice {
  if (result === "expired" || result === "missing") {
    return { tone: "error", text: "Esa sugerencia ya no sirve porque el dato o la conversación han cambiado. No se ha tocado nada." };
  }
  if (result !== (action === "reject" ? "rejected" : "accepted")) {
    return { tone: "info", text: "Ya habías respondido a esa sugerencia." };
  }
  return {
    tone: "info",
    text: action === "reject"
      ? "De acuerdo, se queda como estaba."
      : "Cambio aplicado. Puedes deshacerlo durante 7 días.",
  };
}

const UNDO_NOTICES: Record<PersonalDataUndoOutcome["kind"], MemorySuggestionNotice> = {
  undone: { tone: "info", text: "Cambio deshecho. El dato vuelve a estar como antes." },
  replayed: { tone: "info", text: "Ese cambio ya estaba deshecho." },
  missing: { tone: "error", text: "Ese cambio ya no se puede deshacer: ya se deshizo o han pasado 7 días." },
  conflict: { tone: "error", text: "El dato ha cambiado después, así que no se puede deshacer sin perder ese cambio. No se ha tocado nada." },
};

export function createMemorySuggestionPanel(source: MemorySuggestionPanelSource) {
  const listeners = new Set<() => void>();
  const now = source.now ?? Date.now;
  let state: MemorySuggestionPanelState = { pending: [], applied: [], busy: false, notice: null, noticeArea: "pending" };
  let loadSequence = 0;

  function set(next: Partial<MemorySuggestionPanelState>): void {
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener();
  }

  /** Antes de leer caduca las que ya no valen, para no enseñarlas. */
  async function refresh(): Promise<void> {
    const sequence = (loadSequence += 1);
    // Con la bandeja ilegible no hay sugerencias, pero se puede seguir deshaciendo.
    const waiting = await source.service.expireStale()
      .then(() => source.service.pending())
      .catch(() => []);
    const { store } = await source.inspectMemory();
    if (sequence !== loadSequence) return;
    const conversations = source.conversations();
    set(store
      ? {
          pending: waiting.flatMap((item) => presentMemorySuggestion(item, store, conversations) ?? []),
          applied: presentAppliedMemorySuggestions(store, now()),
        }
      : { pending: [], applied: [] });
  }

  async function run(noticeArea: MemorySuggestionPanelState["noticeArea"], work: () => Promise<MemorySuggestionNotice>): Promise<void> {
    if (state.busy) return;
    set({ busy: true, notice: null, noticeArea });
    const notice = await work().catch(() => FAILED);
    await refresh().catch(() => undefined);
    set({ busy: false, notice });
  }

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    clearNotice: () => { if (state.notice) set({ notice: null }); },
    resolve: (id: string, action: MemorySuggestionAction) => run("pending", async () => {
      const { service } = source;
      const result = action === "reject"
        ? await service.reject(id, "settings")
        : action === "stable"
          ? await service.acceptAsStable(id, "settings")
          : await service.accept(id, "settings");
      return resolutionNotice(action, result);
    }),
    undo: (entryId: string) => run("applied", async () => UNDO_NOTICES[(await source.undo(entryId)).kind]),
  };
}
