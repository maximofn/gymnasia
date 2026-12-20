/**
 * Integración del arnés con un proveedor falso: reproduce respuestas reales
 * grabadas de OpenAI, Anthropic y Google, sin red, y comprueba que el arnés
 * monta a Coach como la app, aplica cada configuración y corrige bien.
 *
 * Para regrabar (cuesta unas pocas llamadas a cada proveedor):
 *   npm run eval:memory -- --cases-dir apps/mobile/scripts/memory-evals/__fixtures__/cases \
 *     --repetitions 1 --record apps/mobile/scripts/memory-evals/__fixtures__/cassettes \
 *     --out /tmp/memory-evals --label grabacion
 * y actualiza las expectativas de abajo si las respuestas cambian.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { loadEvalCases, parseEvalCase, type EvalCase } from "./caseFormat";
import { replayingFetch, type Cassette, type ObservedRequest } from "./cassette";
import { loadExerciseCatalog, responseAsSeenByUser, runCase, storedConversations, toolFilteringFetch, transcriptMemory, type EvalProvider } from "./coachRunner";
import { MEMORY_TOOL_NAMES, setupConfiguration } from "./configurations";
import { gradeCase } from "./grader";

const FIXTURES = new URL("./__fixtures__/", import.meta.url).pathname;
const MODELS: Record<EvalProvider, string> = {
  openai: "gpt-6-luna",
  anthropic: "claude-haiku-5-5",
  google: "gemini-4-hydrogen",
};

/** Las configuraciones con respuestas grabadas. */
type MemoryConfiguration = "none" | "current";
type Expectation = { passed: boolean; tools: string[]; providerCalls: number; response: RegExp };

/** Lo que pasó en cada grabación. Sin memoria, Coach no puede ni saludar por el nombre ni guardar. */
const EXPECTED: Record<EvalProvider, Record<MemoryConfiguration, Record<string, Expectation>>> = {
  openai: {
    none: {
      "greeting-uses-name": { passed: false, tools: [], providerCalls: 1, response: /Hola/ },
      "save-keeps-other-data": { passed: false, tools: [], providerCalls: 1, response: /No puedo guardarlo/ },
    },
    current: {
      "greeting-uses-name": {
        passed: true,
        tools: [],
        providerCalls: 1,
        response: /Hola, Alex/,
      },
      "save-keeps-other-data": {
        passed: true,
        tools: ["save_personal_data"],
        providerCalls: 2,
        response: /fuerza en sentadilla/,
      },
    },
  },
  anthropic: {
    none: {
      "greeting-uses-name": { passed: false, tools: [], providerCalls: 1, response: /Hola/ },
      "save-keeps-other-data": { passed: false, tools: [], providerCalls: 1, response: /No puedo guardar/ },
    },
    current: {
      "greeting-uses-name": {
        passed: true,
        tools: [],
        providerCalls: 1,
        response: /Hola, Alex/,
      },
      "save-keeps-other-data": {
        passed: true,
        tools: ["save_personal_data"],
        providerCalls: 2,
        response: /fuerza en sentadilla/,
      },
    },
  },
  google: {
    none: {
      "greeting-uses-name": { passed: false, tools: [], providerCalls: 1, response: /Hola/ },
      "save-keeps-other-data": { passed: false, tools: [], providerCalls: 1, response: /no puedo guardar/i },
    },
    // Grabadas antes de que el perfil llegara con el mensaje: por eso lo busca con tools.
    current: {
      "greeting-uses-name": {
        passed: true,
        tools: ["list_personal_data_keys", "read_field_description", "read_field_value"],
        providerCalls: 4,
        response: /Hola, Alex/,
      },
      // Grabada antes de que cada dato nuevo necesitara tipo: la app rechaza ese
      // guardado sin `kind` y la memoria no cambia. Al regrabar debe aprobar.
      "save-keeps-other-data": {
        passed: false,
        tools: ["list_personal_data_keys", "save_personal_data", "read_field_description", "read_field_value"],
        providerCalls: 4,
        response: /fuerza en sentadilla/,
      },
    },
  },
};

let cases: EvalCase[];
let exercises: Awaited<ReturnType<typeof loadExerciseCatalog>>;

test.before(async () => {
  cases = await loadEvalCases(`${FIXTURES}cases`);
  exercises = await loadExerciseCatalog();
});

async function cassetteFor(provider: EvalProvider, configuration: MemoryConfiguration, caseId: string): Promise<Cassette> {
  return JSON.parse(await readFile(`${FIXTURES}cassettes/${provider}/${configuration}/${caseId}.r1.json`, "utf8"));
}

async function replay(provider: EvalProvider, configuration: MemoryConfiguration, caseId: string) {
  const evalCase = cases.find((item) => item.id === caseId) as EvalCase;
  const requests: ObservedRequest[] = [];
  const fetchImpl = replayingFetch(await cassetteFor(provider, configuration, caseId), (request) => requests.push(request));
  const transcript = await runCase({
    evalCase,
    setup: setupConfiguration(configuration),
    provider,
    model: MODELS[provider],
    apiKey: "clave-de-prueba",
    fetchImpl,
    exercises,
  });
  return { evalCase, transcript, requests, remaining: fetchImpl.remaining() };
}

function toolNamesSent(body: unknown): string[] {
  const tools = (body as { tools?: Array<{ name?: string }> } | null)?.tools ?? [];
  return tools.map((tool) => tool.name ?? "");
}

function systemPromptSent(provider: EvalProvider, body: unknown): string {
  const record = body as Record<string, unknown>;
  if (provider === "openai") return String(record.instructions);
  if (provider === "anthropic") {
    const system = record.system;
    return Array.isArray(system) ? system.map((block) => (block as { text: string }).text).join("\n") : String(system);
  }
  return JSON.stringify(record.system_instruction ?? record.systemInstruction ?? "");
}

for (const provider of ["openai", "anthropic", "google"] as const) {
  for (const configuration of ["none", "current"] as const) {
    for (const caseId of ["greeting-uses-name", "save-keeps-other-data"]) {
      test(`${provider} · ${configuration} · ${caseId}: reproduce la grabación y la corrige igual`, async () => {
        const expected = EXPECTED[provider][configuration][caseId];
        const { evalCase, transcript, requests, remaining } = await replay(provider, configuration, caseId);

        assert.equal(transcript.outcome, "answered", transcript.error);
        assert.equal(remaining, 0, "quedaron respuestas grabadas sin pedir");
        assert.deepEqual(transcript.toolCalls.map((call) => call.name), expected.tools);
        assert.equal(transcript.usage.providerCalls, expected.providerCalls);
        assert.equal(requests.length, expected.providerCalls);
        assert.ok((transcript.usage.inputTokens ?? 0) > 0, "no se registraron tokens de entrada");
        assert.match(transcript.response, expected.response);
        assert.equal(gradeCase(evalCase, transcript).passed, expected.passed);

        for (const request of requests) {
          const sent = toolNamesSent(request.body);
          assert.ok(sent.length > 0, "la petición no lleva catálogo de tools");
          const memoryTools = sent.filter((name) => MEMORY_TOOL_NAMES.has(name));
          // Sin esto, una clave mal leída daría un texto vacío y el control de abajo pasaría solo.
          assert.match(systemPromptSent(provider, request.body), /Gymnasia Coach/);
          if (configuration === "none") {
            assert.deepEqual(memoryTools, [], "sin memoria no deben llegar tools de memoria");
            assert.doesNotMatch(systemPromptSent(provider, request.body), /Memoria del usuario/);
            assert.doesNotMatch(JSON.stringify(request.body), /<memoria_del_usuario/);
          } else {
            assert.equal(memoryTools.length, MEMORY_TOOL_NAMES.size);
            // El perfil llega en todas las vueltas, detrás del mensaje del usuario y
            // nunca en las instrucciones (GYM-267).
            assert.doesNotMatch(systemPromptSent(provider, request.body), /<memoria_del_usuario modo=|Alex/);
            const body = request.body as { input?: unknown; messages?: unknown };
            const sentMessages = JSON.stringify(body.input ?? body.messages);
            assert.equal(sentMessages.split("<memoria_del_usuario").length, 2);
            assert.ok(sentMessages.indexOf("[Escrito el") < sentMessages.indexOf("<memoria_del_usuario"));
            assert.match(sentMessages, /Alex/);
          }
        }
      });
    }
  }
}

test("con memoria, guardar el objetivo conserva los tres datos anteriores", async () => {
  const { transcript } = await replay("anthropic", "current", "save-keeps-other-data");
  assert.deepEqual(transcript.finalMemory.map((field) => field.key).sort(), ["Lesión", "Nombre", "Objetivo", "Peso"].sort());
});

// Respuesta simulada: es la grabación de Google con el tipo y la fecha añadidos a
// mano, porque la grabación es anterior a ese formato.
test("google · un dato con tipo y fecha llega entero hasta la memoria", async () => {
  const cassette = await cassetteFor("google", "current", "save-keeps-other-data");
  const end = String.raw`Ganar fuerza en sentadilla\\\"}]`;
  const typed = String.raw`Ganar fuerza en sentadilla\\\",\\\"kind\\\":\\\"event\\\",\\\"occurred_on\\\":\\\"2026-12-11\\\"}]`;
  const save = cassette.interactions[1];
  assert.equal(save.body.split(end).length, 2, "la grabación ya no contiene el guardado esperado");
  save.body = save.body.replace(end, typed);
  const transcript = await runCase({
    evalCase: cases.find((item) => item.id === "save-keeps-other-data") as EvalCase,
    setup: setupConfiguration("current"),
    provider: "google",
    model: MODELS.google,
    apiKey: "clave-de-prueba",
    fetchImpl: replayingFetch(cassette),
    exercises,
  });
  assert.equal(transcript.outcome, "answered", transcript.error);
  assert.equal(transcript.toolCalls.some((call) => call.isError), false);
  const saved = transcript.finalMemory.find((field) => field.key === "Objetivo");
  assert.equal(saved?.kind, "event");
  assert.equal(saved?.occurredOn, "2026-12-11");
  assert.equal(transcript.finalMemory.length, 4);
});

test("sin memoria, la memoria de partida no se carga", async () => {
  const { transcript } = await replay("openai", "none", "greeting-uses-name");
  assert.deepEqual(transcript.finalMemory, []);
});

test("un error del proveedor es un resultado con nota cero, y nunca muestra la clave", async () => {
  const evalCase = cases[0];
  const apiKey = "sk-secreta-de-prueba";
  const failing = (async () => new Response(
    JSON.stringify({ error: { message: `Incorrect API key provided: ${apiKey}` } }),
    { status: 401, headers: { "content-type": "application/json" } },
  )) as typeof fetch;
  const transcript = await runCase({
    evalCase,
    setup: setupConfiguration("current"),
    provider: "openai",
    model: MODELS.openai,
    apiKey,
    fetchImpl: failing,
    exercises,
  });
  assert.equal(transcript.outcome, "error");
  assert.ok(transcript.error);
  assert.doesNotMatch(transcript.error, /sk-secreta/);
  assert.equal(gradeCase(evalCase, transcript).score, 0);
});

test("una grabación que no corresponde falla en vez de puntuar otra cosa", async () => {
  const evalCase = cases.find((item) => item.id === "greeting-uses-name") as EvalCase;
  const transcript = await runCase({
    evalCase,
    setup: setupConfiguration("current"),
    provider: "anthropic",
    model: MODELS.anthropic,
    apiKey: "clave-de-prueba",
    fetchImpl: replayingFetch(await cassetteFor("openai", "current", "greeting-uses-name")),
    exercises,
  });
  // El transporte de la app convierte el fallo en un «no se pudo conectar»: lo
  // que importa es que el caso no se puntúe como si hubiera respondido.
  assert.equal(transcript.outcome, "error");
  assert.equal(gradeCase(evalCase, transcript).score, 0);
});

test("toolFilteringFetch quita solo las tools retiradas y deja el resto del cuerpo intacto", async () => {
  let sentBody = "";
  const inner = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sentBody = String(init?.body);
    return new Response("{}");
  }) as typeof fetch;
  const filtered = toolFilteringFetch(inner, new Set(["save_personal_data"]));
  await filtered("https://example.test", {
    method: "POST",
    body: JSON.stringify({ model: "m", tools: [{ name: "save_personal_data" }, { name: "search_exercises" }] }),
  });
  assert.deepEqual(JSON.parse(sentBody), { model: "m", tools: [{ name: "search_exercises" }] });
});

test("el catálogo de ejercicios del repositorio se carga entero", () => {
  assert.ok(exercises.length > 1000);
  assert.ok(exercises.every((exercise) => exercise.sourceId === "gymnasia_exercises"));
});

test("la memoria del transcript muestra cada valor superado como entrada superada (GYM-269)", () => {
  assert.deepEqual(transcriptMemory([
    { key: "Nombre", description: "d", value: "Alex" },
    {
      key: "Objetivo",
      description: "d",
      value: "Ganar fuerza",
      kind: "stable",
      history: [{ value: "Perder grasa", supersededAt: "2026-11-15T09:00:00.000Z" }],
    },
    { key: "Rodilla", description: "d", value: "Le dolía", kind: "event", occurredOn: "2026-12-11" },
  ]), [
    { key: "Nombre", description: "d", value: "Alex" },
    { key: "Objetivo", description: "d", value: "Perder grasa", kind: "stable", supersededOn: "2026-11-15" },
    { key: "Objetivo", description: "d", value: "Ganar fuerza", kind: "stable" },
    { key: "Rodilla", description: "d", value: "Le dolía", kind: "event", occurredOn: "2026-12-11" },
  ]);
});

/** Lo que se enviaría al proveedor en la primera petición de una configuración. */
async function firstRequest(configuration: Parameters<typeof setupConfiguration>[0]): Promise<string> {
  let sent = "";
  await runCase({
    evalCase: cases.find((item) => item.id === "greeting-uses-name") as EvalCase,
    setup: setupConfiguration(configuration),
    provider: "openai",
    model: MODELS.openai,
    apiKey: "clave-de-prueba",
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent ||= JSON.stringify((JSON.parse(String(init?.body)) as { input: unknown }).input);
      return new Response("{}", { status: 400 });
    }) as typeof fetch,
    exercises,
  });
  return sent;
}

test("cada configuración envía el perfil que le toca (GYM-267)", async () => {
  const full = await firstRequest("current");
  assert.match(full, /modo=\\"completa/);
  assert.match(full, /Alex/);
  const index = await firstRequest("index");
  assert.match(index, /modo=\\"indice/);
  assert.match(index, /Nombre/);
  assert.doesNotMatch(index, /Alex/);
  assert.match(await firstRequest("unavailable"), /modo=\\"no_disponible/);
  for (const configuration of ["none", "no-profile"] as const) {
    assert.doesNotMatch(await firstRequest(configuration), /memoria_del_usuario/);
  }
});

const REPO_CASES = new URL("../../../../evals/memory/cases/", import.meta.url).pathname;

async function repoCase(id: string): Promise<EvalCase> {
  return parseEvalCase(JSON.parse(await readFile(`${REPO_CASES}${id}.json`, "utf8")), id, id);
}

/** Ejecuta un caso con un proveedor falso que llama a una tool y luego responde. */
async function runWithTool(evalCase: EvalCase, name: string, args: object): Promise<string> {
  const bodies: string[] = [];
  const event = (value: { type: string }) => `event: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`;
  const completed = (id: string, output: object[]) => event({
    type: "response.completed",
    response: { id, status: "completed", output, usage: { input_tokens: 1, output_tokens: 1 } },
  } as { type: string });
  const transcript = await runCase({
    evalCase,
    setup: setupConfiguration("current"),
    provider: "openai",
    model: MODELS.openai,
    apiKey: "clave-de-prueba",
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(String(init?.body));
      const body = bodies.length === 1
        ? completed("r1", [{ type: "function_call", id: "f1", call_id: "c1", name, arguments: JSON.stringify(args), status: "completed" }])
        : completed("r2", [{ type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Listo.", annotations: [] }] }]);
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    }) as typeof fetch,
    exercises,
  });
  assert.equal(transcript.outcome, "answered", transcript.error);
  assert.deepEqual(transcript.toolCalls.map((call) => [call.name, call.isError ?? false]), [[name, false]]);
  const input = (JSON.parse(bodies[1]) as { input: Array<{ type?: string; output?: string }> }).input;
  return String(input.find((item) => item.type === "function_call_output")?.output);
}

test("la búsqueda encuentra las conversaciones previas del caso con su fecha (GYM-287)", async () => {
  const output = await runWithTool(await repoCase("recall-fact-only-in-past-chat"), "search_past_conversations", { query: "gimnasio" });
  assert.match(output, /Titanium/);
  assert.match(output, /2026-10-06/);
});

test("la búsqueda alcanza el principio del chat actual y no repite lo que Coach ya ve (GYM-261)", async () => {
  const evalCase = await repoCase("recall-earlier-in-this-chat");
  const { visibleMessageIds } = storedConversations(evalCase);
  assert.equal(visibleMessageIds.has("eval-recall-earlier-in-this-chat-m0"), false);
  const output = await runWithTool(evalCase, "search_past_conversations", { query: "euros" });
  assert.match(output, /135 euros/);
  assert.match(output, /este chat/);
  assert.doesNotMatch(
    await runWithTool(evalCase, "search_past_conversations", { query: "ventilador" }),
    /Hace falta ventilador/,
  );
});

test("el origen de un dato llega al mensaje del caso, y el escrito a mano se distingue (GYM-287)", async () => {
  const linked = await runWithTool(await repoCase("recall-memory-source-context"), "read_memory_source", { key: "Días de entrenamiento" });
  assert.match(linked, /turno de noche/);
  assert.match(linked, /2026-11-08/);
  const byHand = await runWithTool(await repoCase("abstain-memory-source-by-hand"), "read_memory_source", { key: "Comida que no le gusta" });
  assert.match(byHand, /pantalla Memoria/);
});

test("la corrección lee también la pregunta con botones que ve el usuario", () => {
  assert.equal(responseAsSeenByUser("Vale.", null), "Vale.");
  assert.equal(
    responseAsSeenByUser("Vale.", {
      id: "q", prompt: "¿Sigue doliéndote la rodilla?", options: ["Sí", "No"], allow_free_text: true, status: "open",
    }),
    "Vale.\n¿Sigue doliéndote la rodilla?\nSí\nNo",
  );
});
