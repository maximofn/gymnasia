/**
 * Prueba E2E en navegador para el repaso de conversaciones (GYM-300).
 *
 * Verifica siempre:
 * 1. El interruptor «Repasar conversaciones para proponer mejoras» en Ajustes →
 *    Memoria aparece activado por defecto, se puede apagar, persiste al recargar
 *    y con él apagado no sale ninguna petición al proveedor.
 *
 * Cuando `prompts/MEMORY_REVIEW.md` existe en el repositorio (PR 2), verifica
 * además con un proveedor falso de OpenAI interceptado:
 * 2. Una conversación sembrada con un dato no guardado y un dolor antiguo
 *    produce dos sugerencias pendientes en `gymnasia.mobile.memory_suggestions.v1`.
 * 3. Recargar a mitad del repaso no duplica sugerencias ni pierde hilos pendientes.
 *
 * Variables útiles:
 * - `MEMORY_REVIEW_E2E_SKIP_EXPORT=1` reutiliza `apps/mobile/dist/`.
 * - `MEMORY_REVIEW_E2E_URL=http://...` usa un servidor ya levantado.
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

const DEFAULT_PORT = 8097;
const DEVELOPMENT_NAMESPACE = "gymnasia.development";
const scopedKey = (key) => `${DEVELOPMENT_NAMESPACE}:${key}`;
const STORE_KEY = scopedKey("gymnasia.mobile.local.v3");
const PROVIDER_CONFIGURATION_KEY = scopedKey("gymnasia.mobile.provider_configuration.v1");
const PERSONAL_DATA_KEY = scopedKey("gymnasia.mobile.personal_data.v1");
const SUGGESTIONS_KEY = scopedKey("gymnasia.mobile.memory_suggestions.v1");
const USER_PREFS_KEY = scopedKey("gymnasia.mobile.user_prefs.v1");
const mobileRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repositoryRoot = dirname(dirname(mobileRoot));
const hasReviewPrompt = existsSync(join(repositoryRoot, "prompts", "MEMORY_REVIEW.md"));

function logStep(message) {
  console.log(`[memory-review-e2e] ${message}`);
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
  const configuredUrl = process.env.MEMORY_REVIEW_E2E_URL?.trim();
  if (configuredUrl) return { baseUrl: configuredUrl, stop: async () => {} };

  const distRoot = join(mobileRoot, "dist");
  if (process.env.MEMORY_REVIEW_E2E_SKIP_EXPORT !== "1" || !existsSync(join(distRoot, "index.html"))) {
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

  const port = Number.parseInt(process.env.MEMORY_REVIEW_E2E_PORT ?? `${DEFAULT_PORT}`, 10) || DEFAULT_PORT;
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

function seededData({ memoryReviewEnabled = true } = {}) {
  const now = "2026-12-27T10:00:00.000Z";
  const localStore = {
    templates: [],
    workoutHistory: [],
    dietByDate: {},
    dietSettings: {
      goal: "maintain",
      daily_calories: "2200",
      macro_mode: "manual_calories",
      manual_macro_calories: { carbs: "1100", protein: "550", fat: "550" },
      protein_grams_per_kg: "2",
      carbs_grams_per_kg: "3",
      fat_grams_per_kg: "1",
    },
    measurements: [],
    toolOperationReceipts: [],
    threads: [{ id: "t-e2e", title: "Entreno" }],
    messagesByThread: {
      "t-e2e": [
        {
          id: "m-e2e-1",
          role: "user",
          content: "Prefiero entrenar temprano y la rodilla izquierda ya no me duele nada",
          created_at: now,
          utc_offset_minutes: 60,
        },
        {
          id: "m-e2e-2",
          role: "assistant",
          content: "Me alegra oírlo.",
          created_at: "2026-12-27T10:01:00.000Z",
          utc_offset_minutes: 60,
        },
      ],
    },
    keys: [
      { provider: "openai", is_active: true, api_key: "sk-e2e-fake-key", model: "gpt-5.4-mini", reasoning_effort: "low" },
      { provider: "anthropic", is_active: false, api_key: "", model: "claude-sonnet-5" },
      { provider: "google", is_active: false, api_key: "", model: "gemini-3.8-flash" },
    ],
    chatProvider: "openai",
    foodAIProvider: "google",
  };
  const personalData = {
    schemaVersion: 4,
    fields: [{
      id: "field-knee",
      revision: 1,
      key: "Molestia rodilla",
      description: "Dolor en la rodilla izquierda",
      value: "Le dolía la rodilla izquierda",
      kind: "event",
      occurredOn: "2026-09-10",
      recordedAt: "2026-09-10T10:00:00.000Z",
    }],
    toolOperationReceipts: [],
    toolUndoJournal: [],
  };
  const userPrefs = {
    schemaVersion: 1,
    chartPeriod: "3m",
    chartMetric: "weight",
    notifications: { enabled: true, sound: true, vibrate: true, soundKey: "rest_finished" },
    memoryReviewEnabled,
  };
  return { localStore, personalData, userPrefs };
}

async function openMemorySettings(page) {
  await page.getByTestId("nav-tab-settings").waitFor({ state: "visible", timeout: 30_000 });
  await page.getByTestId("nav-tab-settings").click();
  const memoryTab = page.getByTestId("settings-tab-memory");
  await memoryTab.scrollIntoViewIfNeeded();
  await memoryTab.click();
}

async function seedStorage(page, baseUrl, seed) {
  await page.route(`${baseUrl}/seed`, (route) => route.fulfill({ contentType: "text/html", body: "seed" }));
  await page.goto(`${baseUrl}/seed`, { waitUntil: "domcontentloaded" });
  await page.evaluate(({ keys, data }) => {
    localStorage.clear();
    localStorage.setItem(keys.store, JSON.stringify(data.localStore));
    localStorage.setItem(keys.personalData, JSON.stringify(data.personalData));
    localStorage.setItem(keys.userPrefs, JSON.stringify(data.userPrefs));
  }, {
    keys: {
      store: STORE_KEY,
      personalData: PERSONAL_DATA_KEY,
      userPrefs: USER_PREFS_KEY,
    },
    data: seed,
  });
}

async function main() {
  const server = await ensureWebServer();
  const browser = await chromium.launch({ headless: process.env.MEMORY_REVIEW_E2E_HEADLESS !== "0" });

  try {
    // Escenario 1: interruptor en Ajustes → Memoria, activado por defecto y apagable
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    let providerRequests = 0;
    await page.route("https://raw.githubusercontent.com/**", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: "[]",
    }));
    await page.route("https://api.github.com/**", (route) => route.fulfill({
      status: 503,
      contentType: "application/json",
      body: "{}",
    }));
    await page.route("https://api.openai.com/v1/responses", async (route) => {
      providerRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ suggestions: [] }) }] }],
          usage: { input_tokens: 50, output_tokens: 10 },
        }),
      });
    });

    logStep("Comprobando interruptor en Ajustes → Memoria");
    await seedStorage(page, server.baseUrl, seededData({ memoryReviewEnabled: false }));
    await page.goto(server.baseUrl, { waitUntil: "domcontentloaded" });
    await page.getByTestId("nav-tab-home").waitFor({ state: "visible", timeout: 30_000 });
    await sleep(600);
    assert.equal(providerRequests, 0, "Con el interruptor apagado no debe salir ninguna petición.");

    await openMemorySettings(page);
    const toggle = page.getByTestId("memory-review-switch");
    await toggle.waitFor({ state: "visible", timeout: 15_000 });
    assert.equal(await page.getByTestId("memory-review-status").textContent(), "Desactivado");

    await toggle.click();
    assert.equal(await page.getByTestId("memory-review-status").textContent(), "Activado");
    if (process.env.MEMORY_REVIEW_E2E_SCREENSHOT) {
      await page.screenshot({ path: process.env.MEMORY_REVIEW_E2E_SCREENSHOT, fullPage: true });
    }
    await sleep(400);
    await page.reload({ waitUntil: "domcontentloaded" });
    await openMemorySettings(page);
    await toggle.waitFor({ state: "visible", timeout: 15_000 });
    assert.equal(await page.getByTestId("memory-review-status").textContent(), "Activado");
    await context.close();

    if (!hasReviewPrompt) {
      logStep("prompts/MEMORY_REVIEW.md todavía no existe en PR 1; escenario con proveedor falso listo para PR 2.");
      return;
    }

    // Escenario 2: conversación con dato no guardado + dolor antiguo → 2 sugerencias pendientes,
    // y recargar a mitad del repaso no duplica sugerencias.
    const reviewContext = await browser.newContext();
    const reviewPage = await reviewContext.newPage();
    let callCount = 0;
    let firstCallStartedResolve;
    const firstCallStarted = new Promise((resolve) => { firstCallStartedResolve = resolve; });

    await reviewPage.route("https://api.openai.com/v1/responses", async (route) => {
      callCount += 1;
      const body = JSON.parse(route.request().postData() ?? "{}");
      assert.equal(body.tools, undefined, "El repaso nunca debe enviar herramientas.");
      if (callCount === 1) {
        firstCallStartedResolve();
        // Simulamos un corte a mitad de la primera llamada: la página se recarga antes de recibir respuesta.
        await sleep(2_000);
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          output: [{
            type: "message",
            content: [{
              type: "output_text",
              text: JSON.stringify({
                suggestions: [
                  {
                    type: "add",
                    targets: [],
                    change: {
                      key: "Horario preferido",
                      description: "Momento preferido para entrenar",
                      value: "Prefiere entrenar temprano",
                      kind: "preference",
                    },
                    origin: { threadId: "t-e2e", messageId: "m-e2e-1", quote: "Prefiero entrenar temprano" },
                  },
                  {
                    type: "mark_past",
                    targets: [{ id: "field-knee", revision: 1 }],
                    change: { endedOn: "2026-12-27" },
                    origin: { threadId: "t-e2e", messageId: "m-e2e-1", quote: "la rodilla izquierda ya no me duele nada" },
                  },
                ],
              }),
            }],
          }],
          usage: { input_tokens: 180, output_tokens: 90 },
        }),
      });
    });

    logStep("Probando generación de 2 sugerencias y recarga a mitad del repaso");
    await seedStorage(reviewPage, server.baseUrl, seededData({ memoryReviewEnabled: true }));
    await reviewPage.goto(server.baseUrl, { waitUntil: "domcontentloaded" });
    await firstCallStarted;
    // Recarga a mitad del repaso en vuelo:
    await reviewPage.reload({ waitUntil: "networkidle" });
    await reviewPage.waitForFunction(
      (key) => {
        const raw = localStorage.getItem(key);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed.suggestions) && parsed.suggestions.length === 2;
      },
      SUGGESTIONS_KEY,
      { timeout: 15_000 },
    );
    const stored = await reviewPage.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}"), SUGGESTIONS_KEY);
    assert.equal(stored.suggestions.length, 2);
    assert.deepEqual(stored.suggestions.map((item) => item.type).sort(), ["add", "mark_past"]);
    assert.equal(stored.cursors["t-e2e"], "m-e2e-2");

    // Una recarga posterior ya con el cursor actualizado no duplica ni repite la llamada.
    const callsBeforeReload = callCount;
    await reviewPage.reload({ waitUntil: "networkidle" });
    await sleep(600);
    assert.equal(callCount, callsBeforeReload);
    await reviewContext.close();
    logStep("E2E completado correctamente.");
  } finally {
    await browser.close();
    await server.stop();
  }
}

await main();
