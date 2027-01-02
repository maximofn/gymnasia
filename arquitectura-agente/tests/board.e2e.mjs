/**
 * E2E del tablero con Playwright, sirviendo el directorio estático tal cual se
 * despliega en Vercel. Verifica que lo que hay en board.json acaba en pantalla
 * y que en móvil nada se sale del ancho de la ventana.
 *
 *   node arquitectura-agente/tests/board.e2e.mjs
 *   BOARD_E2E_HEADLESS=0 node arquitectura-agente/tests/board.e2e.mjs
 */
import assert from "node:assert/strict";
import http from "node:http";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const board = JSON.parse(readFileSync(join(root, "data", "board.json"), "utf8"));

const PORT = Number.parseInt(process.env.BOARD_E2E_PORT ?? "8123", 10);
const HEADLESS = process.env.BOARD_E2E_HEADLESS !== "0";
const STEP_TIMEOUT_MS = 15000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function logStep(message) {
  console.log(`[board-e2e] ${message}`);
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const relative = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    let filePath = join(root, relative === "/" ? "index.html" : relative);

    try {
      if (statSync(filePath).isDirectory()) filePath = join(filePath, "index.html");
    } catch {
      res.writeHead(404).end("not found");
      return;
    }

    res.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
    createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

const tickets = board.groups.flatMap((group) => group.tickets);
const epics = board.groups.filter((group) => group.kind === "epic");
const isClosed = (ticket) => ticket.state === "done" || ticket.state === "canceled";
const finishedEpics = epics.filter((epic) => epic.tickets.length && epic.tickets.every(isClosed));

// La página pide las PRs abiertas a la API pública de GitHub. El E2E nunca sale
// a la red: responde con estas PRs inventadas o con un error.
const GITHUB_PULLS = "https://api.github.com/repos/maximofn/gymnasia/pulls**";
const DAY_MS = 86400000;
const linkedTicket = tickets[0].id;
const fakePulls = [
  {
    number: 901,
    title: "feat(board): PR reciente sin revisión",
    html_url: "https://github.com/maximofn/gymnasia/pull/901",
    user: { login: "maximofn", type: "User" },
    draft: true,
    created_at: new Date(Date.now() - 2 * DAY_MS).toISOString(),
    requested_reviewers: [],
    requested_teams: [],
    head: { ref: `feat/${linkedTicket.toLowerCase()}-algo` },
  },
  {
    number: 363,
    title: "chore(deps): bump ip-address from 10.7.0 to 10.7.6",
    html_url: "https://github.com/maximofn/gymnasia/pull/363",
    user: { login: "dependabot[bot]", type: "Bot" },
    draft: false,
    created_at: new Date(Date.now() - 52 * DAY_MS).toISOString(),
    requested_reviewers: [{ login: "maximofn" }],
    requested_teams: [],
    head: { ref: "dependabot/npm_and_yarn/ip-address-10.7.6" },
  },
  {
    number: 594,
    title: "chore(deps): bump qs from 6.16.0 to 6.17.2",
    html_url: "https://github.com/maximofn/gymnasia/pull/594",
    user: { login: "dependabot[bot]", type: "Bot" },
    draft: false,
    created_at: new Date(Date.now() - 2 * DAY_MS).toISOString(),
    requested_reviewers: [{ login: "maximofn" }],
    requested_teams: [],
    head: { ref: "dependabot/npm_and_yarn/qs-6.17.2" },
  },
];

async function run() {
  const server = await startServer();
  const baseUrl = `http://127.0.0.1:${PORT}`;
  logStep(`Serving ${root} on ${baseUrl}`);

  const browser = await chromium.launch({ headless: HEADLESS });
  const failures = [];

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") failures.push(`console.error: ${msg.text()}`);
    });

    await page.route(GITHUB_PULLS, (route) => {
      const url = route.request().url();
      if (url.includes("/pulls/901/comments")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify([
            { id: 1, user: { login: "coderabbitai[bot]" } },
            { id: 2, user: { login: "coderabbitai[bot]" } },
          ]),
        });
      }
      if (url.includes("/pulls/594/reviews")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify([{ id: 10, user: { login: "coderabbitai[bot]" }, state: "COMMENTED" }]),
        });
      }
      if (url.includes("/comments") || url.includes("/reviews")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify([]),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(fakePulls),
      });
    });

    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("body[data-ready='true']", { timeout: STEP_TIMEOUT_MS });
    logStep("Tablero cargado");

    // --- Pull requests abiertas (GitHub, interceptado) ----------------------
    await page.waitForSelector("#pulls[data-status='ok']", { timeout: STEP_TIMEOUT_MS });
    assert.deepEqual(
      await page.locator("#pulls .pulls-group-title").allInnerTexts(),
      ["Piden revisión · 2", "Sin revisión pedida · 1"],
      "las PRs no se agrupan por revisión pedida",
    );
    assert.deepEqual(
      await page.locator("#pulls .pulls-group").first().locator(".pull-number").allInnerTexts(),
      ["#363", "#594"],
      "las PRs que piden revisión no van de la más antigua a la más reciente",
    );
    assert.equal(
      await page.locator("#pulls .pull.is-stale").getAttribute("data-number"),
      "363",
      "la PR de más de 30 días no se marca como olvidada",
    );
    assert.match(
      await page.locator("#pulls .pulls-count").innerText(),
      /^3 abiertas · 2 piden revisión · 1 con más de 30 días$/,
    );
    assert.equal(
      await page.locator("#pulls .pull[data-number='901'] .pull-ticket").innerText(),
      linkedTicket,
      "la PR no enlaza el ticket que nombra su rama",
    );
    assert.equal(
      await page.locator("#pulls .pull[data-number='363'] .pull-title").getAttribute("href"),
      "https://github.com/maximofn/gymnasia/pull/363",
    );

    // Plegar se recuerda al recargar, como el orden recomendado.
    await page.click("#pulls .pulls-head");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#pulls[data-status='ok'].is-collapsed", { timeout: STEP_TIMEOUT_MS });
    assert.equal(await page.locator("#pulls .pulls-body").isVisible(), false, "el plegado no se recuerda");
    await page.click("#pulls .pulls-head");
    await page.waitForSelector("#pulls:not(.is-collapsed)", { timeout: STEP_TIMEOUT_MS });
    logStep("Pull requests abiertas renderizadas");

    // --- Alertas de seguridad y revisión (CodeQL y CodeRabbit) -------------
    await page.waitForSelector("#security[data-codeql-status='ok'][data-coderabbit-status='ok']", {
      timeout: STEP_TIMEOUT_MS,
    });
    assert.equal(
      await page.locator("#security .security-card[data-source='codeql']").count(),
      1,
      "falta la tarjeta de CodeQL",
    );
    assert.match(
      await page.locator("#security .security-card[data-source='coderabbit']").innerText(),
      /2 avisos en 1 PR/,
      "CodeRabbit no refleja los avisos simulados en #security",
    );
    assert.equal(
      await page.locator("#pulls .pull[data-number='901'] .pull-coderabbit").innerText(),
      "CodeRabbit: 2 avisos",
      "la PR #901 no muestra la etiqueta de avisos de CodeRabbit",
    );
    assert.equal(
      await page.locator("#pulls .pull[data-number='594'] .pull-coderabbit").innerText(),
      "CodeRabbit: OK",
      "la PR #594 no muestra la etiqueta OK de CodeRabbit",
    );
    await page.click("#security .security-head");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#security[data-codeql-status='ok'].is-collapsed", {
      timeout: STEP_TIMEOUT_MS,
    });
    assert.equal(
      await page.locator("#security .security-body").isVisible(),
      false,
      "el plegado de alertas no se recuerda",
    );
    await page.click("#security .security-head");
    await page.waitForSelector("#security:not(.is-collapsed)", { timeout: STEP_TIMEOUT_MS });
    logStep("Alertas de CodeQL y CodeRabbit renderizadas");

    // --- Vista de épicas: todo el JSON debe estar en pantalla ---------------
    const epicCards = await page.locator("#view-epics > .epic").count();
    assert.equal(epicCards, board.groups.length, "faltan grupos en la vista de épicas");

    const renderedIds = await page.locator("#view-epics .ticket .ticket-id").allInnerTexts();
    for (const ticket of tickets) {
      assert.ok(renderedIds.includes(ticket.id), `${ticket.id} no aparece en la vista de épicas`);
    }
    assert.equal(renderedIds.length, tickets.length, "hay tickets repetidos o de más");
    logStep(`${tickets.length} tickets y ${board.groups.length} grupos renderizados`);

    for (const epic of epics) {
      const heading = page.locator(".epic-title", { hasText: epic.title });
      assert.equal(await heading.count(), 1, `no se ve el título de la épica ${epic.id}`);
    }

    // --- Orden de trabajo dentro de las épicas que lo declaran --------------
    for (const epic of epics.filter((e) => e.order?.length)) {
      const card = page
        .locator("#view-epics > .epic")
        .filter({ has: page.locator(".epic-title-row .ticket-id", { hasText: new RegExp(`^${epic.id}$`) }) });
      assert.equal(
        await card.locator(".epic-order .roadmap-step").count(),
        epic.order.length,
        `${epic.id}: el orden de trabajo no muestra todos sus pasos`,
      );
      assert.deepEqual(
        await card.locator(".epic-order .roadmap-ticket-id").allInnerTexts(),
        epic.order.flatMap((step) => step.tickets),
        `${epic.id}: los tickets del orden de trabajo no coinciden con el JSON`,
      );
    }
    logStep("Orden de trabajo de las épicas renderizado");

    const progressText = await page.locator(".epic .progress-text").first().innerText();
    assert.match(progressText, /^\d+\/\d+ · \d+%$/, "la barra de progreso no muestra el ratio");

    const renderedBaselines = await page.locator("#view-epics .ticket").evaluateAll((rows) =>
      rows.map((row) => ({
        id: row.querySelector(".ticket-id")?.textContent,
        hasBaseline: Boolean(row.querySelector(".baseline")),
      })),
    );
    for (const ticket of tickets) {
      const rendered = renderedBaselines.find((row) => row.id === ticket.id);
      const isClosed = ticket.state === "done" || ticket.state === "canceled";
      assert.equal(
        rendered?.hasBaseline,
        Boolean(ticket.baseline) && !isClosed,
        `${ticket.id} muestra incorrectamente su estado de partida`,
      );
    }
    logStep("Estados de partida ocultos en tickets cerrados");

    // --- Orden recomendado --------------------------------------------------
    // Es lo primero de la página, así que va antes que las pestañas en el DOM y
    // solo enseña lo que queda por hacer.
    const closed = new Set(
      tickets.filter((t) => t.state === "done" || t.state === "canceled").map((t) => t.id),
    );
    const expectedPhases = board.recommendedOrder.filter((phase) =>
      phase.tickets.some((id) => !closed.has(id)),
    );

    assert.equal(
      await page.locator(".roadmap").isVisible(),
      true,
      "el orden recomendado no se muestra",
    );
    assert.equal(
      await page.locator(".roadmap .roadmap-phase").count(),
      expectedPhases.length,
      "el número de fases visibles no cuadra con lo pendiente",
    );

    const roadmapIds = await page.locator(".roadmap .roadmap-ticket-id").allInnerTexts();
    const closedShown = roadmapIds.filter((id) => closed.has(id));
    assert.deepEqual(closedShown, [], `el orden muestra tickets ya cerrados: ${closedShown}`);

    assert.deepEqual(
      roadmapIds,
      expectedPhases.flatMap((phase) => phase.tickets.filter((id) => !closed.has(id))),
      "el orden de los tickets en pantalla no coincide con board.json",
    );

    // La numeración es la de las fases visibles: sin huecos aunque se cierre una entera.
    assert.deepEqual(
      await page.locator(".roadmap .roadmap-step").allInnerTexts(),
      expectedPhases.map((_, i) => String(i + 1)),
      "la numeración de fases tiene huecos",
    );

    // Debe ir por delante de las pestañas en el orden del documento.
    assert.equal(
      await page.evaluate(() => {
        const roadmap = document.querySelector(".roadmap");
        const tabs = document.querySelector(".tabs");
        return Boolean(
          roadmap.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING,
        );
      }),
      true,
      "el orden recomendado debe ir antes que las pestañas",
    );
    logStep(`Orden recomendado: ${expectedPhases.length} fases, ${roadmapIds.length} tickets`);

    // --- Plegado del orden recomendado --------------------------------------
    assert.equal(
      await page.locator(".roadmap .toggle-caret").getAttribute("aria-expanded"),
      "true",
      "el orden recomendado debe nacer desplegado",
    );

    await page.click(".roadmap .roadmap-head");
    await page.locator(".roadmap .roadmap-phases").waitFor({ state: "hidden", timeout: STEP_TIMEOUT_MS });
    assert.equal(
      await page.locator(".roadmap .toggle-caret").getAttribute("aria-expanded"),
      "false",
      "el aria-expanded del orden recomendado no se actualiza",
    );
    // Plegado sigue informando de cuánto queda.
    assert.match(
      await page.locator(".roadmap-count").innerText(),
      /^\d+ fases · \d+ pendientes$/,
      "el recuento debe seguir visible al plegar",
    );

    // La preferencia sobrevive a una recarga: es un bloque fijo de la cabecera.
    await page.reload();
    await page.waitForSelector("body[data-ready=true]", { timeout: STEP_TIMEOUT_MS });
    assert.equal(
      await page.locator(".roadmap .roadmap-phases").isVisible(),
      false,
      "el orden recomendado se despliega solo al recargar",
    );

    await page.click(".roadmap .roadmap-head");
    await page.locator(".roadmap .roadmap-phases").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
    await page.reload();
    await page.waitForSelector("body[data-ready=true]", { timeout: STEP_TIMEOUT_MS });
    assert.equal(
      await page.locator(".roadmap .roadmap-phases").isVisible(),
      true,
      "al desplegar y recargar debe seguir desplegado",
    );
    logStep("Plegado del orden recomendado ok (persiste entre recargas)");

    // --- Solo el nombre del ticket lleva a Linear ---------------------------
    const firstTicketId = renderedIds[0];
    const href = await page
      .locator("#view-epics .ticket a.ticket-title")
      .first()
      .getAttribute("href");
    assert.equal(href, `${board.meta.linearBase}${firstTicketId}`, "enlace a Linear incorrecto");
    assert.equal(
      await page.locator("#view-epics .ticket .ticket-id a").count(),
      0,
      "el identifier no debe ser un enlace: solo el nombre lleva a Linear",
    );

    // --- Plegado de tickets -------------------------------------------------
    // Las épicas terminadas nacen plegadas: se trabaja sobre la primera abierta.
    const openTickets = "#view-epics > .epic:not(.is-collapsed) .ticket";
    const firstTicket = page.locator(openTickets).first();
    assert.equal(
      await firstTicket.locator(".ticket-detail").isVisible(),
      false,
      "los tickets deben nacer plegados",
    );
    await firstTicket.locator(".ticket-id").click();
    await firstTicket.locator(".ticket-detail").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
    assert.equal(
      await firstTicket.locator(".toggle-caret").getAttribute("aria-expanded"),
      "true",
      "el aria-expanded del ticket no se actualiza",
    );
    await firstTicket.locator(".ticket-id").click();
    await firstTicket.locator(".ticket-detail").waitFor({ state: "hidden", timeout: STEP_TIMEOUT_MS });

    // Y el estado de plegado sobrevive a un re-render por filtro.
    await firstTicket.locator(".ticket-id").click();
    await firstTicket.locator(".ticket-detail").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
    await page.fill("#search", "GYM");
    await page.fill("#search", "");
    assert.equal(
      await page.locator(openTickets).first().locator(".ticket-detail").isVisible(),
      true,
      "el ticket expandido se pliega solo al filtrar",
    );
    await page.locator(openTickets).first().locator(".ticket-id").click();

    // --- Plegado de épicas --------------------------------------------------
    const collapsedAtLoad = await page
      .locator("#view-epics > .epic.is-collapsed .epic-title-row .ticket-id")
      .allInnerTexts();
    assert.deepEqual(
      collapsedAtLoad.sort(),
      finishedEpics.map((epic) => epic.id).sort(),
      "solo las épicas con todos sus tickets cerrados deben nacer plegadas",
    );
    if (finishedEpics.length) {
      // Se ancla por id: un selector con .is-collapsed cambiaría de épica al desplegarla.
      const finished = page
        .locator("#view-epics > .epic")
        .filter({ has: page.locator(".epic-title-row .ticket-id", { hasText: finishedEpics[0].id }) });
      await finished.locator(".epic-title-row .epic-kind").click();
      await finished.locator(".ticket-list").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
      await finished.locator(".epic-title-row .epic-kind").click();
      await finished.locator(".ticket-list").waitFor({ state: "hidden", timeout: STEP_TIMEOUT_MS });
    }

    // Por posición: un selector con :not(.is-collapsed) cambiaría de épica al plegarla.
    const firstOpenIndex = board.groups.findIndex((group) => !finishedEpics.includes(group));
    const firstEpic = page.locator("#view-epics > .epic").nth(firstOpenIndex);
    assert.equal(
      await firstEpic.locator(".ticket-list").isVisible(),
      true,
      "las épicas con trabajo abierto deben nacer abiertas",
    );
    await firstEpic.locator(".epic-title-row .epic-kind").click();
    await firstEpic.locator(".ticket-list").waitFor({ state: "hidden", timeout: STEP_TIMEOUT_MS });
    await firstEpic.locator(".epic-title-row .epic-kind").click();
    await firstEpic.locator(".ticket-list").waitFor({ state: "visible", timeout: STEP_TIMEOUT_MS });
    logStep("Plegado de tickets y épicas ok");

    // --- Filtro de búsqueda -------------------------------------------------
    await page.fill("#search", "tool_choice");
    await page.waitForFunction(
      () => document.querySelectorAll("#view-epics .ticket").length === 1,
      null,
      { timeout: STEP_TIMEOUT_MS },
    );
    assert.equal(
      await page.locator("#view-epics .ticket .ticket-id").innerText(),
      "GYM-44",
      "la búsqueda no filtra por título ni resumen",
    );
    await page.fill("#search", "");
    await page.waitForFunction(
      (expected) => document.querySelectorAll("#view-epics .ticket").length === expected,
      tickets.length,
      { timeout: STEP_TIMEOUT_MS },
    );
    logStep("Filtro de búsqueda ok");

    // --- Vista por estado ---------------------------------------------------
    await page.click(".tab-btn[data-view='states']");
    await page.waitForSelector("#view-states.active", { timeout: STEP_TIMEOUT_MS });
    const columns = await page.locator(".column").count();
    assert.equal(columns, board.states.length, "faltan columnas de estado");
    const cards = await page.locator(".card").count();
    assert.equal(cards, tickets.length, "la vista por estado no muestra todos los tickets");
    logStep(`${columns} columnas y ${cards} tarjetas`);

    // --- Vista de dependencias ----------------------------------------------
    await page.click(".tab-btn[data-view='deps']");
    await page.waitForSelector("#view-deps.active", { timeout: STEP_TIMEOUT_MS });

    const graphNodes = await page.locator("#graph .gnode").count();
    assert.ok(graphNodes > 0, "el grafo de dependencias está vacío");
    const graphEdges = await page.locator("#graph .gedge").count();
    assert.ok(graphEdges > 0, "el grafo no tiene aristas");

    const declaredEdges = [...board.groups, ...tickets].reduce(
      (total, node) => total + (node.dependsOn?.length ?? 0),
      0,
    );
    assert.equal(graphEdges, declaredEdges, "las aristas no cuadran con las dependencias del JSON");

    assert.ok(
      (await page.locator(".blocker-row").count()) > 0,
      "no se lista ningún bloqueante",
    );

    // Seleccionar un nodo aísla sus dependencias.
    await page.click("#graph .gnode[data-id='GYM-34']");
    await page.waitForSelector("#graph.has-selection", { timeout: STEP_TIMEOUT_MS });
    assert.ok(
      (await page.locator("#graph .gedge.on").count()) > 0,
      "seleccionar un nodo no resalta sus aristas",
    );
    await page.click("#graph .gnode[data-id='GYM-34']");

    // Las relaciones no bloqueantes añaden aristas, no las quitan.
    await page.check("#show-related");
    const withRelated = await page.locator("#graph .gedge").count();
    assert.ok(withRelated > graphEdges, "el toggle de relaciones no añade aristas");
    await page.uncheck("#show-related");
    logStep(`Grafo: ${graphNodes} nodos, ${graphEdges} aristas de bloqueo`);

    // --- Responsive: nada se sale del ancho en móvil ------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    for (const view of ["epics", "states", "deps"]) {
      await page.click(`.tab-btn[data-view='${view}']`);
      await page.waitForSelector(`#view-${view}.active`, { timeout: STEP_TIMEOUT_MS });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(overflow <= 1, `la vista "${view}" desborda ${overflow}px en móvil`);
    }
    logStep("Responsive 390x844 ok");

    // --- Si GitHub falla, el tablero sigue entero ---------------------------
    // Página aparte y sin escuchar la consola: el navegador anota por su cuenta
    // el 403 como error de carga, y aquí es justo lo que se provoca.
    const offline = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    offline.on("pageerror", (error) => failures.push(`pageerror (GitHub caído): ${error.message}`));
    await offline.route(GITHUB_PULLS, (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ message: "API rate limit exceeded" }),
      }),
    );
    await offline.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await offline.waitForSelector("body[data-ready='true']", { timeout: STEP_TIMEOUT_MS });
    await offline.waitForSelector("#pulls[data-status='error']", { timeout: STEP_TIMEOUT_MS });
    assert.match(await offline.locator("#pulls .pulls-note").innerText(), /HTTP 403/);
    assert.equal(
      await offline.locator("#view-epics .ticket").count(),
      tickets.length,
      "un fallo de GitHub no debe tocar los tickets",
    );
    await offline.close();
    logStep("GitHub caído: aviso visible y tablero intacto");

    if (failures.length) {
      throw new Error(`Errores en la página:\n  ${failures.join("\n  ")}`);
    }

    logStep("PASS");
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((error) => {
  console.error(`[board-e2e] FAIL: ${error.message}`);
  process.exitCode = 1;
});
