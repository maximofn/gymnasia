/**
 * Ejecuta las evals de memoria de Coach con proveedores reales (GYM-286).
 *
 *   npm run eval:memory -- --label linea-base
 *   npm run eval:memory -- --providers openai --configurations current --repetitions 1 --cases saludo-coste
 *
 * Lee las claves del `.env` de la raíz y nunca las escribe en ningún sitio. El
 * informe va a `evals/memory/results/`. Con `--record <dir>` guarda además las
 * respuestas de cada ejecución, para reproducirlas después sin red.
 *
 * No forma parte del CI: cuesta dinero y depende de servicios externos.
 */
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { loadEvalCases, type EvalCase } from "./caseFormat";
import { emptyCassette, rateLimitRetryingFetch, recordingFetch } from "./cassette";
import { loadExerciseCatalog, nativeFetch, runCase, type EvalProvider } from "./coachRunner";
import {
  DEFAULT_CONFIGURATIONS,
  MEMORY_CONFIGURATIONS,
  setupConfiguration,
  type ConfigurationSetup,
  type MemoryConfiguration,
} from "./configurations";
import { gradeCase } from "./grader";
import { buildReport, renderReportMarkdown, type ReportRun } from "./report";

const REPO_ROOT = new URL("../../../../", import.meta.url).pathname;

export const DEFAULT_MODELS: Record<EvalProvider, string> = {
  openai: "gpt-6-luna",
  anthropic: "claude-haiku-5-5",
  google: "gemini-4-hydrogen",
};

const KEY_VARIABLES: Record<EvalProvider, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_API_KEY",
};

const PROVIDERS = Object.keys(DEFAULT_MODELS) as EvalProvider[];

function listOption<T extends string>(raw: string | undefined, allowed: readonly T[], name: string): T[] {
  if (!raw) return [...allowed];
  const values = raw.split(",").map((value) => value.trim()).filter(Boolean);
  for (const value of values) {
    if (!allowed.includes(value as T)) {
      throw new Error(`--${name}: «${value}» no es válido. Opciones: ${allowed.join(", ")}`);
    }
  }
  return values as T[];
}

/** Lee el `.env` sin imprimirlo: solo devuelve las variables pedidas. */
async function readKeys(providers: EvalProvider[]): Promise<Record<EvalProvider, string>> {
  const text = await readFile(join(REPO_ROOT, ".env"), "utf8").catch(() => "");
  const values = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    values.set(match[1], match[2].replace(/^(['"])(.*)\1$/, "$2"));
  }
  const keys = {} as Record<EvalProvider, string>;
  for (const provider of providers) {
    const variable = KEY_VARIABLES[provider];
    const value = process.env[variable] ?? values.get(variable);
    if (!value) throw new Error(`Falta ${variable} en el entorno o en el .env de la raíz.`);
    keys[provider] = value;
  }
  return keys;
}

function gitState(): { commit: string; dirty: boolean } {
  const run = (args: string[]) => execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  try {
    return { commit: run(["rev-parse", "HEAD"]), dirty: run(["status", "--porcelain", "--", "apps", "prompts", "evals"]) !== "" };
  } catch {
    return { commit: "desconocido", dirty: true };
  }
}

/** Ejecuta las tareas con un máximo de `limit` a la vez, conservando el orden. */
async function pool<T>(tasks: Array<() => Promise<T>>, limit: number): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (next < tasks.length) {
      const index = next++;
      results[index] = await tasks[index]();
    }
  });
  await Promise.all(workers);
  return results;
}

function timestampForFile(date: Date): string {
  return date.toISOString().slice(0, 16).replace(":", "");
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      providers: { type: "string" },
      configurations: { type: "string" },
      repetitions: { type: "string", default: "3" },
      cases: { type: "string" },
      label: { type: "string", default: "ronda" },
      concurrency: { type: "string", default: "4" },
      "google-concurrency": { type: "string", default: "1" },
      "cases-dir": { type: "string", default: join(REPO_ROOT, "evals/memory/cases") },
      out: { type: "string", default: join(REPO_ROOT, "evals/memory/results") },
      record: { type: "string" },
      "openai-model": { type: "string" },
      "anthropic-model": { type: "string" },
      "google-model": { type: "string" },
    },
  });

  const label = values.label ?? "ronda";
  const casesDir = values["cases-dir"] ?? join(REPO_ROOT, "evals/memory/cases");
  const outDir = values.out ?? join(REPO_ROOT, "evals/memory/results");
  const providers = listOption(values.providers, PROVIDERS, "providers");
  const configurations = listOption(values.configurations ?? DEFAULT_CONFIGURATIONS.join(","), MEMORY_CONFIGURATIONS, "configurations");
  const repetitions = Number(values.repetitions);
  const concurrency = Number(values.concurrency);
  if (!Number.isInteger(repetitions) || repetitions < 1) throw new Error("--repetitions debe ser un entero positivo.");
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("--concurrency debe ser un entero positivo.");
  // La clave de Google está en el plan gratuito (5 peticiones por minuto): en
  // paralelo solo acumularía esperas.
  const googleConcurrency = Number(values["google-concurrency"]);
  if (!Number.isInteger(googleConcurrency) || googleConcurrency < 1) {
    throw new Error("--google-concurrency debe ser un entero positivo.");
  }
  if (!/^[a-z0-9-]+$/.test(label)) throw new Error("--label: solo minúsculas, números y guiones.");

  let cases: EvalCase[] = await loadEvalCases(casesDir);
  if (values.cases) {
    const wanted = values.cases.split(",").map((id) => id.trim());
    const missing = wanted.filter((id) => !cases.some((evalCase) => evalCase.id === id));
    if (missing.length > 0) throw new Error(`No existen los casos: ${missing.join(", ")}`);
    cases = cases.filter((evalCase) => wanted.includes(evalCase.id));
  }
  if (cases.length === 0) throw new Error("No hay casos que ejecutar.");

  const models: Record<EvalProvider, string> = {
    openai: values["openai-model"] ?? DEFAULT_MODELS.openai,
    anthropic: values["anthropic-model"] ?? DEFAULT_MODELS.anthropic,
    google: values["google-model"] ?? DEFAULT_MODELS.google,
  };
  const keys = await readKeys(providers);
  const exercises = await loadExerciseCatalog();
  const setups = new Map<MemoryConfiguration, ConfigurationSetup>(
    configurations.map((configuration) => [configuration, setupConfiguration(configuration)]),
  );

  const startedAt = new Date();
  const total = providers.length * configurations.length * cases.length * repetitions;
  let done = 0;
  const tasks: Array<() => Promise<ReportRun>> = [];
  const taskProviders: EvalProvider[] = [];
  for (const provider of providers) {
    for (const configuration of configurations) {
      for (const evalCase of cases) {
        for (let repetition = 1; repetition <= repetitions; repetition += 1) {
          taskProviders.push(provider);
          tasks.push(async () => {
            const setup = setups.get(configuration) as ConfigurationSetup;
            const cassette = emptyCassette();
            const network = rateLimitRetryingFetch(nativeFetch, {
              onWait: (ms, attempt) => console.log(
                `  ${provider} pide esperar: reintento ${attempt} en ${Math.round(ms / 1000)} s (${evalCase.id})`,
              ),
            });
            const transcript = await runCase({
              evalCase,
              setup,
              provider,
              model: models[provider],
              apiKey: keys[provider],
              fetchImpl: values.record ? recordingFetch(network, cassette) : network,
              exercises,
            });
            if (values.record) {
              const directory = join(values.record, provider, configuration);
              await mkdir(directory, { recursive: true });
              await writeFile(
                join(directory, `${evalCase.id}.r${repetition}.json`),
                `${JSON.stringify(cassette, null, 2)}\n`,
              );
            }
            const { caseId: _caseId, ...grade } = gradeCase(evalCase, transcript);
            done += 1;
            const mark = transcript.outcome !== "answered" ? "ERROR" : grade.passed ? "ok" : "falla";
            console.log(`[${done}/${total}] ${provider} ${configuration} ${evalCase.id} #${repetition}: ${mark}`);
            return {
              provider,
              model: models[provider],
              configuration,
              promptVersion: setup.promptVersion,
              caseId: evalCase.id,
              category: evalCase.category,
              repetition,
              grade,
              transcript,
            };
          });
        }
      }
    }
  }

  // Un grupo de tareas por proveedor, en paralelo entre sí: el límite de ritmo
  // de uno no frena a los demás.
  const byProvider = providers.map((provider) => tasks
    .map((task, index) => ({ task, index }))
    .filter(({ index }) => taskProviders[index] === provider));
  const runs = new Array<ReportRun>(tasks.length);
  await Promise.all(byProvider.map(async (group, position) => {
    const limit = providers[position] === "google" ? googleConcurrency : concurrency;
    const results = await pool(group.map(({ task }) => task), limit);
    group.forEach(({ index }, slot) => { runs[index] = results[slot]; });
  }));
  const report = buildReport({
    createdAt: startedAt.toISOString(),
    label,
    git: gitState(),
    repetitions,
    cases,
    runs,
  });
  await mkdir(outDir, { recursive: true });
  const base = join(outDir, `${timestampForFile(startedAt)}-${label}`);
  await writeFile(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(`${base}.md`, renderReportMarkdown(report));
  console.log(`\nInforme: ${base}.json\nResumen: ${base}.md`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
