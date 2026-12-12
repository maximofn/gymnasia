import assert from "node:assert/strict";
import test from "node:test";

import { CASE_FORMAT_VERSION, type EvalCase } from "./caseFormat";
import { buildReport, renderReportMarkdown, REPORT_FORMAT_VERSION, type ReportRun } from "./report";

function evalCase(id: string, category: EvalCase["category"]): EvalCase {
  return {
    formatVersion: CASE_FORMAT_VERSION,
    id,
    category,
    title: id,
    description: id,
    now: "2026-12-12T10:00:00Z",
    memory: [],
    previousConversations: [],
    history: [],
    question: "q",
    checks: [{ type: "response_abstains" }],
  };
}

function run(overrides: Partial<ReportRun> & { passed: boolean; calls?: number; tokensIn?: number | null }): ReportRun {
  const { passed, calls = 2, tokensIn = 1000, ...rest } = overrides;
  return {
    provider: "openai",
    model: "gpt-6-luna",
    configuration: "current",
    promptVersion: "sha256:abc",
    caseId: "a",
    category: "recall",
    repetition: 1,
    grade: { passed, score: passed ? 1 : 0.5, checks: [] },
    transcript: {
      toolCalls: [],
      initialMemory: [],
      finalMemory: [],
      response: "r",
      usage: { providerCalls: calls, inputTokens: tokensIn, outputTokens: 100 },
      outcome: "answered",
    },
    ...rest,
  };
}

const CASES = [evalCase("a", "recall"), evalCase("b", "abstain")];

function report(runs: ReportRun[]) {
  return buildReport({
    createdAt: "2026-12-12T10:00:00.000Z",
    label: "prueba",
    git: { commit: "0123456789abcdef", dirty: false },
    repetitions: 2,
    cases: CASES,
    runs,
  });
}

test("el informe registra formato, fecha, modelo, instrucciones y casos", () => {
  const built = report([run({ passed: true })]);
  assert.equal(built.formatVersion, REPORT_FORMAT_VERSION);
  assert.equal(built.caseFormatVersion, CASE_FORMAT_VERSION);
  assert.equal(built.createdAt, "2026-12-12T10:00:00.000Z");
  assert.deepEqual(built.cases, ["a", "b"]);
  assert.equal(built.runs[0].model, "gpt-6-luna");
  assert.equal(built.runs[0].promptVersion, "sha256:abc");
  assert.ok(built.limitations.some((text) => text.includes("filtro sanitario")));
});

test("resume por proveedor y configuración, en global y por categoría", () => {
  const built = report([
    run({ passed: true, repetition: 1, calls: 2 }),
    run({ passed: false, repetition: 2, calls: 4 }),
    run({ passed: true, caseId: "b", category: "abstain", calls: 3, tokensIn: null }),
    run({ passed: false, configuration: "none", promptVersion: "sha256:def", calls: 1 }),
  ]);
  const all = built.summary.find((row) => row.configuration === "current" && row.category === "all");
  assert.deepEqual(
    { runs: all?.runs, passed: all?.passed, passRate: all?.passRate, calls: all?.meanProviderCalls, tokens: all?.meanInputTokens },
    { runs: 3, passed: 2, passRate: 0.667, calls: 3, tokens: 1000 },
  );
  const recall = built.summary.find((row) => row.configuration === "current" && row.category === "recall");
  assert.equal(recall?.meanScore, 0.75);
  assert.ok(built.summary.some((row) => row.configuration === "none" && row.category === "all"));
});

test("cuenta como error lo que no llegó a responder", () => {
  const failed = run({ passed: false });
  failed.transcript = { ...failed.transcript, outcome: "error", error: "x" };
  const all = report([failed]).summary.find((row) => row.category === "all");
  assert.equal(all?.errors, 1);
});

test("la estabilidad dice cuántas repeticiones aprobó cada caso", () => {
  const built = report([
    run({ passed: true, repetition: 1 }),
    run({ passed: false, repetition: 2 }),
  ]);
  assert.deepEqual(built.stability, [{ provider: "openai", configuration: "current", caseId: "a", passed: 1, of: 2 }]);
});

test("el resumen en Markdown enseña tablas, la variación y las limitaciones", () => {
  const markdown = renderReportMarkdown(report([
    run({ passed: true, repetition: 1 }),
    run({ passed: false, repetition: 2 }),
  ]));
  assert.match(markdown, /# Evals de memoria — prueba/);
  assert.match(markdown, /\| openai \| current \| 1\/2 \(50 %\)/);
  assert.match(markdown, /\| openai \| current \| a \| 1\/2 \|/);
  assert.match(markdown, /## Limitaciones/);
  assert.match(markdown, /`0123456789ab`/);
});

test("sin variación lo dice en vez de dejar una tabla vacía", () => {
  const markdown = renderReportMarkdown(report([run({ passed: true }), run({ passed: true, repetition: 2 })]));
  assert.match(markdown, /mismo resultado en todas sus repeticiones/);
});
