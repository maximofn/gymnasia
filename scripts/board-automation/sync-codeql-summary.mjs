#!/usr/bin/env node
/**
 * Genera el resumen agregado de alertas abiertas de CodeQL para el espejo
 * estático (arquitectura-agente/data/codeql.json).
 *
 * Por diseño, nunca incluye títulos, descripciones, rutas de archivo, nombres
 * de reglas ni fragmentos de código: la web espejo es pública y las alertas
 * abiertas de CodeQL son privadas en GitHub.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SEVERITY_KEYS = ["critical", "high", "medium", "low", "error", "warning", "note"];

const DEFAULT_REPO = "maximofn/gymnasia";

function emptySeverities() {
  return Object.fromEntries(SEVERITY_KEYS.map((key) => [key, 0]));
}

function resolveSeverity(alert) {
  const security = alert?.rule?.security_severity_level;
  if (typeof security === "string" && SEVERITY_KEYS.includes(security.toLowerCase())) {
    return security.toLowerCase();
  }
  const level = alert?.rule?.severity;
  if (typeof level === "string" && SEVERITY_KEYS.includes(level.toLowerCase())) {
    return level.toLowerCase();
  }
  return "note";
}

export function summarizeCodeqlAlerts(
  alerts,
  { repo = DEFAULT_REPO, updatedAt = new Date().toISOString(), status = "ok" } = {},
) {
  if (!Array.isArray(alerts)) {
    throw new TypeError("alerts debe ser un array");
  }

  const bySeverity = emptySeverities();
  const toolCounts = new Map();

  for (const alert of alerts) {
    if (alert?.state && alert.state !== "open") continue;
    const sev = resolveSeverity(alert);
    bySeverity[sev] += 1;

    const toolName =
      typeof alert?.tool?.name === "string" && alert.tool.name.trim()
        ? alert.tool.name.trim()
        : "CodeQL";
    toolCounts.set(toolName, (toolCounts.get(toolName) ?? 0) + 1);
  }

  const totalOpen = Object.values(bySeverity).reduce((sum, count) => sum + count, 0);
  const byTool = Array.from(toolCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));

  return {
    schemaVersion: 1,
    status,
    updatedAt,
    alertsUrl: `https://github.com/${repo}/security/code-scanning`,
    totalOpen,
    bySeverity,
    byTool,
  };
}

function stripTimestamp(summary) {
  if (!summary || typeof summary !== "object") return null;
  const { updatedAt: _ignored, ...rest } = summary;
  return rest;
}

export function hasMeaningfulDiff(previous, next) {
  return JSON.stringify(stripTimestamp(previous)) !== JSON.stringify(stripTimestamp(next));
}

async function fetchOpenAlerts({ repo, token, apiBase = "https://api.github.com" }) {
  const alerts = [];
  let page = 1;
  while (true) {
    const url = `${apiBase}/repos/${repo}/code-scanning/alerts?state=open&per_page=100&page=${page}`;
    const response = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (response.status === 404) {
      return { status: "pending", alerts: [] };
    }
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`GitHub API HTTP ${response.status}: ${body.slice(0, 200)}`);
    }
    const batch = await response.json();
    if (!Array.isArray(batch)) {
      throw new Error("Respuesta inesperada de GitHub API");
    }
    alerts.push(...batch);
    if (batch.length < 100) break;
    page += 1;
  }
  return { status: "ok", alerts };
}

function parseArgs(argv) {
  const args = {
    repo: process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
    output: "arquitectura-agente/data/codeql.json",
    input: null,
    force: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--repo") args.repo = argv[++i];
    else if (flag === "--output") args.output = argv[++i];
    else if (flag === "--input") args.input = argv[++i];
    else if (flag === "--force") args.force = true;
    else throw new Error(`Argumento desconocido: ${flag}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let status = "ok";
  let alerts = [];

  if (args.input) {
    alerts = JSON.parse(readFileSync(args.input, "utf8"));
  } else {
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (!token) {
      throw new Error("Falta GITHUB_TOKEN o GH_TOKEN para consultar las alertas de CodeQL");
    }
    const fetched = await fetchOpenAlerts({ repo: args.repo, token });
    status = fetched.status;
    alerts = fetched.alerts;
  }

  const next = summarizeCodeqlAlerts(alerts, { repo: args.repo, status });
  const outputPath = resolve(args.output);
  let previous = null;
  if (existsSync(outputPath)) {
    try {
      previous = JSON.parse(readFileSync(outputPath, "utf8"));
    } catch {
      previous = null;
    }
  }

  if (!args.force && previous && !hasMeaningfulDiff(previous, next)) {
    console.log(`Sin cambios en el resumen de CodeQL (${next.totalOpen} abiertas).`);
    return;
  }

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Resumen de CodeQL escrito en ${args.output} (${next.totalOpen} abiertas).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
