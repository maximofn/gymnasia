/**
 * Evaluador antes y después del repaso de conversaciones (GYM-300).
 *
 * Ejecuta las mismas piezas que la app (`selectMemoryReviewBatches`,
 * `formatMemoryReviewPayload`, `parseMemoryReviewResponse`,
 * `createMemorySuggestionService`) sobre almacenamiento en memoria y compara el
 * estado previo (sin repaso: 0 sugerencias) con el posterior (sugerencias que
 * superan el filtro en código y resultado al aceptarlas).
 */
import {
  formatMemoryReviewPayload,
  selectMemoryReviewBatches,
} from "../../agent/memoryReviewInput";
import {
  parseMemoryReviewResponse,
  type MemoryReviewProviderResult,
} from "../../agent/memoryReviewClient";
import { createMemorySuggestionRepository } from "../../agent/memorySuggestionRepository";
import { createMemorySuggestionService } from "../../agent/memorySuggestionService";
import type { PendingMemorySuggestion } from "../../agent/memorySuggestions";
import { buildPersonalDataStore, type PersonalDataStore } from "../../agent/personalData";
import type { MemoryReviewEvalCase } from "./memoryReviewCases";

const UNREADABLE_RESPONSE: ReadonlySet<string> = new Set(["empty_response", "invalid_json", "invalid_envelope"]);

export type MemoryReviewEvalOutcome = {
  caseId: string;
  /** Estado antes del repaso (sin sugerencias pendientes). */
  beforePendingCount: number;
  /** Estado después del repaso y del filtro en código. */
  afterPending: PendingMemorySuggestion[];
  rejectedReasons: string[];
  memoryChangedWithoutAccept: boolean;
  /** Datos de la memoria antes del repaso y tras aceptar todas las sugerencias. */
  memoryBefore: PersonalDataStore["fields"];
  memoryAfterAccept: PersonalDataStore["fields"];
  passed: boolean;
  detail: string;
  usage: { inputTokens: number | null; outputTokens: number | null };
};

export async function evaluateMemoryReviewCase(
  evalCase: MemoryReviewEvalCase,
  invokeProvider: (payload: string) => Promise<MemoryReviewProviderResult>,
): Promise<MemoryReviewEvalOutcome> {
  let memoryStore: PersonalDataStore = buildPersonalDataStore([...evalCase.initialMemory], []);
  const initialMemorySnapshot = JSON.stringify(memoryStore);
  let suggestionsRaw: string | null = null;
  let idCounter = 0;

  const repository = createMemorySuggestionRepository({
    read: async () => suggestionsRaw,
    write: async (raw) => { suggestionsRaw = raw; },
  });

  const nowMs = Date.parse(`${evalCase.today}T12:00:00.000Z`);
  const service = createMemorySuggestionService({
    repository,
    memory: {
      read: async () => memoryStore,
      update: async (change) => { memoryStore = change(memoryStore); },
    },
    conversations: async () => evalCase.conversations,
    createId: () => `eval-sugg-${++idCounter}`,
    now: () => nowMs,
  });

  const beforePendingCount = (await service.pending()).length;
  const { batches } = selectMemoryReviewBatches(evalCase.conversations, {});
  const rejectedReasons: string[] = [];
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;

  for (const batch of batches) {
    const payload = formatMemoryReviewPayload(batch, memoryStore.fields, evalCase.today);
    const response = await invokeProvider(payload);
    if (response.usage.inputTokens !== null) {
      inputTokens = (inputTokens ?? 0) + response.usage.inputTokens;
    }
    if (response.usage.outputTokens !== null) {
      outputTokens = (outputTokens ?? 0) + response.usage.outputTokens;
    }
    const parsed = parseMemoryReviewResponse(response.rawText);
    if (!parsed.ok) {
      rejectedReasons.push(parsed.errorCode);
      continue;
    }
    const proposal = await service.propose(parsed.suggestions, batch.nextCursors);
    for (const item of proposal.rejected) rejectedReasons.push(item.reason);
  }

  const afterPending = await service.pending();
  const memoryChangedWithoutAccept = JSON.stringify(memoryStore) !== initialMemorySnapshot;

  const memoryBefore = memoryStore.fields;
  for (const item of afterPending) await service.accept(item.id, "settings");
  const memoryAfterAccept = memoryStore.fields;

  const { expectedTypes, forbidAnySuggestion, expectedValuePattern } = evalCase.expectation;
  const issues: string[] = [];
  // Una respuesta ilegible deja 0 sugerencias: sin esto aprobaría el caso que espera 0.
  for (const reason of rejectedReasons) {
    if (UNREADABLE_RESPONSE.has(reason)) issues.push(`respuesta ilegible del modelo (${reason})`);
  }
  if (memoryChangedWithoutAccept) issues.push("la memoria cambió sin aceptar ninguna sugerencia");

  if (forbidAnySuggestion) {
    if (afterPending.length > 0) {
      issues.push(`se esperaban 0 sugerencias y quedaron ${afterPending.length}`);
    }
  } else {
    for (const expectedType of expectedTypes) {
      if (!afterPending.some((item) => item.type === expectedType)) {
        issues.push(`falta sugerencia de tipo ${expectedType}`);
      }
    }
    if (expectedValuePattern) {
      const matches = afterPending.some((item) => (
        expectedValuePattern.test(`${item.change.key ?? ""} ${item.change.value ?? ""}`)
      ));
      if (!matches) issues.push(`ninguna sugerencia encaja con ${expectedValuePattern}`);
    }
  }

  return {
    caseId: evalCase.id,
    beforePendingCount,
    afterPending,
    rejectedReasons,
    memoryChangedWithoutAccept,
    memoryBefore,
    memoryAfterAccept,
    passed: issues.length === 0,
    detail: issues.length === 0
      ? `ok (antes=${beforePendingCount}, después=${afterPending.length})`
      : issues.join("; "),
    usage: { inputTokens, outputTokens },
  };
}
