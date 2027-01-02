// Memoria del coach dañada: se avisa, no se sobrescribe y se puede recuperar.
// GYM-152 (ticket para detectar, preservar y recuperar la memoria personal corrupta).
// MEMORY_RECOVERY_E2E_URL usa un servidor ya levantado y MEMORY_RECOVERY_E2E_SCREENSHOTS
// es un directorio donde guardar capturas.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import process from "node:process";
import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const DEFAULT_PORT = 8096;
const SERVER_BOOT_TIMEOUT_MS = 120000;
const STEP_TIMEOUT_MS = 30000;
const DEVELOPMENT_NAMESPACE = "gymnasia.development";
const scopedKey = (key) => `${DEVELOPMENT_NAMESPACE}:${key}`;
const MEMORY_KEY = scopedKey("gymnasia.mobile.personal_data.v1");
const ORIGINAL_KEY = scopedKey("gymnasia.mobile.personal_data.quarantine.v1");
const STORE_KEY = scopedKey("gymnasia.mobile.local.v3");
const SUGGESTIONS_KEY = scopedKey("gymnasia.mobile.memory_suggestions.v1");
const mobileRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repoRoot = dirname(dirname(mobileRoot));
const PASSWORD = "memory recovery password";
const SECRET = "lesion-privada-e2e";

function logStep(message) {
  console.log(`[memory-recovery-e2e] ${message}`);
}

async function isReachable(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return response.ok || response.status === 404;
  } catch {
    return false;
  }
}

async function waitForUrl(url) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < SERVER_BOOT_TIMEOUT_MS) {
    if (await isReachable(url)) return;
    await sleep(500);
  }
  throw new Error(`Expo web no respondió en ${url}.`);
}

async function ensureWebServer() {
  const configuredUrl = process.env.MEMORY_RECOVERY_E2E_URL?.trim();
  if (configuredUrl) {
    await waitForUrl(configuredUrl);
    return { baseUrl: configuredUrl, stop: async () => {} };
  }

  const port = Number.parseInt(
    process.env.MEMORY_RECOVERY_E2E_PORT ?? `${DEFAULT_PORT}`,
    10,
  ) || DEFAULT_PORT;
  const baseUrl = `http://127.0.0.1:${port}`;
  logStep("Exportando el bundle web");
  const child = spawn(
    "npm",
    ["--workspace", "apps/mobile", "run", "build:web", "--", "--clear"],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        APP_ENV: "development",
        DEV_PROVIDER_MODE: "fake",
        CI: process.env.CI ?? "1",
      },
    },
  );
  child.stdout.on("data", (chunk) => {
    const output = `${chunk}`.trim();
    if (output.includes("Bundled") || output.includes("Exported")) logStep(output);
  });
  child.stderr.on("data", (chunk) => {
    const output = `${chunk}`.trim();
    if (output) console.error(`[memory-recovery-e2e][expo] ${output}`);
  });
  const [exitCode] = await once(child, "exit");
  if (exitCode !== 0) throw new Error(`expo export terminó con código ${exitCode}.`);

  const distRoot = join(mobileRoot, "dist");
  const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".ttf": "font/ttf",
    ".wav": "audio/wav",
    ".png": "image/png",
  };
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", baseUrl).pathname);
    const candidate = normalize(join(distRoot, pathname === "/" ? "index.html" : pathname));
    const filePath = candidate.startsWith(distRoot) && existsSync(candidate)
      ? candidate
      : join(distRoot, "index.html");
    response.writeHead(200, {
      "content-type": mimeTypes[extname(filePath)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    response.end(readFileSync(filePath));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    baseUrl,
    stop: async () => new Promise((resolve) => server.close(() => resolve())),
  };
}

const field = (key, value) => ({ key, description: "", value });
const backup = (data) => JSON.stringify({
  app: "gymnasia", type: "backup", schemaVersion: 1, appVersion: "1.0.0", createdAt: new Date().toISOString(),
  data: {
    store: {
      templates: [], workoutHistory: [], dietByDate: {}, dietSettings: {}, measurements: [],
      threads: [], messagesByThread: {}, keys: [],
    },
    userPrefs: {}, personalFoods: [], ...data,
  },
});

const read = (page, key) => page.evaluate((name) => localStorage.getItem(name), key);

async function openTab(page, tab) {
  await page.getByTestId("nav-tab-settings").click();
  const target = page.getByTestId(`settings-tab-${tab}`);
  await target.scrollIntoViewIfNeeded();
  await target.click();
}

async function open(browser, baseUrl, memory, logs = []) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(STEP_TIMEOUT_MS);
  page.on("console", (message) => logs.push(message.text()));
  await page.route(/^https:/, (route) => route.abort());
  // Se siembra una vez, antes de que arranque la app: al recargar debe verse lo guardado.
  await page.route(`${baseUrl}/seed`, (route) => route.fulfill({ contentType: "text/html", body: "seed" }));
  await page.goto(`${baseUrl}/seed`);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [MEMORY_KEY, memory]);
  await page.goto(baseUrl);
  await page.getByTestId("nav-tab-settings").waitFor();
  return { context, page };
}

async function exportOriginal(page) {
  const downloading = page.waitForEvent("download");
  downloading.catch(() => undefined); // Si falla un clic, ese es el error que interesa.
  await page.getByTestId("memory-export-original").click();
  await page.getByTestId("portable-password-input").fill(PASSWORD);
  await page.getByTestId("portable-password-confirm-input").fill(PASSWORD);
  await page.getByTestId("portable-password-submit").click();
  const path = await (await downloading).path();
  const directory = mkdtempSync(join(tmpdir(), "gymnasia-memory-e2e-"));
  try {
    assert.doesNotMatch(readFileSync(path).toString("utf8"), new RegExp(SECRET));
    const output = join(directory, "memory.json");
    const result = spawnSync(
      process.execPath,
      ["--import", "tsx", join(repoRoot, "scripts/decrypt-recovery.ts"), "--input", path, "--output", output, "--password-stdin"],
      { cwd: repoRoot, input: `${PASSWORD}\n`, encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(readFileSync(output, "utf8"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function importBackup(page, data) {
  await openTab(page, "data");
  const choosing = page.waitForEvent("filechooser");
  await page.getByTestId("backup-import-picker").click();
  await (await choosing).setFiles({ name: "copia.json", mimeType: "application/json", buffer: Buffer.from(backup(data)) });
}

async function screenshot(page, name) {
  const directory = process.env.MEMORY_RECOVERY_E2E_SCREENSHOTS;
  if (directory) await page.screenshot({ path: join(directory, `${name}.png`), fullPage: true });
}

async function run() {
  const server = await ensureWebServer();
  const browser = await chromium.launch({ headless: true });
  const { baseUrl } = server;
  const damaged = JSON.stringify([field("nombre", "Ana"), { key: "lesión", value: { nota: SECRET } }, field("objetivo", "fuerza")]);
  try {
    logStep("Avisa, conserva el original al reiniciar y lo exporta cifrado");
    const logs = [];
    const { context, page } = await open(browser, baseUrl, damaged, logs);
    await openTab(page, "memory");
    await page.getByTestId("memory-damaged").waitFor();
    assert.equal(await page.getByTestId("memory-add").count(), 0, "no debe poder añadirse nada");
    await screenshot(page, "1-aviso");
    await page.reload();
    await openTab(page, "memory");
    await page.getByTestId("memory-damaged").waitFor();
    await page.getByTestId("memory-retry").click();
    assert.equal(await read(page, MEMORY_KEY), damaged);
    const exported = await exportOriginal(page);
    assert.equal(exported.type, "personal-memory-recovery");
    assert.equal(exported.recovery.rawPayload, damaged);
    await page.getByTestId("portable-password-input").waitFor({ state: "detached" });

    logStep("Enseña qué se recupera, lo recupera y guarda el original");
    await page.getByTestId("memory-recover").click();
    const preview = await page.getByTestId("memory-recovery-preview").innerText();
    assert.match(preview, /nombre: Ana/);
    assert.match(preview, /objetivo: fuerza/);
    assert.match(preview, /El dato 2 /);
    assert.doesNotMatch(preview, new RegExp(SECRET));
    await screenshot(page, "2-previa");
    assert.equal(await read(page, MEMORY_KEY), damaged, "ver la previa no cambia nada");
    await page.getByTestId("memory-recover-confirm").click();
    await page.getByTestId("memory-original").waitFor();
    assert.equal(await page.getByTestId("memory-field-key-0").inputValue(), "nombre");
    assert.equal(await page.getByTestId("memory-field-key-1").inputValue(), "objetivo");
    await screenshot(page, "3-recuperada");
    await page.reload();
    await openTab(page, "memory");
    await page.getByTestId("memory-original").waitFor();
    assert.equal(JSON.parse(await read(page, ORIGINAL_KEY)).rawPayload, damaged);
    assert.equal((await exportOriginal(page)).recovery.rawPayload, damaged);
    await page.getByTestId("portable-password-input").waitFor({ state: "detached" });
    await page.getByTestId("memory-delete-original").click();
    await page.getByTestId("memory-delete-original-confirm").click();
    await page.getByTestId("memory-original").waitFor({ state: "detached" });
    assert.equal(await read(page, ORIGINAL_KEY), null);
    assert.doesNotMatch(logs.join("\n"), new RegExp(SECRET), "el contenido no debe llegar a la consola");
    await context.close();

    logStep("Empezar de cero pide confirmación y borrar todo elimina la copia");
    {
      const { context, page } = await open(browser, baseUrl, "{roto");
      await openTab(page, "memory");
      await page.getByTestId("memory-discard").click();
      await page.getByTestId("memory-recovery-cancel").click();
      assert.equal(await read(page, MEMORY_KEY), "{roto");
      assert.equal(await page.getByTestId("memory-recover").count(), 0, "no hay nada que recuperar");
      await page.getByTestId("memory-discard").click();
      await page.getByTestId("memory-discard-confirm").click();
      await page.getByTestId("memory-add").waitFor();
      assert.deepEqual(JSON.parse(await read(page, MEMORY_KEY)).fields, []);
      assert.equal(JSON.parse(await read(page, ORIGINAL_KEY)).rawPayload, "{roto");
      await openTab(page, "data");
      await page.getByTestId("data-deletion-open-all").click();
      await page.getByTestId("data-deletion-confirmation-input").fill("BORRAR");
      await page.getByTestId("data-deletion-confirm").click();
      await page.getByTestId("data-deletion-success").waitFor();
      assert.equal(await read(page, ORIGINAL_KEY), null);
      await context.close();
    }

    logStep("Una versión posterior no se toca, y borrar la actividad tampoco la toca");
    {
      const future = JSON.stringify({ schemaVersion: 99, fields: [field("nombre", "Ana")] });
      const { context, page } = await open(browser, baseUrl, future);
      await openTab(page, "memory");
      await page.getByText("Tu memoria es de una versión más reciente").waitFor();
      assert.equal(await page.getByTestId("memory-recover").count(), 0);
      await openTab(page, "data");
      await page.getByTestId("data-deletion-open-activity").click();
      await page.getByTestId("data-deletion-confirm").click();
      await page.getByText(/La memoria del coach no se puede leer y no se ha tocado/).waitFor();
      assert.equal(await read(page, MEMORY_KEY), future);
      await context.close();
    }

    logStep("Una copia con la memoria dañada se rechaza; sin memoria, se conserva la actual");
    {
      const healthy = JSON.stringify([field("nombre", "Ana")]);
      const { context, page } = await open(browser, baseUrl, healthy);
      await sleep(1500);
      const before = await read(page, STORE_KEY);
      await importBackup(page, { personalData: [field("x", "y"), null] });
      await page.getByText(/La memoria del coach de esta copia está dañada/).waitFor();
      assert.equal(await page.getByTestId("backup-import-confirm").count(), 0);
      assert.equal(await read(page, MEMORY_KEY), healthy);
      assert.equal(await read(page, STORE_KEY), before);
      const pendingQuote = "frase-de-una-sugerencia-anterior";
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SUGGESTIONS_KEY, JSON.stringify({
        schemaVersion: 1,
        cursors: {},
        suggestions: [{
          id: "s1", status: "pending", type: "add", targets: [], change: {},
          origin: { threadId: "t1", messageId: "m1", quote: pendingQuote, date: "2026-12-20" },
          createdAt: "2026-12-20T10:00:00.000Z", fingerprints: { content: "a", origin: "b" },
        }],
      })]);
      await importBackup(page, {});
      await page.getByTestId("backup-import-confirm").click();
      await page.getByText(/no incluía la memoria del coach/).waitFor();
      assert.equal(await read(page, MEMORY_KEY), healthy);
      assert.deepEqual(JSON.parse(await read(page, SUGGESTIONS_KEY)).suggestions, []);
      await context.close();
    }

    logStep("Exportar avisa de que falta la memoria; importar una copia sana sustituye la dañada tras guardar el original");
    {
      const { context, page } = await open(browser, baseUrl, damaged);
      await openTab(page, "data");
      await page.getByTestId("backup-export").click();
      await page.getByTestId("portable-password-input").fill(PASSWORD);
      await page.getByTestId("portable-password-confirm-input").fill(PASSWORD);
      await page.getByTestId("portable-password-submit").click();
      await page.getByText(/La memoria del coach NO está en la copia/).waitFor();
      await importBackup(page, { personalData: [field("nuevo", "dato")] });
      await page.getByText(/se guardará el original antes de sustituirla/).waitFor();
      await page.getByTestId("backup-import-confirm").click();
      await page.getByText(/restaurados? correctamente|Datos restaurados/).waitFor();
      assert.equal(JSON.parse(await read(page, MEMORY_KEY)).fields[0].key, "nuevo");
      assert.equal(JSON.parse(await read(page, ORIGINAL_KEY)).rawPayload, damaged);
      await context.close();
    }

    // GYM-269 (ticket para distinguir los hechos puntuales de los rasgos estables).
    logStep("Enseña el tipo, el origen y los valores anteriores, y deja cambiarlos");
    {
      const typed = JSON.stringify({
        schemaVersion: 3,
        revision: 2,
        fields: [{
          key: "Objetivo", description: "", value: "Ganar fuerza",
          recordedAt: "2026-12-12T12:00:00.000Z", origin: "coach", source: { status: "deleted" },
          history: [{ value: "Perder grasa", supersededAt: "2026-12-12T12:00:00.000Z" }],
        }],
        toolOperationReceipts: [],
      });
      const { context, page } = await open(browser, baseUrl, typed);
      await openTab(page, "memory");
      await page.getByTestId("memory-field-details-0").waitFor();
      assert.match(await page.getByTestId("memory-field-provenance-0").innerText(), /^Lo guardó el coach el 1[23] dic 2026\.$/);
      assert.match(await page.getByTestId("memory-field-source-0").innerText(), /se ha borrado/);
      assert.match(await page.getByTestId("memory-field-history-0").innerText(), /«Perder grasa», hasta el/);
      await screenshot(page, "4-tipos");

      await page.getByTestId("memory-field-kind-0-event").click();
      await page.getByTestId("memory-field-occurred-0").fill("2026-02-30");
      await page.getByTestId("memory-field-key-0").focus();
      await page.getByTestId("memory-field-detail-issue-0").waitFor();
      await page.getByTestId("memory-field-occurred-0").fill("2026-12-11");
      await page.getByTestId("memory-field-key-0").focus();
      await page.getByTestId("memory-field-detail-issue-0").waitFor({ state: "detached" });
      await page.getByTestId("memory-field-history-delete-0-0").click();
      await page.getByTestId("memory-field-history-0").waitFor({ state: "detached" });
      await screenshot(page, "5-tipos-cambiados");

      const [stored] = JSON.parse(await read(page, MEMORY_KEY)).fields;
      assert.equal(stored.kind, "event");
      assert.equal(stored.occurredOn, "2026-12-11");
      assert.equal(stored.value, "Ganar fuerza");
      assert.equal(stored.origin, "coach", "cambiar el tipo no cambia quién escribió el valor");
      assert.equal(stored.history, undefined);
      await page.reload();
      await openTab(page, "memory");
      // La fecha solo se pide en un hecho puntual: que aparezca prueba que el tipo se conservó.
      assert.equal(await page.getByTestId("memory-field-occurred-0").inputValue(), "2026-12-11");
      await context.close();
    }

    logStep("Recorrido de la memoria dañada completado");
  } catch (error) {
    const page = browser.contexts().at(-1)?.pages().at(-1);
    if (page) await screenshot(page, "fallo").catch(() => undefined);
    throw error;
  } finally {
    await browser.close();
    await server.stop();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
