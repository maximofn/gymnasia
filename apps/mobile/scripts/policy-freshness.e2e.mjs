// E2E de GYM-292 (ticket para usar las instrucciones de Coach más recientes
// cuando la web no puede descargarlas). Usa tres políticas auténticas de
// Production, con sus firmas reales y un proveedor OpenAI falso:
//
//   guardada en el navegador (secuencia 4) < integrada (9) < publicada (10)
//
//   1. Descarga bloqueada, conversación empezada: conserva la guardada.
//   2. Descarga bloqueada, conversación nueva: usa la integrada.
//   3. Descarga posible, conversación nueva: usa la publicada sin republicar la web.
//
// Necesita red para obtener los documentos públicos firmados; no usa claves.
// `POLICY_FRESHNESS_E2E_SKIP_EXPORT=1` reutiliza `dist/` de una ejecución anterior
// de esta misma prueba.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { canonicalJson, sha256Hex, utf8Bytes } from "../../../scripts/policy-promotion/signing.mjs";

const mobileRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const repositoryRoot = dirname(dirname(mobileRoot));
const snapshotPath = join(mobileRoot, "agent/generated/signedPolicySnapshot.generated.ts");
const port = 8096;
const baseUrl = `http://127.0.0.1:${port}`;
const TIMEOUT = 30_000;
// Production no añade prefijo a las claves.
const STORE_KEY = "gymnasia.mobile.local.v3";
const POLICY_KEY = "gymnasia.mobile.signed_policy.cache.v1";
const DEPLOYMENTS = "https://api.github.com/repos/maximofn/gymnasia/deployments";
const RAW = "https://raw.githubusercontent.com/maximofn/gymnasia";
const CORS = { "access-control-allow-origin": "*" };

const log = (message) => console.log(`[policy-freshness-e2e] ${message}`);

async function download(url) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const headers = token && url.startsWith("https://api.github.com/") ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

async function loadPolicies(sequences) {
  const deployments = JSON.parse(await download(`${DEPLOYMENTS}?environment=Production&task=gymnasia-policy&per_page=100`));
  return Promise.all(sequences.map(async (sequence) => {
    const deployment = deployments.find((item) => item.payload?.schemaVersion === 3
      && item.payload.activation.sequence === sequence);
    assert(deployment, `no se encontró la activación ${sequence} de Production`);
    const { payload } = deployment;
    const base = `${RAW}/${payload.sourceCommit}/policy/signing/current.bundle`;
    const [bundleBody, signatureBody] = await Promise.all([
      download(`${base}.json`), download(`${base}.signature.json`),
    ]);
    assert.equal(sha256Hex(utf8Bytes(bundleBody)), payload.bundleSha256);
    return {
      deployment,
      signatureBody,
      bundleUrl: `${base}.json`,
      signatureUrl: `${base}.signature.json`,
      prompt: JSON.parse(bundleBody).prompt.content,
      version: JSON.parse(bundleBody).version,
      package: {
        activationBody: canonicalJson(payload.activation),
        activationSignature: payload.activationSignature,
        bundleBody,
        bundleSignature: JSON.parse(signatureBody),
        candidate: payload.candidate,
        channel: "Production",
        deploymentId: deployment.id,
        environment: "production",
        schemaVersion: 1,
      },
    };
  }));
}

// Línea que solo aparece en las instrucciones de esa versión.
function marker(policy, others) {
  const line = policy.prompt.split("\n").map((value) => value.trim())
    .filter((value) => value.length > 40 && !others.some((other) => other.prompt.includes(value)))
    .sort((left, right) => right.length - left.length)[0];
  assert(line, `la versión ${policy.version} no tiene ninguna línea propia`);
  return JSON.stringify(line).slice(1, -1);
}

async function exportBundle(bundled) {
  if (process.env.POLICY_FRESHNESS_E2E_SKIP_EXPORT === "1" && existsSync(join(mobileRoot, "dist/index.html"))) {
    log("reutilizando dist/");
    return;
  }
  log("Exportando la web de Production con la política 9 integrada");
  const original = readFileSync(snapshotPath, "utf8");
  try {
    writeFileSync(snapshotPath, `import type { SignedPolicyPackage } from "../signedPolicy";\n\n`
      + `export const BUNDLED_SIGNED_POLICY_PACKAGE = ${JSON.stringify(bundled.package)} satisfies SignedPolicyPackage;\n`);
    const environment = { ...process.env, APP_ENV: "production", CI: process.env.CI ?? "1" };
    delete environment.DEV_PROVIDER_MODE;
    const child = spawn("npm", ["--workspace", "apps/mobile", "run", "build:web", "--", "--clear"], {
      cwd: repositoryRoot, env: environment, stdio: ["ignore", "ignore", "inherit"],
    });
    const [exitCode] = await once(child, "exit");
    assert.equal(exitCode, 0, `expo export terminó con código ${exitCode}`);
  } finally {
    writeFileSync(snapshotPath, original);
  }
}

function createStaticServer() {
  const distRoot = join(mobileRoot, "dist");
  const types = {
    ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".ttf": "font/ttf", ".png": "image/png",
  };
  return createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", baseUrl).pathname);
    const candidate = normalize(join(distRoot, pathname === "/" ? "index.html" : pathname));
    const path = candidate.startsWith(distRoot) && existsSync(candidate) ? candidate : join(distRoot, "index.html");
    response.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" });
    response.end(readFileSync(path));
  });
}

function seedStore() {
  return {
    templates: [], workoutHistory: [], dietByDate: {}, measurements: [], toolOperationReceipts: [],
    dietSettings: {
      goal: "maintain", daily_calories: "2200", macro_mode: "manual_calories",
      manual_macro_calories: { carbs: "1100", protein: "550", fat: "550" },
      protein_grams_per_kg: "2", carbs_grams_per_kg: "3", fat_grams_per_kg: "1",
    },
    threads: [{ id: "thread_e2e", title: "Coach 1" }],
    messagesByThread: { thread_e2e: [] },
    keys: [
      { provider: "openai", is_active: true, api_key: "e2e-local-fake-key", model: "gpt-5.6-luna", reasoning_effort: "low" },
      { provider: "anthropic", is_active: false, api_key: "", model: "claude-sonnet-5" },
      { provider: "google", is_active: false, api_key: "", model: "gemini-3.8-flash" },
    ],
    chatProvider: "openai",
    foodAIProvider: "openai",
  };
}

async function runScenario(browser, { name, started, downloadable, expected, cardText, policies }) {
  log(name);
  const { cached, bundled, published } = policies;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const requests = [];
  const policyDownloads = [];
  const releaseRequests = [];
  // Estado exacto observado: la mayor secuencia ya era la 9 y la activa, la de agosto.
  const staleCache = {
    schemaVersion: 2, environment: "production", channel: "Production",
    highestSequence: 9, highestActivationId: JSON.parse(bundled.package.activationBody).id,
    active: cached.package, previous: null, pending: null,
    activeSince: "2026-08-27T08:00:00.000Z", lastCheckedAt: null,
    lastCheckOutcome: "offline", lastFailureCode: "network-or-resolution",
  };
  const ask = async (text, answers) => {
    await page.locator('[data-testid="chat-input"]').fill(text);
    await page.locator('[data-testid="chat-send"]').click({ timeout: TIMEOUT });
    await page.locator('[data-testid^="chat-message-assistant-"]').filter({ hasText: "Soy Gymnasia Coach" })
      .nth(answers - 1).waitFor({ state: "visible", timeout: TIMEOUT });
  };
  try {
    await page.addInitScript(({ storeKey, policyKey, store, policy }) => {
      if (sessionStorage.getItem("policy-freshness-seeded")) return;
      localStorage.clear();
      localStorage.setItem(storeKey, JSON.stringify(store));
      localStorage.setItem(policyKey, JSON.stringify(policy));
      sessionStorage.setItem("policy-freshness-seeded", "1");
    }, {
      storeKey: STORE_KEY,
      policyKey: POLICY_KEY,
      store: seedStore(),
      policy: staleCache,
    });
    // Nada sale a Internet: cualquier destino no previsto se corta.
    await page.route("**/*", (route) => (
      route.request().url().startsWith(baseUrl) ? route.continue() : route.abort()
    ));
    await page.route("https://raw.githubusercontent.com/**", (route) => {
      const url = route.request().url();
      if (!url.includes("/policy/signing/")) {
        return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: "[]" });
      }
      policyDownloads.push(url);
      if (!downloadable) return route.abort();
      const body = { [published.bundleUrl]: published.package.bundleBody, [published.signatureUrl]: published.signatureBody }[url];
      return route.fulfill(body
        ? { status: 200, headers: CORS, contentType: "text/plain; charset=utf-8", body }
        : { status: 404, headers: CORS, body: "" });
    });
    await page.route("https://github.com/**", (route) => {
      releaseRequests.push(route.request().url());
      return route.abort();
    });
    await page.route(`${DEPLOYMENTS}**`, (route) => route.fulfill({
      status: 200, headers: CORS, contentType: "application/json",
      body: JSON.stringify(route.request().url().includes("/statuses") ? [{ state: "success" }] : [published.deployment]),
    }));
    await page.route("https://api.openai.com/v1/responses*", (route) => {
      if (route.request().method() === "POST") requests.push(route.request().postData() ?? "");
      return route.fulfill({
        status: 200,
        headers: { ...CORS, "access-control-allow-headers": "*", "content-type": "text/event-stream; charset=utf-8" },
        body: readFileSync(join(mobileRoot, "agent/__fixtures__/raw/openai-identity.sse"), "utf8"),
      });
    });

    await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: TIMEOUT });
    await page.locator('[data-testid="nav-tab-chat"]').click({ timeout: TIMEOUT });
    const greetings = await page.locator('[data-testid^="chat-message-assistant-"]')
      .filter({ hasText: "Soy Gymnasia Coach" }).count();
    await ask("¿Quién eres?", greetings + 1);
    if (started) {
      // Coach abre siempre una conversación nueva al arrancar. Para probar una ya
      // empezada se repone la copia antigua y se envía un segundo mensaje.
      await page.evaluate(({ key, policy }) => localStorage.setItem(key, JSON.stringify(policy)),
        { key: POLICY_KEY, policy: staleCache });
      requests.length = 0;
      await ask("¿Y qué sabes hacer?", greetings + 2);
    }

    const all = [cached, bundled, published];
    assert(requests.length > 0, "el proveedor no recibió ninguna petición");
    for (const policy of all) {
      const own = marker(policy, all.filter((other) => other !== policy));
      assert.equal(requests[0].includes(own), policy === expected,
        `la petición ${policy === expected ? "no lleva" : "lleva"} las instrucciones ${policy.version}`);
    }
    const stored = JSON.parse(await page.evaluate((key) => localStorage.getItem(key), POLICY_KEY));
    assert.equal(stored.active.candidate, expected.package.candidate);
    if (expected !== cached) assert.equal(stored.previous.candidate, cached.package.candidate);
    assert(policyDownloads.length > 0, "la web no intentó descargar del commit firmado");
    assert(policyDownloads.every((url) => [published.bundleUrl, published.signatureUrl].includes(url)));
    assert.deepEqual(releaseRequests, [], "la web no debe pedir ficheros a GitHub Releases");

    await page.locator('[data-testid="nav-tab-settings"]').click({ timeout: TIMEOUT });
    await page.getByText("Trazas", { exact: true }).first().click({ timeout: TIMEOUT });
    const card = page.locator('[data-testid="policy-status-card"]');
    await card.scrollIntoViewIfNeeded({ timeout: TIMEOUT });
    const text = (await card.innerText()).toLowerCase();
    for (const value of cardText) assert(text.includes(value.toLowerCase()), `Ajustes debe decir «${value}»:\n${text}`);
    if (downloadable) assert.equal(await page.locator('[data-testid="policy-degraded-status"]').count(), 0);
    await card.screenshot({ path: `/tmp/policy-freshness-${started ? "turn" : downloadable ? "download" : "bundled"}.png` });
  } catch (error) {
    await page.screenshot({ path: "/tmp/policy-freshness-failure.png", fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}

const [cached, bundled, published] = await loadPolicies([4, 9, 10]);
const policies = { cached, bundled, published };
await exportBundle(bundled);
const server = createStaticServer();
server.listen(port, "127.0.0.1");
await once(server, "listening");
const browser = await chromium.launch({ headless: process.env.AGENT_E2E_HEADLESS !== "0" });
try {
  const failed = "no se pudieron descargar sus instrucciones";
  await runScenario(browser, {
    name: "1. Sin descarga, la conversación empezada conserva sus instrucciones",
    started: true, downloadable: false, expected: cached, policies,
    cardText: ["Actualización pendiente", cached.version, failed],
  });
  await runScenario(browser, {
    name: "2. Sin descarga, la conversación nueva usa las integradas",
    started: false, downloadable: false, expected: bundled, policies,
    cardText: [bundled.version, failed],
  });
  await runScenario(browser, {
    name: "3. Con descarga, la conversación nueva usa las publicadas",
    started: false, downloadable: true, expected: published, policies,
    cardText: ["Política verificada", published.version],
  });
  log("completed successfully");
} finally {
  await browser.close();
  server.close();
}
