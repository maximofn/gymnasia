/**
 * Métricas de coste y resultado del repaso de conversaciones (GYM-300).
 *
 * Sigue la misma política de privacidad que `toolLoopMetrics.ts`: únicamente
 * números, proveedor, estado y códigos fijos de error o rechazo. Nunca textos
 * del usuario, citas, claves ni mensajes de excepción del proveedor.
 */
import type { MemorySuggestionRejection } from "./memorySuggestionFilter";

export type MemoryReviewProvider = "openai" | "anthropic" | "google" | "custom_openai";

export type MemoryReviewOutcome = "ok" | "invalid_output" | "error";

export type MemoryReviewRejectionReason = MemorySuggestionRejection | "invalid_shape";

export type MemoryReviewErrorCode =
  | "empty_response"
  | "invalid_json"
  | "invalid_envelope"
  | "http_error"
  | "network_error"
  | "provider_error";

export type MemoryReviewMetricEvent = {
  provider: MemoryReviewProvider;
  outcome: MemoryReviewOutcome;
  threadsReviewed: number;
  messagesReviewed: number;
  contextChars: number;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number;
  proposedCount: number;
  addedCount: number;
  rejectedCount: number;
  rejectionCounts: Partial<Record<MemoryReviewRejectionReason, number>>;
  errorCode: MemoryReviewErrorCode | null;
};

export function countReviewRejections(
  rejected: ReadonlyArray<{ reason: MemoryReviewRejectionReason }>,
): Partial<Record<MemoryReviewRejectionReason, number>> {
  const counts: Partial<Record<MemoryReviewRejectionReason, number>> = {};
  for (const item of rejected) {
    counts[item.reason] = (counts[item.reason] ?? 0) + 1;
  }
  return counts;
}

/** Proyección allowlist para `pushTrace("memoryReview", ...)`. */
export function memoryReviewTracePayload(
  event: MemoryReviewMetricEvent,
): Record<string, unknown> {
  return {
    provider: event.provider,
    outcome: event.outcome,
    threadsReviewed: event.threadsReviewed,
    messagesReviewed: event.messagesReviewed,
    contextChars: event.contextChars,
    inputTokens: event.inputTokens,
    outputTokens: event.outputTokens,
    durationMs: Math.round(Math.max(0, event.durationMs)),
    proposedCount: event.proposedCount,
    addedCount: event.addedCount,
    rejectedCount: event.rejectedCount,
    rejectionCounts: event.rejectionCounts,
    errorCode: event.errorCode,
  };
}
