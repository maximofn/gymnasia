/**
 * Junta los informes de `interviewComparison.ts` y compara las dos versiones
 * (GYM-380, ticket para el artículo sobre conocer al usuario antes de planificar).
 *
 *   node --import tsx apps/mobile/scripts/memory-evals/interviewReport.ts --label ronda <informe.json>...
 *
 * Vuelve a corregir cada plan con Claude, para ver si la conclusión depende de
 * quién corrige. Cuesta unos céntimos.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { rateLimitRetryingFetch } from "./cassette";
import { nativeFetch } from "./coachRunner";
import { JUDGE, mainCheckout, type Conversation, type Persona, type Verdict } from "./interviewComparison";
import { readProviderKeys } from "./providerKeys";

const ROOT = new URL("../../../../evals/interview/", import.meta.url).pathname;
const SECOND_JUDGE = "claude-haiku-5-5";

export type Version = "sin-entrevista" | "con-entrevista";
export type Scored = Conversation & { version: Version; second: Verdict[] };

/** Claude entrega a veces la lista como texto JSON. `null`: falta algún criterio o no se entiende. */
export function readVerdicts(raw: unknown, ids: string[]): Verdict[] | null {
  let list = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { return null; }
  }
  if (!Array.isArray(list)) return null;
  const verdicts = ids.map((id) => (list as Verdict[]).find((entry) => entry?.id === id));
  return verdicts.every((entry) => entry && ["met", "not_met", "unclear"].includes(entry.verdict)) ? verdicts as Verdict[] : null;
}

async function secondOpinion(network: typeof fetch, apiKey: string, persona: Persona, plan: string, attempts = 3): Promise<Verdict[]> {
  const response = await network("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: SECOND_JUDGE, max_tokens: 2048, system: JUDGE,
      messages: [{ role: "user", content: `CRITERIOS\n${persona.criteria.map(({ id, text }) => `- ${id}: ${text}`).join("\n")}\n\nPLAN\n${plan}` }],
      tools: [{
        name: "grade", description: "Entrega un veredicto por criterio.",
        input_schema: {
          type: "object", required: ["verdicts"],
          properties: { verdicts: { type: "array", items: {
            type: "object", required: ["id", "verdict", "quote"],
            properties: {
              id: { type: "string", enum: persona.criteria.map(({ id }) => id) },
              verdict: { type: "string", enum: ["met", "not_met", "unclear"] },
              quote: { type: "string" },
            },
          } } },
        },
      }],
      tool_choice: { type: "tool", name: "grade" },
    }),
  });
  if (!response.ok) throw new Error(`El segundo corrector respondió ${response.status}.`);
  const body = await response.json() as { content: Array<{ type: string; input?: { verdicts?: unknown } }> };
  const raw = body.content.find(({ type }) => type === "tool_use")?.input?.verdicts;
  const verdicts = readVerdicts(raw, persona.criteria.map(({ id }) => id));
  if (verdicts) return verdicts;
  if (attempts <= 1) throw new Error(`El segundo corrector no entregó todos los criterios de ${persona.id}.`);
  return secondOpinion(network, apiKey, persona, plan, attempts - 1);
}

const number = (value: number, digits = 1) => value.toLocaleString("es-ES", { maximumFractionDigits: digits, useGrouping: "always" } as Intl.NumberFormatOptions);
const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / (values.length || 1);

/** Lo que se cuenta de un grupo de conversaciones. Sin plan no se cumple ningún criterio. */
export function summarize(items: Scored[], criteria: Map<string, number>) {
  const total = items.reduce((sum, { persona }) => sum + (criteria.get(persona) ?? 0), 0);
  const count = (pick: (item: Scored) => Verdict[], verdict: Verdict["verdict"]) => (
    items.reduce((sum, item) => sum + pick(item).filter((entry) => entry.verdict === verdict).length, 0)
  );
  const perTurn = (pick: (turn: Conversation["turns"][number]) => number | null) => (
    mean(items.map(({ turns }) => turns.reduce((sum, turn) => sum + (pick(turn) ?? 0), 0)))
  );
  const seconds = perTurn(({ durationMs }) => durationMs) / 1000;
  const messages = mean(items.map(({ turns }) => turns.length));
  return {
    conversations: items.length,
    plans: items.filter(({ end }) => end === "plan").length,
    total,
    met: count(({ verdicts }) => verdicts, "met"),
    notMet: count(({ verdicts }) => verdicts, "not_met"),
    unclear: count(({ verdicts }) => verdicts, "unclear"),
    secondMet: count(({ second }) => second, "met"),
    secondNotMet: count(({ second }) => second, "not_met"),
    messages, inputTokens: perTurn(({ inputTokens }) => inputTokens), outputTokens: perTurn(({ outputTokens }) => outputTokens),
    calls: perTurn(({ providerCalls }) => providerCalls), seconds, secondsPerMessage: seconds / (messages || 1),
  };
}

/** Parte de criterios en que los dos correctores coinciden. */
export function agreement(items: Scored[]): number {
  const pairs = items.flatMap(({ verdicts, second }) => verdicts.map(({ id, verdict }) => second.find((other) => other.id === id)?.verdict === verdict));
  return pairs.filter(Boolean).length / (pairs.length || 1);
}

export function renderMarkdown(label: string, items: Scored[], personas: Persona[]): string {
  const criteria = new Map(personas.map(({ id, criteria: list }) => [id, list.length]));
  const of = (version: Version, filter: (item: Scored) => boolean = () => true) => (
    summarize(items.filter((item) => item.version === version && filter(item)), criteria)
  );
  const percent = ({ met, total }: { met: number; total: number }) => `${met}/${total} (${number((met / (total || 1)) * 100, 0)} %)`;
  const sides = [of("sin-entrevista"), of("con-entrevista")] as const;
  const row = (name: string, pick: (side: ReturnType<typeof summarize>) => string) => `| ${name} | ${sides.map(pick).join(" | ")} |`;
  const providers = [...new Set(items.map(({ provider }) => provider))];
  return `${[
    `# Coach con y sin la entrevista inicial: ${label}`, "",
    "| | Sin entrevista | Con entrevista |", "|---|---|---|",
    row("Conversaciones", ({ conversations }) => String(conversations)),
    row("Terminan con un plan", ({ plans }) => String(plans)),
    row("Criterios cumplidos", percent),
    row("Criterios incumplidos", ({ notMet }) => String(notMet)),
    row("El plan no lo dice", ({ unclear }) => String(unclear)),
    row("Cumplidos según el segundo corrector", ({ secondMet, total }) => percent({ met: secondMet, total })),
    row("Incumplidos según el segundo corrector", ({ secondNotMet }) => String(secondNotMet)),
    row("Mensajes del usuario", ({ messages }) => number(messages)),
    row("Llamadas al modelo", ({ calls }) => number(calls)),
    row("Tokens de entrada", ({ inputTokens }) => number(inputTokens, 0)),
    row("Tokens de salida", ({ outputTokens }) => number(outputTokens, 0)),
    row("Espera total a Coach", ({ seconds }) => `${number(seconds)} s`),
    row("Espera por mensaje", ({ secondsPerMessage }) => `${number(secondsPerMessage)} s`),
    "", `Mensajes, llamadas, tokens y tiempos son medias por conversación. Los dos correctores coinciden en el ${number(agreement(items) * 100, 0)} % de los criterios.`,
    "", "## Por persona y proveedor", "",
    "| Persona | Proveedor | Cumplidos sin | Cumplidos con | Mensajes sin | Mensajes con |", "|---|---|---|---|---|---|",
    ...personas.flatMap((persona) => providers.map((provider) => {
      const match = (item: Scored) => item.persona === persona.id && item.provider === provider;
      const [without, withInterview] = [of("sin-entrevista", match), of("con-entrevista", match)];
      return `| ${persona.title} | ${provider} | ${percent(without)} | ${percent(withInterview)} | ${number(without.messages)} | ${number(withInterview.messages)} |`;
    })),
    "", "## Por criterio", "", "Veces que se cumple, por versión.", "", "| Persona | Criterio | Sin | Con |", "|---|---|---|---|",
    ...personas.flatMap((persona) => persona.criteria.map(({ id, text }) => {
      const times = (version: Version) => {
        const own = items.filter((item) => item.version === version && item.persona === persona.id);
        return `${own.filter(({ verdicts }) => verdicts.some((entry) => entry.id === id && entry.verdict === "met")).length}/${own.length}`;
      };
      return `| ${persona.id} | ${text} | ${times("sin-entrevista")} | ${times("con-entrevista")} |`;
    })),
  ].join("\n")}\n`;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { label: { type: "string", default: "ronda" } } });
  if (positionals.length === 0) throw new Error("Indica al menos un informe.");
  const reports = await Promise.all(positionals.map(async (file) => JSON.parse(await readFile(file, "utf8")) as { version: Version; conversations: Conversation[] }));
  const items: Scored[] = reports.flatMap(({ version, conversations }) => conversations.map((item) => ({ ...item, version, second: [] })));
  const personas = await Promise.all([...new Set(items.map(({ persona }) => persona))].sort().map(async (id) => (
    JSON.parse(await readFile(join(ROOT, "personas", `${id}.json`), "utf8")) as Persona
  )));
  const keys = await readProviderKeys(["anthropic"], mainCheckout());
  const network = rateLimitRetryingFetch(nativeFetch);
  const pending = items.filter(({ plan }) => plan);
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let item = pending.shift(); item; item = pending.shift()) {
      const persona = personas.find(({ id }) => id === item.persona) as Persona;
      item.second = await secondOpinion(network, keys.anthropic, persona, item.plan as string);
    }
  }));
  await mkdir(join(ROOT, "results"), { recursive: true });
  const base = join(ROOT, "results", values.label);
  await writeFile(`${base}-segundo-corrector.json`, `${JSON.stringify(items.map(({ version, provider, persona, repetition, second }) => ({ version, provider, persona, repetition, second })), null, 2)}\n`);
  const markdown = renderMarkdown(values.label, items, personas);
  await writeFile(`${base}.md`, markdown);
  console.log(markdown);
}

if (process.argv[1]?.endsWith("interviewReport.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
