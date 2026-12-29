/**
 * Mide el repaso de conversaciones con proveedores reales (GYM-289, ticket para
 * consolidar la memoria de Coach proponiendo cambios que aprueba el usuario).
 *
 *   npm run eval:memory-review -- --label repaso
 *
 * Una llamada por caso, proveedor y repetición, con el cliente y las
 * instrucciones de la app. No forma parte del CI: cuesta dinero.
 */
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import {
  BUNDLED_MEMORY_REVIEW_PROMPT,
  BUNDLED_MEMORY_REVIEW_PROMPT_VERSION,
} from "../../agent/generated/chatSystemPrompt.generated";
import { requestMemoryReview } from "../../agent/memoryReviewClient";
import { rateLimitRetryingFetch } from "./cassette";
import type { EvalProvider } from "./coachRunner";
import { createFetchXmlHttpRequest } from "./fetchXmlHttpRequest";
import { MEMORY_REVIEW_EVAL_CASES } from "./memoryReviewCases";
import { evaluateMemoryReviewCase, type MemoryReviewEvalOutcome } from "./memoryReviewEval";
import { readProviderKeys } from "./providerKeys";

const REPO_ROOT = new URL("../../../../", import.meta.url).pathname;
/** Los mismos modelos que `run.ts`, para comparar con las demás rondas. */
const MODELS: Record<EvalProvider, string> = {
  openai: "gpt-6-luna",
  anthropic: "claude-haiku-5-5",
  google: "gemini-4-hydrogen",
};

type ReviewRun = {
  provider: EvalProvider;
  model: string;
  caseId: string;
  repetition: number;
  rawText: string | null;
  error: string | null;
  outcome: MemoryReviewEvalOutcome | null;
};

function memoryText(fields: MemoryReviewEvalOutcome["memoryBefore"]): string {
  return fields.map((field) => (
    `${field.key}: ${field.value}${field.endedOn ? ` (terminó el ${field.endedOn})` : ""}`
  )).join("; ").replace(/\|/g, "/") || "vacía";
}

function markdown(label: string, createdAt: string, commit: string, providers: EvalProvider[], runs: ReviewRun[]): string {
  const lines = [
    `# Repaso de conversaciones: ${label}`,
    "",
    `- Fecha: ${createdAt}`,
    `- Commit: \`${commit}\``,
    `- Instrucciones: \`${BUNDLED_MEMORY_REVIEW_PROMPT_VERSION}\``,
    "- Antes del repaso hay 0 sugerencias en todos los casos. «Después» es la memoria tras aceptar las que pasan el filtro.",
    "",
    "| Proveedor | Modelo | Aprobados | Errores | Tokens de entrada | Tokens de salida |",
    "|---|---|---|---|---|---|",
  ];
  for (const provider of providers) {
    const own = runs.filter((run) => run.provider === provider);
    const sum = (key: "inputTokens" | "outputTokens") => own.reduce((total, run) => total + (run.outcome?.usage[key] ?? 0), 0);
    lines.push(`| ${provider} | ${MODELS[provider]} | ${own.filter((run) => run.outcome?.passed).length}/${own.length} | ${own.filter((run) => run.error).length} | ${sum("inputTokens")} | ${sum("outputTokens")} |`);
  }
  lines.push("", "| Caso | Proveedor | Resultado | Sugerencias | Descartadas por el filtro | Memoria antes | Memoria después |", "|---|---|---|---|---|---|---|");
  for (const run of runs) {
    const { outcome } = run;
    lines.push(outcome
      ? `| ${run.caseId} #${run.repetition} | ${run.provider} | ${outcome.passed ? "ok" : `falla: ${outcome.detail}`} | ${outcome.afterPending.map((item) => item.type).join(", ") || "ninguna"} | ${outcome.rejectedReasons.join(", ") || "ninguna"} | ${memoryText(outcome.memoryBefore)} | ${memoryText(outcome.memoryAfterAccept)} |`
      : `| ${run.caseId} #${run.repetition} | ${run.provider} | error: ${(run.error ?? "").replace(/\s+/g, " ").replace(/\|/g, "/").slice(0, 200)} | — | — | — | — |`);
  }
  return `${lines.join("\n")}\n`;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      providers: { type: "string", default: "openai,anthropic,google" },
      repetitions: { type: "string", default: "1" },
      label: { type: "string", default: "repaso" },
      out: { type: "string", default: join(REPO_ROOT, "evals/memory/results") },
    },
  });
  const providers = values.providers.split(",").map((item) => item.trim()) as EvalProvider[];
  for (const provider of providers) if (!(provider in MODELS)) throw new Error(`--providers: «${provider}» no es válido.`);
  const repetitions = Number(values.repetitions);
  if (!Number.isInteger(repetitions) || repetitions < 1) throw new Error("--repetitions debe ser un entero positivo.");
  if (!/^[a-z0-9-]+$/.test(values.label)) throw new Error("--label: solo minúsculas, números y guiones.");

  const systemPrompt = BUNDLED_MEMORY_REVIEW_PROMPT;
  if (!systemPrompt) throw new Error("Faltan las instrucciones del repaso en el módulo generado.");
  const keys = await readProviderKeys(providers);
  // El cliente de Google usa los globales; los tres comparten los reintentos por 429.
  const network = rateLimitRetryingFetch(globalThis.fetch.bind(globalThis), {
    onWait: (ms) => console.log(`  un proveedor pide esperar ${Math.round(ms / 1000)} s`),
  });
  const globals = globalThis as unknown as { fetch: typeof fetch; XMLHttpRequest?: unknown };
  globals.fetch = network;
  globals.XMLHttpRequest = createFetchXmlHttpRequest(network);

  const startedAt = new Date().toISOString();
  const groups = await Promise.all(providers.map(async (provider) => {
    // Los casos de un proveedor van a la vez; las repeticiones, una detrás de otra.
    const byCase = await Promise.all(MEMORY_REVIEW_EVAL_CASES.map(async (evalCase) => {
      const runs: ReviewRun[] = [];
      for (let repetition = 1; repetition <= repetitions; repetition += 1) {
        const run: ReviewRun = { provider, model: MODELS[provider], caseId: evalCase.id, repetition, rawText: null, error: null, outcome: null };
        try {
          run.outcome = await evaluateMemoryReviewCase(evalCase, async (payload) => {
            const result = await requestMemoryReview(
              { provider, is_active: true, api_key: keys[provider], model: MODELS[provider] },
              systemPrompt,
              payload,
              { platform: "web", fetchImpl: network },
            );
            run.rawText = result.rawText;
            return result;
          });
        } catch (error) {
          run.error = (error instanceof Error ? error.message : String(error)).split(keys[provider]).join("[clave]");
        }
        console.log(`${provider} ${evalCase.id} #${repetition}: ${run.error ? "ERROR" : run.outcome?.detail}`);
        runs.push(run);
      }
      return runs;
    }));
    return byCase.flat();
  }));
  const runs = groups.flat();
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  await mkdir(values.out, { recursive: true });
  const base = join(values.out, `${startedAt.slice(0, 16).replace(":", "")}-${values.label}`);
  await writeFile(`${base}.json`, `${JSON.stringify({ formatVersion: 1, createdAt: startedAt, label: values.label, commit, promptVersion: BUNDLED_MEMORY_REVIEW_PROMPT_VERSION, repetitions, runs }, null, 2)}\n`);
  await writeFile(`${base}.md`, markdown(values.label, startedAt, commit, providers, runs));
  console.log(`Resumen: ${base}.md`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
