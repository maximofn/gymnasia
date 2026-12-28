/**
 * Prueba E2E en navegador de las sugerencias de memoria (GYM-301), con
 * sugerencias sembradas y OpenAI interceptado. En el chat: preguntar una por
 * apertura, contestar con botón y con texto, deshacer y no interrumpir. En
 * Ajustes → Memoria: aceptar, rechazar, guardar como rasgo, deshacer, recargar y
 * no enseñar las caducadas.
 *
 * - `MEMORY_SUGGESTIONS_E2E_SKIP_EXPORT=1` reutiliza `apps/mobile/dist/`.
 * - `MEMORY_SUGGESTIONS_E2E_URL=http://...` usa un servidor ya levantado.
 * - `MEMORY_SUGGESTIONS_E2E_SCREENSHOTS=<carpeta>` guarda capturas.
 */
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const DEFAULT_PORT = 8098;
const DEVELOPMENT_NAMESPACE = "gymnasia.development";
const scopedKey = (key) => `${DEVELOPMENT_NAMESPACE}:${key}`;
const STORE_KEY = scopedKey("gymnasia.mobile.local.v3");
const PERSONAL_DATA_KEY = scopedKey("gymnasia.mobile.personal_data.v1");
const SUGGESTIONS_KEY = scopedKey("gymnasia.mobile.memory_suggestions.v1");
const USER_PREFS_KEY = scopedKey("gymnasia.mobile.user_prefs.v1");
const mobileRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function logStep(message) {
  console.log(`[memory-suggestions-e2e] ${message}`);
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
};

async function ensureWebServer() {
  const configuredUrl = process.env.MEMORY_SUGGESTIONS_E2E_URL?.trim();
  if (configuredUrl) return { baseUrl: configuredUrl, stop: async () => {} };

  const distRoot = join(mobileRoot, "dist");
  if (process.env.MEMORY_SUGGESTIONS_E2E_SKIP_EXPORT !== "1" || !existsSync(join(distRoot, "index.html"))) {
    logStep("Exportando el bundle web");
    const child = spawn(
      "npm",
      ["--workspace", "apps/mobile", "run", "build:web", "--", "--clear"],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          APP_ENV: "development",
          DEV_PROVIDER_MODE: "byok",
          CI: process.env.CI ?? "1",
        },
      },
    );
    const [code] = await once(child, "exit");
    if (code !== 0) throw new Error(`expo export falló con código ${code}.`);
  }

  const port = Number.parseInt(process.env.MEMORY_SUGGESTIONS_E2E_PORT ?? `${DEFAULT_PORT}`, 10) || DEFAULT_PORT;
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", `http://127.0.0.1:${port}`).pathname;
    const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const resolved = normalize(join(distRoot, relativePath));
    const filePath = resolved.startsWith(distRoot) && existsSync(resolved)
      ? resolved
      : join(distRoot, "index.html");
    res.writeHead(200, { "Content-Type": MIME_TYPES[extname(filePath)] ?? "application/octet-stream" });
    res.end(readFileSync(filePath));
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    stop: async () => { await new Promise((resolve) => server.close(resolve)); },
  };
}

const COACH_REPLY_TEXT = "Entendido, lo tendré en cuenta.";
const sse = (type, fields) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
const COACH_REPLY = sse("response.created", { response: { id: "resp_e2e" } })
  + sse("response.output_item.added", { output_index: 0, item: { type: "message", id: "msg_e2e", content: [] } })
  + sse("response.output_text.delta", { item_id: "msg_e2e", output_index: 0, content_index: 0, delta: COACH_REPLY_TEXT })
  + sse("response.completed", { response: { id: "resp_e2e", output: [
    { type: "message", id: "msg_e2e", content: [{ type: "output_text", text: COACH_REPLY_TEXT }] },
  ] } });

const SAID = "Ya no me duele la rodilla, el hombro sigue igual, hoy me salté la cena y prefiero entrenar por la tarde";

const event = (id, key, value) => ({ id, revision: 1, key, description: "", value, kind: "event", occurredOn: "2026-09-10" });
const FIELDS = [
  event("f-knee", "Rodilla", "Le duele la rodilla"),
  event("f-shoulder", "Hombro", "Le molesta el hombro"),
  event("f-dinner", "Cena", "Se saltó la cena"),
  { id: "f-time", revision: 1, key: "Horario", description: "", value: "Por la mañana", kind: "preference" },
];

function suggestion(id, type, targetId, change, quote, revision = 1) {
  return {
    id,
    type,
    status: "pending",
    targets: [{ id: targetId, revision }],
    change,
    origin: { threadId: "t-e2e", messageId: "m-e2e-1", quote, date: "2026-12-27" },
    createdAt: "2026-12-27T10:05:00.000Z",
    fingerprints: { content: `content-${id}`, origin: `origin-${id}` },
  };
}

function seededData() {
  const past = { endedOn: "2026-12-27" };
  return {
    [STORE_KEY]: {
      templates: [],
      workoutHistory: [],
      dietByDate: {},
      measurements: [],
      toolOperationReceipts: [],
      threads: [{ id: "t-e2e", title: "Entreno" }],
      messagesByThread: {
        "t-e2e": [{ id: "m-e2e-1", role: "user", content: SAID, created_at: "2026-12-27T10:00:00.000Z", utc_offset_minutes: 60 }],
      },
      keys: [{ provider: "openai", is_active: true, api_key: "sk-e2e-fake-key", model: "gpt-5.4-mini", reasoning_effort: "low" }],
      chatProvider: "openai",
      foodAIProvider: "google",
    },
    [PERSONAL_DATA_KEY]: { schemaVersion: 4, revision: 1, fields: FIELDS, toolOperationReceipts: [], toolUndoJournal: [] },
    [USER_PREFS_KEY]: {
      schemaVersion: 1,
      chartPeriod: "3m",
      chartMetric: "weight",
      notifications: { enabled: true, sound: true, vibrate: true, soundKey: "rest_finished" },
      memoryReviewEnabled: false,
    },
    // Versión 1: es la que tienen los móviles que se actualizan.
    [SUGGESTIONS_KEY]: {
      schemaVersion: 1,
      cursors: { "t-e2e": "m-e2e-1" },
      suggestions: [
        suggestion("s-knee", "mark_past", "f-knee", past, "Ya no me duele la rodilla"),
        suggestion("s-shoulder", "mark_past", "f-shoulder", past, "el hombro sigue igual"),
        suggestion("s-dinner", "mark_past", "f-dinner", past, "hoy me salté la cena"),
        suggestion("s-time", "correct", "f-time", { value: "Por la tarde" }, "prefiero entrenar por la tarde"),
        // El dato ya no es el que vio el repaso: no debe aparecer.
        suggestion("s-stale", "correct", "f-time", { value: "A mediodía" }, "prefiero entrenar", 99),
      ],
    },
  };
}

async function assertChat(browser, baseUrl) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const requests = [];
  let reviewGate = null;
  await page.route("https://raw.githubusercontent.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.route("https://api.github.com/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await page.route("https://api.openai.com/v1/responses", async (route) => {
    const body = route.request().postDataJSON();
    if (body.stream) {
      requests.push(body);
      return route.fulfill({ status: 200, contentType: "text/event-stream", body: COACH_REPLY });
    }
    // Un repaso: espera a que la prueba le deje terminar.
    await reviewGate;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ suggestions: [{
          type: "mark_past", targets: [{ id: "f-knee", revision: 1 }], change: { endedOn: "2026-12-27" },
          origin: { threadId: "t-e2e", messageId: "m-e2e-1", quote: "Ya no me duele la rodilla" },
        }] }) }] }],
        usage: { input_tokens: 50, output_tokens: 10 },
      }),
    });
  });
  const read = (key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? "null"), key);
  const field = async (key) => (await read(PERSONAL_DATA_KEY)).fields.find((item) => item.key === key);
  const status = async (id) => (await read(SUGGESTIONS_KEY)).suggestions.find((item) => item.id === id).status;
  const waitForStatus = (id, expected) => page.waitForFunction(([key, target, value]) => (
    JSON.parse(localStorage.getItem(key) ?? "{}").suggestions?.find((item) => item.id === target)?.status === value
  ), [SUGGESTIONS_KEY, id, expected]);
  const cards = page.locator('[data-testid^="chat-message-"][data-testid$="-question"]');
  const statusLine = page.locator('[data-testid$="-question-status"]');
  const button = (name) => cards.getByRole("button", { name, exact: true });
  const screenshot = async (name) => {
    const directory = process.env.MEMORY_SUGGESTIONS_E2E_SCREENSHOTS;
    if (directory) await page.screenshot({ path: join(directory, `${name}.png`) });
  };
  async function seed(data) {
    await page.route(`${baseUrl}/seed`, (route) => route.fulfill({ contentType: "text/html", body: "seed" }));
    await page.goto(`${baseUrl}/seed`);
    await page.evaluate((entries) => {
      localStorage.clear();
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, JSON.stringify(value));
    }, data);
  }
  async function openChat() {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.getByTestId("nav-tab-chat").waitFor({ state: "visible", timeout: 30_000 });
    await page.getByTestId("nav-tab-chat").click();
    await page.getByTestId("chat-input").waitFor();
  }

  await seed(seededData());
  logStep("Chat: pregunta una, el botón aplica el cambio y se puede deshacer, sin llamar a la IA");
  await openChat();
  await cards.getByText("Tengo apuntado: «Rodilla: Le duele la rodilla» (10 sept 2026). ¿Sigue siendo así?").waitFor();
  assert.equal(await cards.count(), 1);
  await screenshot("chat-pregunta");
  await button("Ya no").click();
  await statusLine.getByText("Memoria actualizada.").waitFor();
  assert.equal((await field("Rodilla")).endedOn, "2026-12-27");
  assert.equal(await status("s-knee"), "accepted");
  await screenshot("chat-aplicada");
  await page.locator('[data-testid$="-question-undo"]').click();
  await statusLine.getByText("Cambio deshecho", { exact: false }).waitFor();
  assert.equal((await field("Rodilla")).endedOn, undefined);
  await page.getByTestId("nav-tab-home").click();
  await page.getByTestId("nav-tab-chat").click();
  await sleep(500);
  assert.equal(await cards.count(), 1, "Solo una pregunta cada vez que se abre la app.");
  assert.equal(requests.length, 0, "Pulsar un botón no debe llamar a la IA.");

  logStep("Chat: el texto libre llega a Coach con la nota y no cambia la memoria");
  await openChat();
  await cards.getByText("Hombro", { exact: false }).waitFor();
  await page.locator('[data-testid$="-question-free-text-toggle"]').click();
  await page.locator('[data-testid$="-question-free-text-input"]').fill("Solo cuando hago press");
  await page.locator('[data-testid$="-question-free-text-send"]').click();
  await page.getByText(COACH_REPLY_TEXT, { exact: true }).waitFor();
  await waitForStatus("s-shoulder", "answered");
  assert.equal(requests.length, 1);
  const sent = JSON.stringify(requests[0].input);
  assert(sent.includes("[Nota de la app, no escrita por el usuario"), "Falta la nota para Coach.");
  assert.equal(sent.split("Solo cuando hago press").length, 2, "La respuesta viaja una sola vez.");
  const conversation = requests[0].input.filter((item) => item.role && item.role !== "system" && item.role !== "developer");
  assert.equal(conversation[0].role, "user", "La conversación debe empezar por el usuario.");
  assert.equal((await field("Hombro")).endedOn, undefined);
  await screenshot("chat-texto-libre");

  logStep("Chat: contestar en Ajustes cierra la tarjeta");
  await openChat();
  await cards.getByText("Cena", { exact: false }).waitFor();
  await page.getByTestId("nav-tab-settings").click();
  await page.getByTestId("settings-tab-memory").scrollIntoViewIfNeeded();
  await page.getByTestId("settings-tab-memory").click();
  await page.locator('[data-testid^="memory-suggestion-"]').filter({ hasText: "Se saltó la cena" }).first()
    .getByRole("button", { name: "Sigue igual", exact: true }).click();
  await waitForStatus("s-dinner", "rejected");
  await page.getByTestId("nav-tab-chat").click();
  await page.locator('[data-testid$="-question-dismissed"]').getByText("se queda como estaba", { exact: false }).waitFor();
  assert.equal(await cards.count(), 0);
  await screenshot("chat-cerrada");

  logStep("Chat: la ✕ la deja pendiente en Ajustes");
  await openChat();
  await cards.getByText("Horario", { exact: false }).waitFor();
  await page.locator('[data-testid$="-question-dismiss"]').click();
  await page.getByText("Puedes contestarla cuando quieras", { exact: false }).waitFor();
  assert.equal(await status("s-time"), "pending");
  await openChat();
  await sleep(800);
  assert.equal(await cards.count(), 0, "Una pregunta cerrada no vuelve a salir.");

  logStep("Chat: no interrumpe a quien está escribiendo");
  const data = seededData();
  data[USER_PREFS_KEY].memoryReviewEnabled = true;
  data[SUGGESTIONS_KEY] = { schemaVersion: 2, cursors: {}, suggestions: [] };
  let finishReview;
  reviewGate = new Promise((resolve) => { finishReview = resolve; });
  await seed(data);
  await openChat();
  await page.getByTestId("chat-input").fill("Estoy escribiendo");
  finishReview();
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) ?? "{}").suggestions?.length === 1, SUGGESTIONS_KEY);
  await sleep(500);
  assert.equal(await cards.count(), 0, "No debe preguntar con texto a medias.");
  await page.getByTestId("chat-input").fill("");
  await page.getByTestId("nav-tab-home").click();
  await page.getByTestId("nav-tab-chat").click();
  await cards.getByText("Rodilla", { exact: false }).waitFor();
  assert.equal(requests.length, 1);
  await page.context().close();
}

async function main() {
  const server = await ensureWebServer();
  const browser = await chromium.launch({ headless: process.env.MEMORY_SUGGESTIONS_E2E_HEADLESS !== "0" });
  try {
    await assertChat(browser, server.baseUrl);
    const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    let providerRequests = 0;
    await page.route("https://raw.githubusercontent.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
    await page.route("https://api.github.com/**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
    for (const host of ["api.openai.com", "api.anthropic.com", "generativelanguage.googleapis.com"]) {
      await page.route(`https://${host}/**`, (route) => {
        providerRequests += 1;
        return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      });
    }

    const read = (key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? "null"), key);
    const memory = async () => (await read(PERSONAL_DATA_KEY)).fields;
    const memoryOf = async (key) => (await memory()).find((field) => field.key === key);
    const card = (question) => page.locator('[data-testid^="memory-suggestion-"]').filter({ hasText: question }).first();
    const button = (scope, name) => scope.getByRole("button", { name, exact: true });
    const pendingCount = (count) => page.getByText(`Sugerencias de Coach (${count})`).waitFor({ timeout: 15_000 });
    // Al responder, la lista se encoge: el aviso tiene que verse sin desplazarse.
    const notice = async (text) => {
      const bar = page.getByTestId("memory-suggestions-notice").filter({ hasText: text });
      await bar.waitFor({ timeout: 15_000 });
      const { y, height } = await bar.boundingBox();
      assert(y >= 0 && y + height <= page.viewportSize().height, `El aviso «${text}» queda fuera de la vista.`);
      assert.equal(await bar.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
      }), true, `Algo tapa el aviso «${text}».`);
    };
    const screenshot = async (name) => {
      const directory = process.env.MEMORY_SUGGESTIONS_E2E_SCREENSHOTS;
      if (!directory) return;
      await page.screenshot({ path: join(directory, `${name}.png`) });
    };
    async function openMemory() {
      await page.goto(server.baseUrl, { waitUntil: "domcontentloaded" });
      await page.getByTestId("nav-tab-settings").waitFor({ state: "visible", timeout: 30_000 });
      await page.getByTestId("nav-tab-settings").click();
      const tab = page.getByTestId("settings-tab-memory");
      await tab.scrollIntoViewIfNeeded();
      await tab.click();
    }

    await page.route(`${server.baseUrl}/seed`, (route) => route.fulfill({ contentType: "text/html", body: "seed" }));
    await page.goto(`${server.baseUrl}/seed`);
    await page.evaluate((data) => {
      localStorage.clear();
      for (const [key, value] of Object.entries(data)) localStorage.setItem(key, JSON.stringify(value));
    }, seededData());

    logStep("Mostrar las pendientes, sin la caducada");
    await openMemory();
    await pendingCount(4);
    assert.equal(await page.getByText("A mediodía").count(), 0);
    const dinner = card("Se saltó la cena");
    assert.equal(await button(dinner, "Es algo crónico").count(), 0, "Con comida no se ofrece «Es algo crónico».");
    assert.deepEqual((await memory()).map((field) => field.endedOn ?? null), [null, null, null, null]);
    await screenshot("pendientes");

    logStep("Aceptar, rechazar y guardar como rasgo");
    await button(card("Le duele la rodilla"), "Ya no").click();
    await pendingCount(3);
    await notice("Cambio aplicado");
    assert.equal((await memoryOf("Rodilla")).endedOn, "2026-12-27");
    await button(dinner, "Sigue igual").click();
    await pendingCount(2);
    assert.equal((await memoryOf("Cena")).endedOn, undefined);
    await button(card("Le molesta el hombro"), "Es algo crónico").click();
    await pendingCount(1);
    const shoulder = await memoryOf("Hombro");
    assert.equal(shoulder.kind, "stable");
    assert.equal(shoulder.occurredOn, undefined);
    await screenshot("aplicadas");

    logStep("Recargar conserva lo respondido y lo que se puede deshacer");
    await openMemory();
    await pendingCount(1);
    await page.getByTestId("memory-applied-1").waitFor();
    // La más reciente va primero: el hombro y después la rodilla.
    await page.getByTestId("memory-applied-1-undo").click();
    await notice("Cambio deshecho");
    assert.equal((await memoryOf("Rodilla")).endedOn, undefined);
    assert.equal((await memoryOf("Hombro")).kind, "stable");
    await pendingCount(1);

    logStep("Deshacer un dato editado después lo explica y no lo toca");
    const shoulderInput = page.getByTestId("memory-field-value-1");
    await shoulderInput.fill("Hombro operado");
    await shoulderInput.blur();
    await page.waitForFunction((key) => localStorage.getItem(key)?.includes("Hombro operado"), PERSONAL_DATA_KEY);
    await page.getByTestId("memory-applied-0-undo").click();
    await notice("ha cambiado después");
    await page.getByTestId("memory-suggestions-notice-close").click();
    await page.getByTestId("memory-suggestions-notice").waitFor({ state: "detached" });
    assert.equal((await memoryOf("Hombro")).value, "Hombro operado");

    logStep("Editar el dato a mano retira la sugerencia que hablaba de él");
    const timeInput = page.getByTestId("memory-field-value-3");
    await timeInput.fill("Por la noche");
    await timeInput.blur();
    await page.getByText("Sugerencias de Coach (", { exact: false }).waitFor({ state: "detached", timeout: 15_000 });
    assert.equal((await memoryOf("Horario")).value, "Por la noche");

    const stored = await read(SUGGESTIONS_KEY);
    assert.equal(stored.schemaVersion, 2);
    assert.deepEqual(
      Object.fromEntries(stored.suggestions.map((item) => [item.id, item.status])),
      { "s-knee": "accepted", "s-shoulder": "accepted", "s-dinner": "rejected", "s-time": "expired", "s-stale": "expired" },
    );
    assert.equal(JSON.stringify(stored).includes("salté la cena"), false, "De las resueltas no queda la frase.");
    assert.equal(providerRequests, 0, "Responder en Ajustes no debe llamar a la IA.");
    logStep("E2E completado correctamente.");
  } finally {
    await browser.close();
    await server.stop();
  }
}

await main();
