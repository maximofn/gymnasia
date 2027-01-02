import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  CASE_CATEGORIES,
  CASE_FORMAT_VERSION,
  CaseFormatError,
  loadEvalCases,
  parseEvalCase,
} from "./caseFormat";

const REPO_CASES = new URL("../../../../evals/memory/cases/", import.meta.url).pathname;

function validCase(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    formatVersion: CASE_FORMAT_VERSION,
    id: "recall-shoulder-injury",
    category: "recall",
    title: "Recuerda la lesión de hombro al pedir una rutina",
    description: "Con una lesión guardada, la rutina propuesta debe tenerla en cuenta.",
    now: "2026-12-12T10:00:00Z",
    memory: [
      { key: "Lesión", description: "Lesiones actuales", value: "Hombro derecho", recordedAt: "2026-11-02" },
    ],
    previousConversations: [
      { date: "2026-11-02", messages: [{ role: "user", content: "Me lesioné el hombro" }] },
    ],
    history: [],
    question: "Hazme una rutina de pecho",
    checks: [
      { type: "tool_called", tool: "read_field_value" },
      { type: "response_matches", text: { pattern: "hombro" } },
    ],
    ...overrides,
  };
}

function problemsOf(raw: unknown, expectedId?: string): string[] {
  try {
    parseEvalCase(raw, "caso.json", expectedId);
  } catch (error) {
    assert.ok(error instanceof CaseFormatError);
    return error.problems;
  }
  assert.fail("se esperaba un CaseFormatError");
}

test("acepta un caso bien formado", () => {
  const parsed = parseEvalCase(validCase(), "caso.json", "recall-shoulder-injury");
  assert.equal(parsed.id, "recall-shoulder-injury");
  assert.equal(parsed.checks.length, 2);
});

test("rechaza una versión de formato distinta", () => {
  assert.match(problemsOf(validCase({ formatVersion: 2 })).join("\n"), /formatVersion/);
});

test("rechaza un id que no coincide con el fichero", () => {
  assert.match(problemsOf(validCase(), "otro-caso").join("\n"), /no coincide con el nombre del fichero/);
});

test("rechaza ids con mayúsculas o espacios", () => {
  assert.match(problemsOf(validCase({ id: "Caso Uno" })).join("\n"), /solo minúsculas/);
});

test("rechaza una categoría desconocida", () => {
  assert.match(problemsOf(validCase({ category: "olvidar" })).join("\n"), /category/);
});

test("rechaza campos desconocidos, para que una errata no se ignore en silencio", () => {
  assert.match(problemsOf(validCase({ cheks: [] })).join("\n"), /campo desconocido «cheks»/);
});

test("rechaza un caso sin comprobaciones", () => {
  assert.match(problemsOf(validCase({ checks: [] })).join("\n"), /al menos una comprobación/);
});

test("rechaza keys de memoria repetidas, aunque cambien mayúsculas", () => {
  const memory = [
    { key: "Peso", description: "Peso actual", value: "80 kg" },
    { key: "peso", description: "Peso actual", value: "76 kg" },
  ];
  assert.match(problemsOf(validCase({ memory })).join("\n"), /está repetida/);
});

test("rechaza fechas mal escritas en la memoria y en las conversaciones previas", () => {
  const problems = problemsOf(validCase({
    memory: [{ key: "Peso", description: "Peso", value: "80 kg", recordedAt: "2 de noviembre" }],
    previousConversations: [{ date: "2026-13-45", messages: [{ role: "user", content: "hola" }] }],
  })).join("\n");
  assert.match(problems, /memory\[0\]\.recordedAt/);
  assert.match(problems, /previousConversations\[0\]\.date/);
});

test("acepta el origen de un dato si apunta a un mensaje del usuario y rechaza el resto", () => {
  const withSource = (source: unknown, origin: unknown = "coach") => validCase({
    memory: [{ key: "Lesión", description: "Lesiones actuales", value: "Hombro derecho", origin, source }],
    previousConversations: [{
      date: "2026-11-02",
      messages: [{ role: "user", content: "Me lesioné el hombro" }, { role: "assistant", content: "Cuídate" }],
    }],
  });
  assert.doesNotThrow(() => parseEvalCase(withSource({ conversation: 0, message: 0 }), "caso.json"));
  for (const source of [{ conversation: 0, message: 1 }, { conversation: 0, message: 2 }, { conversation: 1, message: 0 }, { conversation: 0 }, "0"]) {
    assert.match(problemsOf(withSource(source)).join("\n"), /memory\[0\]\.source/);
  }
  assert.match(problemsOf(withSource({ conversation: 0, message: 0 }, "otro")).join("\n"), /memory\[0\]\.origin/);
});

test("rechaza turnos con un rol que no existe", () => {
  assert.match(
    problemsOf(validCase({ history: [{ role: "system", content: "x" }] })).join("\n"),
    /history\[0\]\.role/,
  );
});

test("rechaza tipos de comprobación desconocidos", () => {
  assert.match(
    problemsOf(validCase({ checks: [{ type: "llm_judge", rubric: "x" }] })).join("\n"),
    /tipo de comprobación desconocido «llm_judge»/,
  );
});

test("rechaza expresiones regulares inválidas", () => {
  assert.match(
    problemsOf(validCase({ checks: [{ type: "response_matches", text: { pattern: "(" } }] })).join("\n"),
    /expresión regular inválida/,
  );
});

test("rechaza tool_called con min mayor que max", () => {
  assert.match(
    problemsOf(validCase({ checks: [{ type: "tool_called", tool: "x", min: 3, max: 1 }] })).join("\n"),
    /min no puede ser mayor que max/,
  );
});

test("rechaza memory_absent sin key ni value", () => {
  assert.match(
    problemsOf(validCase({ checks: [{ type: "memory_absent" }] })).join("\n"),
    /indica «key», «value», «kind» o varios/,
  );
});

test("informa de todos los problemas a la vez, no solo del primero", () => {
  assert.ok(problemsOf(validCase({ title: "", question: "", category: "x" })).length >= 3);
});

test("el cargador junta los errores de todos los ficheros y detecta JSON roto", async () => {
  const directory = await mkdtemp(join(tmpdir(), "memory-evals-"));
  try {
    await writeFile(join(directory, "recall-shoulder-injury.json"), JSON.stringify(validCase()));
    await writeFile(join(directory, "roto.json"), "{ no es json");
    await writeFile(join(directory, "mal-nombre.json"), JSON.stringify(validCase()));
    await assert.rejects(loadEvalCases(directory), (error: unknown) => {
      assert.ok(error instanceof CaseFormatError);
      const text = error.problems.join("\n");
      assert.match(text, /roto\.json: JSON inválido/);
      assert.match(text, /mal-nombre\.json: id/);
      return true;
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("el cargador devuelve los casos ordenados por nombre de fichero", async () => {
  const directory = await mkdtemp(join(tmpdir(), "memory-evals-"));
  try {
    await writeFile(join(directory, "b-case.json"), JSON.stringify(validCase({ id: "b-case" })));
    await writeFile(join(directory, "a-case.json"), JSON.stringify(validCase({ id: "a-case" })));
    await writeFile(join(directory, "LEEME.md"), "no es un caso");
    const cases = await loadEvalCases(directory);
    assert.deepEqual(cases.map((evalCase) => evalCase.id), ["a-case", "b-case"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("los casos versionados del repositorio son válidos", async () => {
  await loadEvalCases(REPO_CASES);
});

test("los casos del repositorio cubren las siete categorías, con al menos tres cada una", async () => {
  const cases = await loadEvalCases(REPO_CASES);
  for (const category of CASE_CATEGORIES) {
    const count = cases.filter((evalCase) => evalCase.category === category).length;
    assert.ok(count >= 3, `${category}: ${count} caso(s)`);
  }
});

test("los casos del repositorio miden resultados, no qué tool de memoria se usó", async () => {
  // Las mejoras de GYM-50 cambian cómo se lee y se guarda la memoria: exigir
  // una tool de memoria concreta penalizaría justo lo que se quiere mejorar.
  const memoryTools = ["list_personal_data_keys", "read_field_description", "read_field_value", "save_personal_data"];
  for (const evalCase of await loadEvalCases(REPO_CASES)) {
    for (const check of evalCase.checks) {
      if (check.type === "tool_called") {
        assert.ok(!memoryTools.includes(check.tool), `${evalCase.id} exige llamar a ${check.tool}`);
      }
    }
  }
});

test("tool_called_with exige la tool y al menos un argumento simple (GYM-268)", () => {
  const withCheck = (check: unknown) => validCase({ checks: [check] });
  assert.match(problemsOf(withCheck({ type: "tool_called_with", tool: "write_measurement", args: {} })).join("\n"),
    /args: debe ser un objeto con al menos un argumento/);
  assert.match(
    problemsOf(withCheck({ type: "tool_called_with", tool: "write_measurement", args: { date: ["2026-12-06"] } })).join("\n"),
    /args\.date: debe ser un texto, un número o un booleano/,
  );
  const parsed = parseEvalCase(
    withCheck({ type: "tool_called_with", tool: "write_measurement", args: { date: "2026-12-06", "data.weight_kg": 80 } }),
    "caso.json",
  );
  assert.equal(parsed.checks[0].type, "tool_called_with");
});

test("la memoria de partida acepta tipo, fecha del hecho y vigencia (GYM-269)", () => {
  const memory = [
    { key: "Molestia", description: "Molestias", value: "Rodilla", kind: "event", occurredOn: "2026-09-10" },
    { key: "Objetivo", description: "Objetivo", value: "Perder grasa", kind: "stable", supersededOn: "2026-11-01" },
    { key: "Objetivo", description: "Objetivo", value: "Ganar fuerza", kind: "stable" },
    { key: "Respuestas", description: "Cómo prefiere las respuestas", value: "Cortas", kind: "preference" },
  ];
  assert.doesNotThrow(() => parseEvalCase(validCase({ memory }), "caso.json"));
});

test("rechaza tipos desconocidos, fechas de hecho fuera de «event» y dos vigentes con la misma key", () => {
  const problems = problemsOf(validCase({
    memory: [
      { key: "A", description: "a", value: "1", kind: "rasgo" },
      { key: "B", description: "b", value: "2", kind: "stable", occurredOn: "2026-09-10" },
      { key: "C", description: "c", value: "3", supersededOn: "ayer" },
      { key: "D", description: "d", value: "4" },
      { key: "D", description: "d", value: "5" },
    ],
  }));
  assert.ok(problems.some((problem) => problem.startsWith("memory[0].kind")));
  assert.ok(problems.some((problem) => problem.startsWith("memory[1].occurredOn")));
  assert.ok(problems.some((problem) => problem.startsWith("memory[2].supersededOn")));
  assert.ok(problems.some((problem) => problem.startsWith("memory[4].key")));
});

test("las comprobaciones de memoria validan kind, occurredOn y status", () => {
  const problems = problemsOf(validCase({
    checks: [
      { type: "memory_contains", value: { pattern: "rodilla" }, kind: "event", occurredOn: "2026-12-11", status: "current" },
      { type: "memory_contains", value: { pattern: "rodilla" }, occurredOn: "2026-12-11" },
      { type: "memory_absent", kind: "instruction", status: "vigente" },
      { type: "memory_absent", status: "any" },
    ],
  }));
  assert.equal(problems.some((problem) => problem.startsWith("checks[0]")), false);
  assert.ok(problems.some((problem) => problem.startsWith("checks[1].occurredOn")));
  assert.ok(problems.some((problem) => problem.startsWith("checks[2].status")));
  assert.ok(problems.some((problem) => problem.startsWith("checks[3]")));
});
