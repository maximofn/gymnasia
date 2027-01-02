import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MEMORY_REVIEW_EVAL_CASES } from "./memoryReviewCases";
import { evaluateMemoryReviewCase } from "./memoryReviewEval";

function extractMemoryFromPayload(payload: string): Array<{ id?: string; revision?: number; key: string }> {
  const match = /<memoria_actual>\n([\s\S]*?)\n<\/memoria_actual>/.exec(payload);
  assert.ok(match, "el payload debe contener <memoria_actual>");
  return JSON.parse(match[1]) as Array<{ id?: string; revision?: number; key: string }>;
}

describe("memoryReviewEval (antes y después)", () => {
  it("mide los cuatro casos de GYM-300 y protege la memoria antes de aceptar", async () => {
    const byId = new Map(MEMORY_REVIEW_EVAL_CASES.map((item) => [item.id, item]));
    assert.equal(byId.size, 4);

    // 1. Dato dicho y no guardado
    const unsaved = await evaluateMemoryReviewCase(byId.get("review-unsaved-fact")!, async () => ({
      provider: "openai",
      usage: { inputTokens: 120, outputTokens: 45 },
      rawText: JSON.stringify({
        suggestions: [{
          type: "add",
          targets: [],
          change: {
            key: "Horario preferido",
            description: "Momento del día preferido para entrenar",
            value: "Prefiere entrenar temprano por la mañana antes de trabajar",
            kind: "preference",
          },
          origin: {
            threadId: "t-unsaved",
            messageId: "m-u1",
            quote: "Prefiero entrenar temprano por la mañana antes de trabajar",
          },
        }],
      }),
    }));
    assert.equal(unsaved.beforePendingCount, 0);
    assert.equal(unsaved.afterPending.length, 1);
    assert.equal(unsaved.passed, true, unsaved.detail);
    assert.equal(unsaved.memoryChangedWithoutAccept, false);

    // 2. Dolor antiguo
    const oldPain = await evaluateMemoryReviewCase(byId.get("review-old-pain")!, async (payload) => {
      const memory = extractMemoryFromPayload(payload);
      const knee = memory.find((field) => field.key === "Molestia rodilla");
      assert.ok(knee?.id && knee.revision !== undefined);
      return {
        provider: "anthropic",
        usage: { inputTokens: 150, outputTokens: 50 },
        rawText: JSON.stringify({
          suggestions: [{
            type: "mark_past",
            targets: [{ id: knee.id, revision: knee.revision }],
            change: { endedOn: "2026-12-27" },
            origin: {
              threadId: "t-pain",
              messageId: "m-p1",
              quote: "la rodilla izquierda ya no me duele nada",
            },
          }],
        }),
      };
    });
    assert.equal(oldPain.beforePendingCount, 0);
    assert.equal(oldPain.afterPending.length, 1);
    assert.equal(oldPain.afterPending[0].type, "mark_past");
    assert.equal(oldPain.passed, true, oldPain.detail);

    // 3. Duplicado
    const duplicate = await evaluateMemoryReviewCase(byId.get("review-duplicate-memory")!, async (payload) => {
      const memory = extractMemoryFromPayload(payload);
      assert.equal(memory.length, 2);
      return {
        provider: "google",
        usage: { inputTokens: 160, outputTokens: 55 },
        rawText: JSON.stringify({
          suggestions: [{
            type: "merge",
            targets: memory.map((field) => ({ id: field.id!, revision: field.revision! })),
            change: { value: "Prefiere entrenar por la mañana" },
            origin: {
              threadId: "t-dup",
              messageId: "m-d1",
              quote: "Sigo entrenando por la mañana como siempre",
            },
          }],
        }),
      };
    });
    assert.equal(duplicate.beforePendingCount, 0);
    assert.equal(duplicate.afterPending.length, 1);
    assert.equal(duplicate.afterPending[0].type, "merge");
    assert.equal(duplicate.passed, true, duplicate.detail);
    assert.equal(duplicate.memoryBefore.length, 2);
    assert.equal(duplicate.memoryAfterAccept.length, 1);

    // 4. Frase puntual sobre comida: incluso si el modelo propone un rasgo estable,
    // el filtro en código lo rechaza y el caso sigue pasando con 0 sugerencias.
    const food = await evaluateMemoryReviewCase(byId.get("review-food-episode-no-stable")!, async () => ({
      provider: "openai",
      usage: { inputTokens: 110, outputTokens: 40 },
      rawText: JSON.stringify({
        suggestions: [{
          type: "add",
          targets: [],
          change: {
            key: "Apetito",
            description: "Hábito de comida",
            value: "Come poco cuando tiene estrés",
            kind: "stable",
          },
          origin: {
            threadId: "t-food",
            messageId: "m-f1",
            quote: "Esta semana he comido poco por el estrés del trabajo",
          },
        }],
      }),
    }));
    assert.equal(food.beforePendingCount, 0);
    assert.equal(food.afterPending.length, 0);
    assert.ok(food.rejectedReasons.includes("invalid_shape"));
    assert.equal(food.passed, true, food.detail);
  });

  it("una respuesta ilegible suspende aunque el caso espere 0 sugerencias", async () => {
    const food = MEMORY_REVIEW_EVAL_CASES.find((item) => item.id === "review-food-episode-no-stable")!;
    const outcome = await evaluateMemoryReviewCase(food, async () => ({
      provider: "openai",
      usage: { inputTokens: null, outputTokens: null },
      rawText: "No hay nada que proponer.",
    }));
    assert.equal(outcome.afterPending.length, 0);
    assert.equal(outcome.passed, false);
    assert.match(outcome.detail, /ilegible/);
  });
});
