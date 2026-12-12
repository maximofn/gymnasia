import assert from "node:assert/strict";
import test from "node:test";

import {
  CassetteMismatchError,
  compactSseBody,
  emptyCassette,
  rateLimitRetryingFetch,
  recordingFetch,
  replayingFetch,
  retryDelayMs,
} from "./cassette";

function fakeFetch(responses: Response[], seen: Array<{ url: string; init?: RequestInit }> = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), init });
    const next = responses.shift();
    if (!next) throw new Error("sin más respuestas");
    return next;
  }) as typeof fetch;
}

test("grabar y reproducir devuelve las mismas respuestas en el mismo orden", async () => {
  const cassette = emptyCassette();
  const recorder = recordingFetch(fakeFetch([
    new Response("uno", { status: 200, headers: { "content-type": "text/event-stream" } }),
    new Response("dos", { status: 500 }),
  ]), cassette);
  assert.equal(await (await recorder("https://api.example.test/v1/x", { method: "POST", body: "{}" })).text(), "uno");
  assert.equal((await recorder("https://api.example.test/v1/x", { method: "POST", body: "{}" })).status, 500);

  const replay = replayingFetch(cassette);
  const first = await replay("https://api.example.test/v1/x", { method: "POST", body: "{}" });
  assert.equal(await first.text(), "uno");
  assert.equal(first.headers.get("content-type"), "text/event-stream");
  assert.equal((await replay("https://api.example.test/v1/x", { method: "POST" })).status, 500);
  assert.equal(replay.remaining(), 0);
});

test("la grabación no guarda cabeceras, ni la query de la URL, ni el cuerpo de la petición", async () => {
  const cassette = emptyCassette();
  const recorder = recordingFetch(fakeFetch([new Response("ok")]), cassette);
  await recorder("https://api.example.test/v1/x?key=secreta", {
    method: "POST",
    headers: { Authorization: "Bearer secreta" },
    body: JSON.stringify({ prompt: "instrucciones muy largas" }),
  });
  const saved = JSON.stringify(cassette);
  assert.doesNotMatch(saved, /secreta/);
  assert.doesNotMatch(saved, /instrucciones muy largas/);
  assert.equal(cassette.interactions[0].url, "https://api.example.test/v1/x");
  assert.match(cassette.interactions[0].requestSha256, /^[0-9a-f]{64}$/);
});

test("reproducir falla si se pide una URL distinta o más peticiones de las grabadas", async () => {
  const cassette = emptyCassette();
  await recordingFetch(fakeFetch([new Response("ok")]), cassette)("https://a.test/uno");
  await assert.rejects(replayingFetch(cassette)("https://a.test/otro"), CassetteMismatchError);
  const replay = replayingFetch(cassette);
  await replay("https://a.test/uno");
  await assert.rejects(replay("https://a.test/uno"), /sin respuesta grabada/);
});

test("reproducir deja ver lo que se habría enviado", async () => {
  const cassette = emptyCassette();
  await recordingFetch(fakeFetch([new Response("ok")]), cassette)("https://a.test/uno", { method: "POST", body: "{}" });
  const seen: unknown[] = [];
  await replayingFetch(cassette, (request) => seen.push(request.body))("https://a.test/uno", {
    method: "POST",
    body: JSON.stringify({ tools: [{ name: "x" }] }),
  });
  assert.deepEqual(seen, [{ tools: [{ name: "x" }] }]);
});

test("compactSseBody quita las instrucciones y tools que OpenAI repite, y nada más", () => {
  const body = [
    "event: response.created",
    `data: ${JSON.stringify({ type: "response.created", response: { id: "r1", instructions: "largo", tools: [{ name: "t" }], usage: null } })}`,
    "",
    "event: response.output_text.delta",
    `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "Hola" })}`,
    "",
    "data: [DONE]",
  ].join("\n");
  const compacted = compactSseBody(body);
  assert.doesNotMatch(compacted, /largo/);
  assert.match(compacted, /"id":"r1"/);
  assert.match(compacted, /"usage":null/);
  assert.match(compacted, /"delta":"Hola"/);
  assert.match(compacted, /data: \[DONE\]/);
  assert.equal(compactSseBody("event: x\ndata: no-json\n"), "event: x\ndata: no-json\n");
});

test("retryDelayMs lee Retry-After, o el «retry in Ns» de Google, o usa el valor por defecto", () => {
  assert.equal(retryDelayMs(new Response("", { headers: { "retry-after": "7" } }), "", 30_000), 7000);
  assert.equal(retryDelayMs(new Response(""), "Please retry in 40.5s or upgrade", 30_000), 40_500);
  assert.equal(retryDelayMs(new Response(""), "rate limited", 30_000), 30_000);
});

test("ante un 429 espera lo que pide el proveedor y repite la misma petición", async () => {
  const seen: Array<{ url: string; init?: RequestInit }> = [];
  const waits: number[] = [];
  const retrying = rateLimitRetryingFetch(fakeFetch([
    new Response("Please retry in 2s", { status: 429 }),
    new Response("ok", { status: 200 }),
  ], seen), { sleep: async (ms) => { waits.push(ms); } });
  const response = await retrying("https://a.test/x", { method: "POST", body: "{\"a\":1}" });
  assert.equal(await response.text(), "ok");
  assert.deepEqual(waits, [3000]);
  assert.equal(seen.length, 2);
  assert.equal(seen[1].init?.body, "{\"a\":1}");
});

test("tras agotar los reintentos devuelve el 429 en vez de esperar para siempre", async () => {
  const retrying = rateLimitRetryingFetch(fakeFetch([
    new Response("", { status: 429 }),
    new Response("", { status: 429 }),
    new Response("", { status: 429 }),
  ]), { maxRetries: 2, sleep: async () => {} });
  assert.equal((await retrying("https://a.test/x")).status, 429);
});

test("no reintenta otros errores", async () => {
  const seen: Array<{ url: string }> = [];
  const retrying = rateLimitRetryingFetch(fakeFetch([new Response("", { status: 500 })], seen), {
    sleep: async () => { throw new Error("no debería esperar"); },
  });
  assert.equal((await retrying("https://a.test/x")).status, 500);
  assert.equal(seen.length, 1);
});

test("si el proveedor pide esperar horas (cupo diario agotado), devuelve el 429 sin bloquear", async () => {
  const seen: Array<{ url: string }> = [];
  const retrying = rateLimitRetryingFetch(fakeFetch([
    new Response("Please retry in 55923s", { status: 429 }),
  ], seen), { sleep: async () => { throw new Error("no debería esperar"); } });
  const response = await retrying("https://a.test/x");
  assert.equal(response.status, 429);
  assert.match(await response.text(), /55923/);
  assert.equal(seen.length, 1);
});
