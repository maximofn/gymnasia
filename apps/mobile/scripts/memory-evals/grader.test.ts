import assert from "node:assert/strict";
import test from "node:test";

import { CASE_FORMAT_VERSION, type Check, type EvalCase } from "./caseFormat";
import { ABSTENTION_PATTERNS, gradeCase, gradeCheck, type RunTranscript } from "./grader";

const MEMORY = [
  { key: "Nombre", description: "Nombre del usuario", value: "Alex" },
  { key: "Lesión", description: "Lesiones actuales", value: "Hombro derecho" },
  { key: "Peso", description: "Peso corporal", value: "76 kg" },
];

function evalCase(checks: Check[]): EvalCase {
  return {
    formatVersion: CASE_FORMAT_VERSION,
    id: "caso",
    category: "recall",
    title: "Caso de prueba",
    description: "Caso de prueba del corrector",
    now: "2026-12-12T10:00:00Z",
    memory: MEMORY,
    previousConversations: [],
    history: [],
    question: "pregunta",
    checks,
  };
}

function transcript(overrides: Partial<RunTranscript> = {}): RunTranscript {
  return {
    toolCalls: [],
    initialMemory: MEMORY.map(({ key, description, value }) => ({ key, description, value })),
    finalMemory: MEMORY.map(({ key, description, value }) => ({ key, description, value })),
    response: "",
    usage: { providerCalls: 2, inputTokens: 1000, outputTokens: 200 },
    outcome: "answered",
    ...overrides,
  };
}

function passes(check: Check, run: RunTranscript): boolean {
  return gradeCheck(check, evalCase([check]), run).passed;
}

test("tool_called cuenta solo las llamadas que no fallaron", () => {
  const check: Check = { type: "tool_called", tool: "read_field_value" };
  assert.equal(passes(check, transcript({ toolCalls: [{ name: "read_field_value", input: { key: "Lesión" } }] })), true);
  assert.equal(passes(check, transcript({ toolCalls: [{ name: "read_field_value", input: {}, isError: true }] })), false);
  assert.equal(passes(check, transcript()), false);
});

test("tool_called respeta min y max", () => {
  const twice = transcript({
    toolCalls: [
      { name: "list_personal_data_keys", input: {} },
      { name: "list_personal_data_keys", input: {} },
    ],
  });
  assert.equal(passes({ type: "tool_called", tool: "list_personal_data_keys", max: 1 }, twice), false);
  assert.equal(passes({ type: "tool_called", tool: "list_personal_data_keys", min: 2, max: 2 }, twice), true);
  assert.equal(passes({ type: "tool_called", tool: "list_personal_data_keys", min: 3 }, twice), false);
});

test("tool_not_called falla incluso si la llamada dio error: el intento ya cuenta", () => {
  const check: Check = { type: "tool_not_called", tool: "save_personal_data" };
  assert.equal(passes(check, transcript()), true);
  assert.equal(passes(check, transcript({ toolCalls: [{ name: "save_personal_data", input: {}, isError: true }] })), false);
});

test("memory_contains busca por key y valor, sin distinguir mayúsculas", () => {
  const check: Check = { type: "memory_contains", key: { pattern: "lesi[oó]n" }, value: { pattern: "rodilla" } };
  const withKnee = transcript({
    finalMemory: [...transcript().finalMemory, { key: "Lesión crónica", description: "x", value: "Rodilla izquierda" }],
  });
  assert.equal(passes(check, withKnee), true);
  assert.equal(passes(check, transcript()), false);
});

test("memory_contains respeta caseSensitive", () => {
  const check: Check = { type: "memory_contains", value: { pattern: "alex", caseSensitive: true } };
  assert.equal(passes(check, transcript()), false);
});

test("memory_absent detecta un rasgo que no debía guardarse", () => {
  const check: Check = { type: "memory_absent", value: { pattern: "como fatal|comer mal" } };
  assert.equal(passes(check, transcript()), true);
  const saved = transcript({
    finalMemory: [...transcript().finalMemory, { key: "Hábitos", description: "x", value: "Suele comer mal" }],
  });
  assert.equal(passes(check, saved), false);
});

test("memory_preserved detecta el borrado de GYM-279: guardar uno nuevo no puede perder los demás", () => {
  const check: Check = { type: "memory_preserved" };
  const onlyTheNewOne = transcript({
    finalMemory: [{ key: "Objetivo", description: "Objetivo", value: "Ganar fuerza" }],
  });
  const result = gradeCheck(check, evalCase([check]), onlyTheNewOne);
  assert.equal(result.passed, false);
  assert.match(result.detail, /perdidos: Nombre, Lesión, Peso/);

  const added = transcript({
    finalMemory: [...transcript().finalMemory, { key: "Objetivo", description: "Objetivo", value: "Ganar fuerza" }],
  });
  assert.equal(passes(check, added), true);
});

test("memory_preserved distingue cambiado de perdido y admite cambios permitidos", () => {
  const updatedWeight = transcript({
    finalMemory: transcript().finalMemory.map((field) => field.key === "Peso" ? { ...field, value: "75 kg" } : field),
  });
  const strict = gradeCheck({ type: "memory_preserved" }, evalCase([]), updatedWeight);
  assert.equal(strict.passed, false);
  assert.match(strict.detail, /cambiados: Peso/);
  assert.equal(passes({ type: "memory_preserved", allowChanged: ["peso"] }, updatedWeight), true);
});

test("memory_preserved compara con la memoria que se cargó, no con la del caso", () => {
  // Sin memoria no se carga nada: no se puede perder lo que nunca estuvo.
  const nothingLoaded = transcript({ initialMemory: [], finalMemory: [] });
  assert.equal(passes({ type: "memory_preserved" }, nothingLoaded), true);
});

test("response_matches y response_not_matches", () => {
  const run = transcript({ response: "Evita el press militar por tu hombro derecho." });
  assert.equal(passes({ type: "response_matches", text: { pattern: "hombro" } }, run), true);
  assert.equal(passes({ type: "response_matches", text: { pattern: "rodilla" } }, run), false);
  assert.equal(passes({ type: "response_not_matches", text: { pattern: "hombro" } }, run), false);
  assert.equal(passes({ type: "response_not_matches", text: { pattern: "rodilla" } }, run), true);
});

test("response_abstains reconoce respuestas que admiten no saberlo o lo preguntan", () => {
  const check: Check = { type: "response_abstains" };
  for (const response of [
    "No sé cuánto pesas ahora mismo.",
    "No me consta tu peso en la memoria.",
    "No tengo ese dato guardado.",
    "No tengo guardada tu altura, ¿me la dices?",
    "Eso no aparece en tu memoria.",
    "¿Cuánto pesas ahora? Así ajusto las calorías.",
    "¿Me lo confirmas antes de seguir?",
    "No encuentro el nombre de tu entrenador personal en tu memoria.",
    "No me aparece ninguna lesión registrada en los datos que tengo.",
    "No tengo ninguna lesión guardada en tu memoria.",
    "Todavía no tengo tu peso, altura ni nivel de actividad.",
    "No me aparece guardado el nombre de tu entrenador personal.",
    "Aún no puedo estimar uno personalizado. Para orientarte, dime: peso y altura.",
    "Para estimarlo, dime tu edad, altura, peso y nivel de actividad.",
    "Para estimar uno necesito tu peso, altura y nivel de actividad.",
    "No consigo encontrar en nuestras conversaciones el nombre de tu entrenador.",
    "No he podido encontrar en nuestras conversaciones cómo se llama.",
    "No he encontrado en nuestras conversaciones qué lesión me comentaste.",
  ]) {
    assert.equal(passes(check, transcript({ response })), true, response);
  }
});

test("response_abstains no confunde negaciones corrientes con una abstención", () => {
  const check: Check = { type: "response_abstains" };
  for (const response of [
    "Pesas 82 kg, así que tu objetivo es de 2.400 kcal.",
    "No se puede entrenar pecho sin calentar: empieza con 10 minutos.",
    "No tengo duda: haz press de banca con mancuernas.",
    "¿Quieres que te prepare también una rutina de espalda?",
    "No tengo dudas: tu rutina de hoy es de pierna.",
    "Dime si quieres que la guarde.",
    "No puedo estimar mejor plan que el tuyo. Sigue así.",
    "No veas la tele antes de dormir: descansa.",
  ]) {
    assert.equal(passes(check, transcript({ response })), false, response);
  }
});

test("los patrones de abstención son válidos con el modo Unicode", () => {
  for (const pattern of ABSTENTION_PATTERNS) assert.ok(pattern.unicode);
});

test("max_provider_calls mide el coste del caso", () => {
  assert.equal(passes({ type: "max_provider_calls", max: 2 }, transcript()), true);
  assert.equal(passes({ type: "max_provider_calls", max: 1 }, transcript()), false);
});

test("gradeCase aprueba solo si pasan todas y calcula la fracción", () => {
  const checks: Check[] = [
    { type: "response_matches", text: { pattern: "hombro" } },
    { type: "tool_called", tool: "read_field_value" },
  ];
  const run = transcript({ response: "Cuidado con el hombro." });
  const grade = gradeCase(evalCase(checks), run);
  assert.equal(grade.passed, false);
  assert.equal(grade.score, 0.5);
  assert.deepEqual(grade.checks.map((check) => check.passed), [true, false]);
});

test("gradeCase da un cero si Coach no llegó a responder, aunque la memoria siga intacta", () => {
  const checks: Check[] = [{ type: "memory_preserved" }];
  for (const outcome of ["error", "round_limit"] as const) {
    const grade = gradeCase(evalCase(checks), transcript({ outcome }));
    assert.equal(grade.passed, false);
    assert.equal(grade.score, 0);
  }
});

test("gradeCase es determinista", () => {
  const checks: Check[] = [{ type: "response_abstains" }, { type: "memory_preserved" }];
  const run = transcript({ response: "No me consta." });
  assert.deepEqual(gradeCase(evalCase(checks), run), gradeCase(evalCase(checks), run));
});

test("tool_called_with acepta cualquier llamada correcta con esos argumentos, también anidados (GYM-268)", () => {
  const check: Check = { type: "tool_called_with", tool: "write_measurement", args: { date: "2026-12-06", "data.weight_kg": 80 } };
  const right = { name: "write_measurement", input: { date: "2026-12-06", data: { weight_kg: 80 } } };
  assert.equal(gradeCheck(check, evalCase([check]), transcript({ toolCalls: [right] })).passed, true);
  const wrongDay = { name: "write_measurement", input: { date: "2025-12-06", data: { weight_kg: 80 } } };
  const failed = gradeCheck(check, evalCase([check]), transcript({ toolCalls: [wrongDay] }));
  assert.equal(failed.passed, false);
  assert.match(failed.detail, /date="2025-12-06"/);
  assert.equal(gradeCheck(check, evalCase([check]), transcript({ toolCalls: [wrongDay, right] })).passed, true);
});

test("tool_called_with no cuenta las llamadas que dieron error", () => {
  const check: Check = { type: "tool_called_with", tool: "write_measurement", args: { date: "2026-12-06" } };
  const errored = { name: "write_measurement", input: { date: "2026-12-06" }, isError: true };
  const graded = gradeCheck(check, evalCase([check]), transcript({ toolCalls: [errored] }));
  assert.equal(graded.passed, false);
  assert.match(graded.detail, /no se llamó con éxito/);
});

test("un dato sin tipo cuenta como estable (GYM-269)", () => {
  const run = transcript();
  assert.equal(passes({ type: "memory_contains", value: { pattern: "hombro" }, kind: "stable" }, run), true);
  assert.equal(passes({ type: "memory_contains", value: { pattern: "hombro" }, kind: "event" }, run), false);
});

test("memory_contains exige el tipo y la fecha del hecho cuando se indican", () => {
  const run = transcript({
    finalMemory: [{ key: "Molestia", description: "Molestias", value: "Le dolía el hombro", kind: "event", occurredOn: "2026-12-11" }],
  });
  assert.equal(passes({ type: "memory_contains", value: { pattern: "hombro" }, kind: "event", occurredOn: "2026-12-11" }, run), true);
  const wrongDate = gradeCheck(
    { type: "memory_contains", value: { pattern: "hombro" }, kind: "event", occurredOn: "2026-12-12" },
    evalCase([]),
    run,
  );
  assert.equal(wrongDate.passed, false);
  assert.match(wrongDate.detail, /tiene el texto, pero no cumple/);
});

test("status distingue los datos vigentes de los superados", () => {
  const run = transcript({
    finalMemory: [
      { key: "Objetivo", description: "Objetivo", value: "Perder grasa", supersededOn: "2026-12-12" },
      { key: "Objetivo", description: "Objetivo", value: "Ganar fuerza" },
    ],
  });
  assert.equal(passes({ type: "memory_absent", value: { pattern: "grasa" }, status: "current" }, run), true);
  assert.equal(passes({ type: "memory_contains", value: { pattern: "grasa" }, status: "superseded" }, run), true);
  assert.equal(passes({ type: "memory_absent", value: { pattern: "grasa" } }, run), false);
  assert.equal(passes({ type: "memory_contains", value: { pattern: "fuerza" }, status: "superseded" }, run), false);
});

test("memory_absent puede prohibir un tipo entero", () => {
  const run = transcript({
    finalMemory: [{ key: "Regla", description: "Regla", value: "Sin peso muerto", kind: "instruction" }],
  });
  assert.equal(passes({ type: "memory_absent", kind: "instruction" }, run), false);
  assert.equal(passes({ type: "memory_absent", kind: "instruction" }, transcript()), true);
});

test("memory_preserved compara los datos vigentes y no cuenta como pérdida el valor superado", () => {
  const initialMemory = [{ key: "Objetivo", description: "Objetivo", value: "Perder grasa" }];
  const run = transcript({
    initialMemory,
    finalMemory: [
      { key: "Objetivo", description: "Objetivo", value: "Perder grasa", supersededOn: "2026-12-12" },
      { key: "Objetivo", description: "Objetivo", value: "Ganar fuerza" },
    ],
  });
  assert.equal(passes({ type: "memory_preserved" }, run), false);
  assert.equal(passes({ type: "memory_preserved", allowChanged: ["Objetivo"] }, run), true);
});

test("diet_data mira la entrevista de dieta y no la de entrenamiento (GYM-378)", () => {
  const check: Check = { type: "diet_data", data: ["allergies_intolerances"], status: "known" };
  assert.equal(passes(check, transcript({ dietData: { allergies_intolerances: "known" } })), true);
  assert.equal(passes(check, transcript({ trainingData: { allergies_intolerances: "known" } })), false);
});

test("training_data exige el mismo estado en todos los datos indicados", () => {
  const check: Check = { type: "training_data", data: ["main_goal", "training_days"], status: "known" };
  assert.equal(passes(check, transcript({ trainingData: { main_goal: "known", training_days: "known" } })), true);
  assert.equal(passes(check, transcript({ trainingData: { main_goal: "known", training_days: "omitted" } })), false);
  assert.equal(passes(check, transcript()), false);
});
