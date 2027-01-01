import assert from "node:assert/strict";
import test from "node:test";

import type { Persona } from "./interviewComparison";
import { agreement, blindFiles, readJudge, renderMarkdown, summarize, type Scored, type Verdict, type Version } from "./interviewReport";

const verdict = (id: string, value: Verdict["verdict"]): Verdict => ({ id, verdict: value, quote: "" });
const turn = { user: "", coach: "", card: null, tools: [], providerCalls: 2, inputTokens: 100, outputTokens: 10, durationMs: 1000 };
const item = (version: Version, turns: number, claude: Verdict[], codex: Verdict[]): Scored => ({
  version, persona: "p", provider: "openai", repetition: 1, end: claude.length ? "plan" : "no_plan",
  turns: Array.from({ length: turns }, () => turn), plan: claude.length ? "plan" : null, claude, codex,
  helperUsage: { inputTokens: 0, outputTokens: 0 },
});
const persona = { id: "p", title: "Persona", criteria: [{ id: "a", text: "A" }, { id: "b", text: "B" }] } as Persona;

test("una conversación sin plan cuenta como criterios sin cumplir, no desaparece", () => {
  const result = summarize([
    item("con-entrevista", 4, [verdict("a", "met"), verdict("b", "not_met")], []),
    item("con-entrevista", 20, [], []),
  ], new Map([["p", 2]]));
  assert.deepEqual([result.total, result.claude.met, result.claude.notMet, result.plans], [4, 1, 1, 1]);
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
  assert.match(markdown, /\| Cumplidos, según Claude \| 1\/2 \(50 %\) \| 2\/2 \(100 %\) \|/);
  assert.match(markdown, /\| Mensajes del usuario \| 1 \| 3 \|/);
  assert.match(markdown, /\| p \| B \| 0 \/ 0 de 1 \| 1 \/ 0 de 1 \|/);
});

test("los correctores reciben los planes sin nada que delate la versión ni el proveedor", () => {
  const { files, key } = blindFiles([
    item("sin-entrevista", 1, [verdict("a", "met")], []),
    item("con-entrevista", 1, [verdict("a", "met")], []),
    item("con-entrevista", 20, [], []),
  ], [persona]);
  assert.deepEqual(Object.keys(files).sort(), ["INSTRUCCIONES.md", "planes-01.txt"]);
  assert.deepEqual(Object.keys(key), ["P001", "P002"], "sin plan no hay nada que corregir");
  assert.match(files["planes-01.txt"], /- a: A\n- b: B/);
  assert.doesNotMatch(Object.entries(files).join(), /entrevista|openai|anthropic/i);
});

test("a cada veredicto se le devuelve su origen y no se admite que falte ninguno", () => {
  const key = { P001: ["con-entrevista", "openai", "p", 1] as [string, string, string, number] };
  const line = (...verdicts: Verdict[]) => JSON.stringify({ plan: "P001", verdicts });
  assert.deepEqual(readJudge("codex", line(verdict("b", "met"), verdict("a", "unclear")), key, [persona]).get(JSON.stringify(key.P001)), [
    verdict("a", "unclear"), verdict("b", "met"),
  ]);
  for (const jsonl of ["", line(verdict("a", "met")), line(verdict("a", "met"), { id: "b", verdict: "quizá" } as never)]) {
    assert.throws(() => readJudge("codex", jsonl, key, [persona]), /codex.*P001/);
  }
});
