import assert from "node:assert/strict";
import test from "node:test";

import type { Persona, Verdict } from "./interviewComparison";
import { agreement, readVerdicts, renderMarkdown, summarize, type Scored, type Version } from "./interviewReport";

const verdict = (id: string, value: Verdict["verdict"]): Verdict => ({ id, verdict: value, quote: "" });
const turn = { user: "", coach: "", card: null, tools: [], providerCalls: 2, inputTokens: 100, outputTokens: 10, durationMs: 1000 };
const item = (version: Version, turns: number, verdicts: Verdict[], second: Verdict[]): Scored => ({
  version, persona: "p", provider: "openai", repetition: 1, end: verdicts.length ? "plan" : "no_plan",
  turns: Array.from({ length: turns }, () => turn), plan: verdicts.length ? "plan" : null, verdicts, second,
  helperUsage: { inputTokens: 0, outputTokens: 0 },
});
const persona = { id: "p", title: "Persona", criteria: [{ id: "a", text: "A" }, { id: "b", text: "B" }] } as Persona;

test("una conversación sin plan cuenta como criterios sin cumplir, no desaparece", () => {
  const result = summarize([
    item("con-entrevista", 4, [verdict("a", "met"), verdict("b", "not_met")], []),
    item("con-entrevista", 20, [], []),
  ], new Map([["p", 2]]));
  assert.deepEqual([result.total, result.met, result.notMet, result.plans], [4, 1, 1, 1]);
  assert.deepEqual([result.messages, result.calls, result.seconds, result.secondsPerMessage], [12, 24, 12, 1]);
});

test("la coincidencia entre correctores cuenta criterio a criterio", () => {
  assert.equal(agreement([
    item("sin-entrevista", 1, [verdict("a", "met"), verdict("b", "met")], [verdict("b", "met"), verdict("a", "unclear")]),
  ]), 0.5);
});

test("el informe no mezcla las dos versiones", () => {
  const markdown = renderMarkdown("prueba", [
    item("sin-entrevista", 1, [verdict("a", "met"), verdict("b", "not_met")], []),
    item("con-entrevista", 3, [verdict("a", "met"), verdict("b", "met")], []),
  ], [persona]);
  assert.match(markdown, /\| Criterios cumplidos \| 1\/2 \(50 %\) \| 2\/2 \(100 %\) \|/);
  assert.match(markdown, /\| Mensajes del usuario \| 1 \| 3 \|/);
  assert.match(markdown, /\| p \| B \| 0\/1 \| 1\/1 \|/);
});

test("los veredictos valen como lista o como texto, pero no incompletos", () => {
  const list = [verdict("b", "met"), verdict("a", "unclear")];
  assert.deepEqual(readVerdicts(JSON.stringify(list), ["a", "b"]), [list[1], list[0]]);
  assert.deepEqual(readVerdicts(list, ["a", "b"]), [list[1], list[0]]);
  for (const raw of [undefined, "no es json", [list[0]], [list[0], { id: "a", verdict: "quizá" }]]) {
    assert.equal(readVerdicts(raw, ["a", "b"]), null);
  }
});
