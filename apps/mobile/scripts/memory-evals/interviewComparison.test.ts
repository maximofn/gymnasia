import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

import { loadExerciseCatalog } from "./coachRunner";
import { runConversation } from "./interviewComparison";

const PERSONAS = new URL("../../../../evals/interview/personas/", import.meta.url).pathname;
const persona = async (file: string) => JSON.parse(await readFile(`${PERSONAS}${file}`, "utf8"));

/** Proveedor falso: cada petición recibe la siguiente salida de la lista. */
function fakeOpenAi(outputs: object[][]) {
  const bodies: string[] = [];
  const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(String(init?.body));
    const response = {
      id: `r${bodies.length}`, status: "completed", output: outputs[bodies.length - 1], usage: { input_tokens: 10, output_tokens: 2 },
    };
    return new Response(`event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response })}\n\n`, {
      headers: { "content-type": "text/event-stream" },
    });
  }) as typeof fetch;
  return { bodies, fetchImpl };
}
const text = (value: string) => [{
  type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", text: value, annotations: [] }],
}];
const call = (name: string, args: object) => [{
  type: "function_call", id: "f", call_id: "c", name, arguments: JSON.stringify(args), status: "completed",
}];

test("la conversación conserva lo guardado y la pregunta contestada, y corrige el plan al final", async () => {
  const { bodies, fetchImpl } = fakeOpenAi([
    call("ask_user", { question: "¿Cuántos días puedes entrenar?", options: ["2 días", "3 días"] }),
    text("Una pregunta antes."),
    call("save_personal_data", {
      personal_data: JSON.stringify([{ key: "Dias", description: "Días por semana", value: "Dos dias exactos", kind: "stable" }]),
    }),
    text("Apuntado."),
    text("Plan: dos sesiones."),
  ]);
  const transcripts: string[] = [];
  const replies = ["2 días", "Adelante", ""];
  const conversation = await runConversation({
    persona: await persona("training-home-knee.json"),
    provider: "openai", repetition: 1, apiKey: "clave-de-prueba", exercises: await loadExerciseCatalog(),
    network: fetchImpl, helperUsage: { inputTokens: 0, outputTokens: 0 },
    reply: async (_persona, transcript) => {
      transcripts.push(transcript);
      const reply = replies[transcripts.length - 1];
      return { plan_delivered: reply === "", reply };
    },
    judge: async (_persona, plan) => [{ id: "days", verdict: "met", quote: plan }],
  });

  assert.equal(conversation.end, "plan", conversation.error);
  assert.equal(conversation.plan, "Plan: dos sesiones.");
  assert.deepEqual(conversation.turns.map(({ providerCalls }) => providerCalls), [2, 2, 1]);
  assert.match(transcripts[0], /Botones: 2 días \| 3 días/);
  assert.match(bodies[2], /contestada con la opción «2 días»/);
  assert.match(bodies[4], /Dos dias exactos/, "lo guardado en un mensaje llega al siguiente");
  assert.doesNotMatch(bodies.join(""), /burpees/i, "la ficha no se filtra a Coach");
});

test("un fallo del proveedor termina la conversación sin plan ni nota", async () => {
  const conversation = await runConversation({
    persona: await persona("diet-vegetarian-nuts.json"),
    provider: "openai", repetition: 1, apiKey: "clave-de-prueba", exercises: [],
    network: (async () => new Response("{}", { status: 400 })) as typeof fetch,
    helperUsage: { inputTokens: 0, outputTokens: 0 },
    reply: async () => assert.fail("no debe seguir"),
    judge: async () => assert.fail("no debe corregir"),
  });
  assert.equal(conversation.end, "error");
  assert.deepEqual(conversation.verdicts, []);
});

test("las fichas están completas y sus criterios no se repiten", async () => {
  for (const file of await readdir(PERSONAS)) {
    const item = await persona(file);
    assert.equal(`${item.id}.json`, file);
    assert.ok(item.facts.length > 0 && ["training", "diet"].includes(item.purpose));
    const ids = item.criteria.map(({ id }: { id: string }) => id);
    assert.equal(new Set(ids).size, ids.length);
  }
});
