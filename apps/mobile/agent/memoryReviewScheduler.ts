/**
 * Planificador en primer plano para el repaso de conversaciones (GYM-300).
 *
 * Reglas:
 * - Solo con la app abierta en primer plano.
 * - Al arrancar si hay conversaciones sin repasar, o tras unos minutos de pausa.
 * - Nunca mientras Coach está respondiendo, ni dos repasos a la vez.
 * - Con el interruptor apagado, sin proveedor configurado o sin prompt firmado,
 *   no sale ninguna petición.
 * - Si falla la llamada o la respuesta es inválida, no muestra nada visible ni
 *   avanza cursores: se reintenta la próxima vez.
 */
import type { StoredConversations } from "./conversationSearch";
import {
  formatMemoryReviewPayload,
  selectMemoryReviewBatches,
  type MemoryReviewSelectionOptions,
} from "./memoryReviewInput";
import {
  parseMemoryReviewResponse,
  type MemoryReviewProviderResult,
} from "./memoryReviewClient";
import {
  countReviewRejections,
  type MemoryReviewErrorCode,
  type MemoryReviewMetricEvent,
} from "./memoryReviewMetrics";
import { civilDateOf } from "./memorySuggestionFilter";
import type { MemorySuggestionProposal } from "./memorySuggestionService";
import type { PersonalDataStore } from "./personalData";
import type { ProviderConfiguration } from "./providerConfiguration";

export const MEMORY_REVIEW_IDLE_DELAY_MS = 3 * 60 * 1000;
export const MEMORY_REVIEW_ERROR_COOLDOWN_MS = 5 * 60 * 1000;

export type MemoryReviewRunResult =
  | { status: "completed"; batchesProcessed: number; addedCount: number; rejectedCount: number }
  | { status: "idle"; batchesProcessed: 0; addedCount: 0; rejectedCount: 0 }
  | { status: "disabled" | "background" | "coach_busy" | "already_running" | "cooldown" | "no_provider" | "no_prompt" | "unavailable" | "error" | "invalidated" };

export type MemoryReviewSchedulerDependencies = {
  isEnabled(): boolean;
  isForeground(): boolean;
  isCoachBusy(): boolean;
  getProvider(): ProviderConfiguration | null;
  getPrompt(): Promise<string | null>;
  readConversations(): Promise<StoredConversations>;
  readMemory(): Promise<PersonalDataStore>;
  readCursors(): Promise<Record<string, string>>;
  propose(
    inputs: readonly unknown[],
    cursors: Readonly<Record<string, string>>,
  ): Promise<MemorySuggestionProposal>;
  requestReview(
    provider: ProviderConfiguration,
    systemPrompt: string,
    payload: string,
  ): Promise<MemoryReviewProviderResult>;
  onMetric?(event: MemoryReviewMetricEvent): void;
  selectionOptions?: MemoryReviewSelectionOptions;
  idleDelayMs?: number;
  errorCooldownMs?: number;
  now?: () => number;
  monotonicNow?: () => number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
};

export type MemoryReviewScheduler = {
  /** Dispara una comprobación al arrancar si hay mensajes pendientes. */
  triggerStartup(): Promise<MemoryReviewRunResult>;
  /** Reinicia la espera tras un turno o mensaje nuevo en primer plano. */
  notifyConversationActivity(): void;
  /** La app ha vuelto a primer plano. */
  notifyForeground(): Promise<MemoryReviewRunResult>;
  /** La app pasa a segundo plano: cancela temporizadores pendientes. */
  notifyBackground(): void;
  /**
   * Invalida cualquier repaso en curso (al borrar datos, importar copia o
   * apagar el interruptor) para que un resultado tardío nunca escriba.
   */
  invalidate(): void;
  /** Ejecuta un ciclo inmediato si se cumplen todas las condiciones. */
  runNow(): Promise<MemoryReviewRunResult>;
  /** Limpia temporizadores al desmontar. */
  dispose(): void;
};

function defaultMonotonicNow(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function classifyProviderError(error: unknown): MemoryReviewErrorCode {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("fetch") || message.includes("network") || message.includes("abort") || message.includes("timeout")) {
    return "network_error";
  }
  if (/\b[45]\d\d\b/.test(message) || message.includes("http")) {
    return "http_error";
  }
  return "provider_error";
}

function isProviderReady(provider: ProviderConfiguration | null): provider is ProviderConfiguration {
  if (!provider || !provider.api_key.trim()) return false;
  if (provider.provider === "custom_openai" && !(provider.base_url ?? "").trim()) return false;
  return true;
}

export function createMemoryReviewScheduler(
  dependencies: MemoryReviewSchedulerDependencies,
): MemoryReviewScheduler {
  const idleDelayMs = Math.max(0, dependencies.idleDelayMs ?? MEMORY_REVIEW_IDLE_DELAY_MS);
  const errorCooldownMs = Math.max(0, dependencies.errorCooldownMs ?? MEMORY_REVIEW_ERROR_COOLDOWN_MS);
  const now = dependencies.now ?? Date.now;
  const monotonicNow = dependencies.monotonicNow ?? defaultMonotonicNow;
  const setTimer = dependencies.setTimer ?? ((cb, ms) => setTimeout(cb, ms));
  const clearTimer = dependencies.clearTimer ?? ((handle) => clearTimeout(handle));

  let running = false;
  let generation = 0;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let lastErrorAt: number | null = null;

  const cancelIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimer(idleTimer);
      idleTimer = null;
    }
  };

  const emitMetric = (event: MemoryReviewMetricEvent) => {
    try {
      dependencies.onMetric?.(event);
    } catch {
      // Un fallo al registrar métricas nunca interrumpe el repaso.
    }
  };

  async function runNow(): Promise<MemoryReviewRunResult> {
    if (running) return { status: "already_running" };
    if (!dependencies.isEnabled()) return { status: "disabled" };
    if (!dependencies.isForeground()) return { status: "background" };
    if (dependencies.isCoachBusy()) return { status: "coach_busy" };
    if (lastErrorAt !== null && now() - lastErrorAt < errorCooldownMs) {
      return { status: "cooldown" };
    }
    const provider = dependencies.getProvider();
    if (!isProviderReady(provider)) return { status: "no_provider" };

    running = true;
    const runGeneration = generation;
    try {
      const systemPrompt = await dependencies.getPrompt().catch(() => null);
      if (generation !== runGeneration) return { status: "invalidated" };
      if (!systemPrompt || !systemPrompt.trim()) return { status: "no_prompt" };

      let conversations: StoredConversations;
      let memory: PersonalDataStore;
      let cursors: Record<string, string>;
      try {
        [conversations, memory, cursors] = await Promise.all([
          dependencies.readConversations(),
          dependencies.readMemory(),
          dependencies.readCursors(),
        ]);
      } catch {
        return { status: "unavailable" };
      }
      if (generation !== runGeneration) return { status: "invalidated" };

      const { batches, idleCursors } = selectMemoryReviewBatches(
        conversations,
        cursors,
        dependencies.selectionOptions,
      );

      let pendingIdleCursors: Record<string, string> = { ...idleCursors };
      if (batches.length === 0) {
        if (Object.keys(pendingIdleCursors).length > 0 && generation === runGeneration) {
          await dependencies.propose([], pendingIdleCursors).catch(() => undefined);
        }
        return { status: "idle", batchesProcessed: 0, addedCount: 0, rejectedCount: 0 };
      }

      let batchesProcessed = 0;
      let addedCount = 0;
      let rejectedCount = 0;

      for (const batch of batches) {
        if (
          generation !== runGeneration
          || !dependencies.isEnabled()
          || !dependencies.isForeground()
          || dependencies.isCoachBusy()
        ) {
          return generation !== runGeneration
            ? { status: "invalidated" }
            : { status: "completed", batchesProcessed, addedCount, rejectedCount };
        }

        const payload = formatMemoryReviewPayload(
          batch,
          memory.fields,
          civilDateOf(new Date(now())),
        );
        const startedAt = monotonicNow();
        let response: MemoryReviewProviderResult;
        try {
          response = await dependencies.requestReview(provider, systemPrompt, payload);
        } catch (error) {
          lastErrorAt = now();
          emitMetric({
            provider: provider.provider,
            outcome: "error",
            threadsReviewed: batch.threads.length,
            messagesReviewed: batch.totalMessageCount,
            contextChars: payload.length,
            inputTokens: null,
            outputTokens: null,
            durationMs: Math.max(0, monotonicNow() - startedAt),
            proposedCount: 0,
            addedCount: 0,
            rejectedCount: 0,
            rejectionCounts: {},
            errorCode: classifyProviderError(error),
          });
          return batchesProcessed > 0
            ? { status: "completed", batchesProcessed, addedCount, rejectedCount }
            : { status: "error" };
        }

        if (generation !== runGeneration || !dependencies.isEnabled()) {
          return { status: "invalidated" };
        }

        const durationMs = Math.max(0, monotonicNow() - startedAt);
        const parsed = parseMemoryReviewResponse(response.rawText);
        if (!parsed.ok) {
          lastErrorAt = now();
          emitMetric({
            provider: response.provider,
            outcome: "invalid_output",
            threadsReviewed: batch.threads.length,
            messagesReviewed: batch.totalMessageCount,
            contextChars: payload.length,
            inputTokens: response.usage.inputTokens,
            outputTokens: response.usage.outputTokens,
            durationMs,
            proposedCount: 0,
            addedCount: 0,
            rejectedCount: 0,
            rejectionCounts: {},
            errorCode: parsed.errorCode,
          });
          return batchesProcessed > 0
            ? { status: "completed", batchesProcessed, addedCount, rejectedCount }
            : { status: "error" };
        }

        const cursorsToCommit = { ...pendingIdleCursors, ...batch.nextCursors };
        let proposal: MemorySuggestionProposal;
        try {
          proposal = await dependencies.propose(parsed.suggestions, cursorsToCommit);
        } catch {
          return { status: "unavailable" };
        }

        pendingIdleCursors = {};
        lastErrorAt = null;
        batchesProcessed += 1;
        addedCount += proposal.added.length;
        rejectedCount += proposal.rejected.length;

        emitMetric({
          provider: response.provider,
          outcome: "ok",
          threadsReviewed: batch.threads.length,
          messagesReviewed: batch.totalMessageCount,
          contextChars: payload.length,
          inputTokens: response.usage.inputTokens,
          outputTokens: response.usage.outputTokens,
          durationMs,
          proposedCount: parsed.suggestions.length,
          addedCount: proposal.added.length,
          rejectedCount: proposal.rejected.length,
          rejectionCounts: countReviewRejections(proposal.rejected),
          errorCode: null,
        });
      }

      return { status: "completed", batchesProcessed, addedCount, rejectedCount };
    } finally {
      running = false;
    }
  }

  return {
    triggerStartup: () => runNow(),
    notifyConversationActivity() {
      cancelIdleTimer();
      if (!dependencies.isEnabled() || !dependencies.isForeground()) return;
      idleTimer = setTimer(() => {
        idleTimer = null;
        void runNow();
      }, idleDelayMs);
    },
    notifyForeground: () => runNow(),
    notifyBackground() {
      cancelIdleTimer();
    },
    invalidate() {
      generation += 1;
      lastErrorAt = null;
      cancelIdleTimer();
    },
    runNow,
    dispose() {
      generation += 1;
      cancelIdleTimer();
    },
  };
}
