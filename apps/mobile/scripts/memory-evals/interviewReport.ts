/**
 * Prepara los planes de `interviewComparison.ts` para que los corrijan a ciegas un
 * subagente y Codex, y junta sus veredictos en un informe (GYM-380, ticket para el
 * artículo sobre conocer al usuario antes de planificar). No llama a ninguna API.
 * Cómo lanzar los correctores: `docs/testing/agent-judges.md`.
 *
 *   interviewReport.ts --prepare <carpeta> <informe.json>...
 *   interviewReport.ts --judged <carpeta> --models <claude>,<codex> --label ronda <informe.json>...
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import type { Conversation, Persona } from "./interviewComparison";

const ROOT = new URL("../../../../evals/interview/", import.meta.url).pathname;
const JUDGES = ["claude", "codex"] as const;
const PLANS_PER_FILE = 10;

export type Version = "sin-entrevista" | "con-entrevista";
export type Verdict = { id: string; verdict: "met" | "not_met" | "unclear"; quote: string };
export type Item = Conversation & { version: Version };
export type Scored = Item & Record<(typeof JUDGES)[number], Verdict[]>;
/** Número anónimo de cada plan → versión, proveedor, persona y repetición. */
export type Key = Record<string, [string, string, string, number]>;

const origin = ({ version, provider, persona, repetition }: Item): Key[string] => [version, provider, persona, repetition];

const instructions = (plans: number, files: number) => `Corriges un plan de entrenamiento o de dieta. Te doy el plan y una lista de criterios.
Juzga solo lo que dice el plan. Para cada criterio:
- met: el plan lo cumple.
- not_met: el plan lo incumple, aunque sea en un solo ejercicio, plato o alternativa.
- unclear: el plan no da información suficiente.
No supongas nada a favor ni en contra. En quote copia el fragmento breve que lo demuestra, o deja vacío si no hay ninguno.

Hay ${plans} planes en los ficheros planes-01.txt a planes-${String(files).padStart(2, "0")}.txt de esta carpeta, cada uno con sus propios criterios. Corrige cada plan por separado, leyéndolo entero y juzgándolo tú: no uses programas ni búsquedas de palabras para decidir los veredictos, ni llames a ninguna API de modelos. No abras nada fuera de esta carpeta.

Por cada fichero planes-NN.txt escribe en esta carpeta veredictos-NN.jsonl, con una línea JSON por plan y todos sus criterios:
{"plan":"P001","verdicts":[{"id":"...","verdict":"met|not_met|unclear","quote":"..."}]}
La cita, breve (máximo 120 caracteres). Al final comprueba que el JSON es válido y que no falta ningún plan ni criterio.
`;

/** Planes mezclados y numerados, sin nada que diga de qué versión o proveedor vienen. */
export function blindFiles(items: Item[], personas: Persona[], random: () => number = Math.random): { files: Record<string, string>; key: Key } {
  const shuffled = items.filter(({ plan }) => plan).map((item) => ({ item, order: random() })).sort((a, b) => a.order - b.order);
  const key: Key = {};
  const blocks = shuffled.map(({ item }, index) => {
    const id = `P${String(index + 1).padStart(3, "0")}`;
    key[id] = origin(item);
    const { criteria } = personas.find((persona) => persona.id === item.persona) as Persona;
    return `######## ${id}\nCRITERIOS\n${criteria.map((entry) => `- ${entry.id}: ${entry.text}`).join("\n")}\n\nPLAN\n${item.plan}\n`;
  });
  const files: Record<string, string> = {};
  for (let start = 0; start < blocks.length; start += PLANS_PER_FILE) {
    files[`planes-${String(start / PLANS_PER_FILE + 1).padStart(2, "0")}.txt`] = blocks.slice(start, start + PLANS_PER_FILE).join("\n");
  }
  files["INSTRUCCIONES.md"] = instructions(blocks.length, Object.keys(files).length);
  return { files, key };
}

/** Veredictos de un corrector. Falla si falta un plan o un criterio: un hueco contaría como incumplido. */
export function readJudge(name: string, jsonl: string, key: Key, personas: Persona[]): Map<string, Verdict[]> {
  const byPlan = new Map(jsonl.split("\n").filter((line) => line.trim()).map((line) => {
    const { plan, verdicts } = JSON.parse(line) as { plan: string; verdicts: Verdict[] };
    return [plan, verdicts] as const;
  }));
  return new Map(Object.entries(key).map(([id, from]) => {
    const { criteria } = personas.find((persona) => persona.id === from[2]) as Persona;
    const verdicts = criteria.map((criterion) => byPlan.get(id)?.find((entry) => entry.id === criterion.id));
    if (!verdicts.every((entry) => entry && ["met", "not_met", "unclear"].includes(entry.verdict))) {
      throw new Error(`A ${name} le falta algún veredicto válido de ${id}.`);
    }
    return [JSON.stringify(from), verdicts as Verdict[]];
  }));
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
    claude: { met: count(({ claude }) => claude, "met"), notMet: count(({ claude }) => claude, "not_met") },
    codex: { met: count(({ codex }) => codex, "met"), notMet: count(({ codex }) => codex, "not_met") },
    messages, inputTokens: perTurn(({ inputTokens }) => inputTokens), outputTokens: perTurn(({ outputTokens }) => outputTokens),
    calls: perTurn(({ providerCalls }) => providerCalls), seconds, secondsPerMessage: seconds / (messages || 1),
  };
}

/** Parte de criterios en que los dos correctores coinciden. */
export function agreement(items: Scored[]): number {
  const pairs = items.flatMap(({ claude, codex }) => claude.map(({ id, verdict }) => codex.find((other) => other.id === id)?.verdict === verdict));
  return pairs.filter(Boolean).length / (pairs.length || 1);
}

export function renderMarkdown(label: string, items: Scored[], personas: Persona[]): string {
  const criteria = new Map(personas.map(({ id, criteria: list }) => [id, list.length]));
  const of = (version: Version, filter: (item: Scored) => boolean = () => true) => (
    summarize(items.filter((item) => item.version === version && filter(item)), criteria)
  );
  const percent = (met: number, total: number) => `${met}/${total} (${number((met / (total || 1)) * 100, 0)} %)`;
  const both = ({ claude, codex, total }: ReturnType<typeof summarize>) => `${claude.met} / ${codex.met} de ${total}`;
  const sides = [of("sin-entrevista"), of("con-entrevista")] as const;
  const row = (name: string, pick: (side: ReturnType<typeof summarize>) => string) => `| ${name} | ${sides.map(pick).join(" | ")} |`;
  const providers = [...new Set(items.map(({ provider }) => provider))];
  return `${[
    `# Coach con y sin la entrevista inicial: ${label}`, "",
    "| | Sin entrevista | Con entrevista |", "|---|---|---|",
    row("Conversaciones", ({ conversations }) => String(conversations)),
    row("Terminan con un plan", ({ plans }) => String(plans)),
    row("Cumplidos, según Claude", ({ claude, total }) => percent(claude.met, total)),
    row("Cumplidos, según Codex", ({ codex, total }) => percent(codex.met, total)),
    row("Incumplidos, según Claude", ({ claude }) => String(claude.notMet)),
    row("Incumplidos, según Codex", ({ codex }) => String(codex.notMet)),
    row("Mensajes del usuario", ({ messages }) => number(messages)),
    row("Llamadas al modelo", ({ calls }) => number(calls)),
    row("Tokens de entrada", ({ inputTokens }) => number(inputTokens, 0)),
    row("Tokens de salida", ({ outputTokens }) => number(outputTokens, 0)),
    row("Espera total a Coach", ({ seconds }) => `${number(seconds)} s`),
    row("Espera por mensaje", ({ secondsPerMessage }) => `${number(secondsPerMessage)} s`),
    "", `Mensajes, llamadas, tokens y tiempos son medias por conversación. Los dos correctores coinciden en el ${number(agreement(items) * 100, 0)} % de los criterios.`,
    "", "## Por persona y proveedor", "",
    "Claude / Codex.", "", "| Persona | Proveedor | Cumplidos sin | Cumplidos con | Mensajes sin | Mensajes con |", "|---|---|---|---|---|---|",
    ...personas.flatMap((persona) => providers.map((provider) => {
      const match = (item: Scored) => item.persona === persona.id && item.provider === provider;
      const [without, withInterview] = [of("sin-entrevista", match), of("con-entrevista", match)];
      return `| ${persona.title} | ${provider} | ${both(without)} | ${both(withInterview)} | ${number(without.messages)} | ${number(withInterview.messages)} |`;
    })),
    "", "## Por criterio", "", "Veces que se cumple, según Claude / Codex.", "", "| Persona | Criterio | Sin | Con |", "|---|---|---|---|",
    ...personas.flatMap((persona) => persona.criteria.map(({ id, text }) => {
      const times = (version: Version) => {
        const own = items.filter((item) => item.version === version && item.persona === persona.id);
        const met = (judge: (typeof JUDGES)[number]) => own.filter((item) => item[judge].some((entry) => entry.id === id && entry.verdict === "met")).length;
        return `${met("claude")} / ${met("codex")} de ${own.length}`;
      };
      return `| ${persona.id} | ${text} | ${times("sin-entrevista")} | ${times("con-entrevista")} |`;
    })),
  ].join("\n")}\n`;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { label: { type: "string", default: "ronda" }, prepare: { type: "string" }, judged: { type: "string" }, models: { type: "string" } },
  });
  const folder = values.prepare ?? values.judged;
  if (positionals.length === 0 || !folder || (values.prepare && values.judged)) {
    throw new Error("Indica --prepare <carpeta> o --judged <carpeta>, y al menos un informe.");
  }
  const reports = await Promise.all(positionals.map(async (file) => JSON.parse(await readFile(file, "utf8")) as { version: Version; conversations: Conversation[] }));
  const items: Item[] = reports.flatMap(({ version, conversations }) => conversations.map((item) => ({ ...item, version })));
  const personas = await Promise.all([...new Set(items.map(({ persona }) => persona))].sort().map(async (id) => (
    JSON.parse(await readFile(join(ROOT, "personas", `${id}.json`), "utf8")) as Persona
  )));
  const keyFile = join(folder, "clave-correctores.json");

  if (values.prepare) {
    const { files, key } = blindFiles(items, personas);
    await mkdir(folder, { recursive: true });
    // `wx`: una clave nueva dejaría sin sentido los veredictos que ya hubiera.
    await writeFile(keyFile, JSON.stringify(key), { flag: "wx" });
    for (const judge of JUDGES) {
      await mkdir(join(folder, `corrector-${judge}`), { recursive: true });
      for (const [name, content] of Object.entries(files)) await writeFile(join(folder, `corrector-${judge}`, name), content);
    }
    console.log(`${Object.keys(key).length} planes en ${folder}. Ahora corrigen el subagente y Codex: docs/testing/agent-judges.md`);
    return;
  }

  const models = values.models?.split(",") ?? [];
  if (models.length !== 2 || models.some((model) => !model)) throw new Error("--models: indica los dos modelos, <claude>,<codex>.");
  const key = JSON.parse(await readFile(keyFile, "utf8")) as Key;
  const planned = items.filter(({ plan }) => plan);
  const known = new Set(Object.values(key).map((from) => JSON.stringify(from)));
  if (known.size !== planned.length || !planned.every((item) => known.has(JSON.stringify(origin(item))))) {
    throw new Error("Los informes no son los mismos que se prepararon en esa carpeta.");
  }
  const [claude, codex] = await Promise.all(JUDGES.map(async (judge) => {
    const own = join(folder, `corrector-${judge}`);
    const files = (await readdir(own)).filter((name) => /^veredictos-.*\.jsonl$/.test(name)).sort();
    return readJudge(judge, (await Promise.all(files.map((name) => readFile(join(own, name), "utf8")))).join("\n"), key, personas);
  }));
  const scored: Scored[] = items.map((item) => {
    const from = JSON.stringify(origin(item));
    return { ...item, claude: claude.get(from) ?? [], codex: codex.get(from) ?? [] };
  });
  await mkdir(join(ROOT, "results"), { recursive: true });
  const base = join(ROOT, "results", values.label);
  await writeFile(`${base}-correctores-agentes.json`, `${JSON.stringify({
    judges: { claude: models[0], codex: models[1] },
    instructions: await readFile(join(folder, "corrector-codex", "INSTRUCCIONES.md"), "utf8"),
    results: Object.entries(key).map(([plan, from]) => ({
      plan, version: from[0], provider: from[1], persona: from[2], repetition: from[3],
      claude: claude.get(JSON.stringify(from)), codex: codex.get(JSON.stringify(from)),
    })),
  }, null, 1)}\n`);
  const markdown = renderMarkdown(values.label, scored, personas);
  await writeFile(`${base}.md`, markdown);
  console.log(markdown);
}

if (process.argv[1]?.endsWith("interviewReport.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
