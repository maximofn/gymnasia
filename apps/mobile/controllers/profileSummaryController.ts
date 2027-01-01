/**
 * Perfil que se usa para cada plan: lo que se ve en la tarjeta del chat y en
 * Ajustes → Memoria, y las acciones de confirmarlo y borrarlo.
 */
import type { ProfilePurpose } from "../agent/profileDatum";
import { PROFILE_PURPOSES } from "../agent/profileDatum";
import {
  summarizeProfile,
  type ProfileConfirmationOutcome,
  type ProfileSources,
  type ProfileSummary,
  type ProfileSummaryItem,
} from "../agent/profileSummary";

export type { ProfilePurpose, ProfileSummary };

export type ProfileSummariesState = {
  /** `null` hasta la primera lectura o si la memoria no se puede leer. */
  summaries: Readonly<Record<ProfilePurpose, ProfileSummary>> | null;
  busy: boolean;
  notice: { purpose: ProfilePurpose; tone: "info" | "error"; text: string } | null;
};

export type ProfileSummariesStorage = {
  load(): Promise<ProfileSources>;
  confirm(purpose: ProfilePurpose, shown: readonly ProfileSummaryItem[]): Promise<ProfileConfirmationOutcome>;
  forget(purpose: ProfilePurpose): Promise<void>;
};

export type ProfileSummaries = ReturnType<typeof createProfileSummaries>;

export function createProfileSummaries(storage: ProfileSummariesStorage, now: () => Date = () => new Date()) {
  let state: ProfileSummariesState = { summaries: null, busy: false, notice: null };
  let lastRead = 0;
  const listeners = new Set<() => void>();
  const set = (change: Partial<ProfileSummariesState>) => {
    state = { ...state, ...change };
    for (const listener of [...listeners]) listener();
  };

  async function refresh(): Promise<void> {
    const read = ++lastRead;
    const summaries = await storage.load().then(
      (sources) => Object.fromEntries(
        PROFILE_PURPOSES.map((purpose) => [purpose, summarizeProfile(purpose, sources, now())]),
      ) as Record<ProfilePurpose, ProfileSummary>,
      () => null,
    );
    // Una lectura anterior que acaba después no pisa a la última.
    if (read === lastRead) set({ summaries });
  }

  async function act(purpose: ProfilePurpose, work: () => Promise<ProfileSummariesState["notice"]>): Promise<boolean> {
    if (state.busy) return false;
    set({ busy: true, notice: null });
    let notice: ProfileSummariesState["notice"];
    try {
      notice = await work();
    } catch {
      notice = { purpose, tone: "error", text: "No se pudo guardar. No se ha cambiado nada; vuelve a intentarlo." };
    }
    await refresh();
    set({ busy: false, notice });
    return notice?.tone !== "error";
  }

  return {
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    /** Confirma lo que se está viendo. `false` si no se ha podido. */
    confirm: (purpose: ProfilePurpose) => act(purpose, async () => {
      const shown = state.summaries?.[purpose];
      if (!shown) return { purpose, tone: "error", text: "No se puede leer tu perfil. Vuelve a intentarlo." };
      const outcome = await storage.confirm(purpose, shown.items);
      if (outcome === "confirmed") return null;
      return {
        purpose,
        tone: "error",
        text: outcome === "changed"
          ? "Tus datos han cambiado mientras los revisabas. Míralos otra vez antes de confirmar."
          : "Quedan preguntas por contestar antes de confirmar.",
      };
    }),
    forget: (purpose: ProfilePurpose) => act(purpose, async () => {
      await storage.forget(purpose);
      return { purpose, tone: "info", text: "Perfil borrado. Coach te volverá a preguntar cuando le pidas un plan." };
    }),
    clearNotice: () => { if (state.notice) set({ notice: null }); },
  };
}

/** Mensaje que se deja escrito en el chat para revisar el perfil con Coach. */
export const REVIEW_PROFILE_MESSAGE: Record<ProfilePurpose, string> = {
  training: "Quiero revisar mi perfil para la rutina",
  diet: "Quiero revisar mi perfil para la dieta",
};
