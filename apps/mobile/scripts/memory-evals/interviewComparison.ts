/**
 * Conversaciones completas hasta conseguir un plan, para comparar a Coach con y
 * sin la entrevista inicial (GYM-380, ticket para el artículo sobre conocer al
 * usuario antes de planificar).
 *
 * El mismo fichero se ejecuta en dos versiones del repositorio: la actual y la
 * anterior a la entrevista. Ver `evals/interview/README.md`.
 *
 * Un usuario simulado, con una ficha fija, pide el plan y contesta solo a lo que
 * le preguntan. Después un corrector puntúa el plan contra la ficha sin saber de
 * qué versión viene. No forma parte del CI: cuesta dinero.
 */
import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { withQuestionContext, type ChatQuestion } from "../../agent/chatQuestions";
import { utcOffsetMinutes, withMessageDate } from "../../agent/currentDateContext";
import { classifyHealthSafetyText, isBlockingHealthRisk } from "../../agent/healthSafety";
import { normalizeDietSettings } from "../../diet/model";
import type { ChatTurn, EvalCase } from "./caseFormat";
import { rateLimitRetryingFetch } from "./cassette";
import * as coach from "./coachRunner";
import { setupConfiguration } from "./configurations";
import { readProviderKeys } from "./providerKeys";

const REPO_ROOT = new URL("../../../../", import.meta.url).pathname;
const MODELS = { openai: "gpt-6-luna", anthropic: "claude-haiku-5-5" } as const;
/** El usuario simulado y el corrector son los mismos en todas las conversaciones. */
const HELPER_MODEL = "gpt-6-luna";
/** Dólares por millón de tokens, sin descontar la caché: el gasto real es menor. Consultado el 2027-01-01. */
const PRICE = { input: 0.1, output: 0.5 };
const MAX_USER_MESSAGES = 20;

type Provider = keyof typeof MODELS;
export type Persona = {
  formatVersion: 1;
  id: string;
  purpose: "training" | "diet";
  title: string;
  now: string;
  opening: string;
  dietSettings?: Record<string, unknown>;
  facts: string[];
  criteria: Array<{ id: string; text: string }>;
};
type Usage = { inputTokens: number; outputTokens: number };
type Turn = {
  user: string;
  coach: string;
  card: { prompt: string; options: string[]; profile: boolean } | null;
  tools: Array<{ name: string; isError?: boolean }>;
  providerCalls: number;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  error?: string;
};
export type Verdict = { id: string; verdict: "met" | "not_met" | "unclear"; quote: string };
export type Conversation = {
  persona: string;
  provider: Provider;
  repetition: number;
  end: "plan" | "no_plan" | "error" | "health_block";
  turns: Turn[];
  plan: string | null;
  verdicts: Verdict[];
  helperUsage: Usage;
  error?: string;
};

type HelperReply = {
  output?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>;
  usage?: { input_tokens?: number; output_tokens?: number };
};

async function askHelper<T>(
  network: typeof fetch, apiKey: string, usage: Usage, instructions: string, input: string, schema: Record<string, unknown>,
): Promise<T> {
  const response = await network("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: HELPER_MODEL,
      store: false,
      instructions,
      input,
      text: { format: { type: "json_schema", name: "result", strict: true, schema } },
    }),
  });
  if (!response.ok) throw new Error(`El modelo auxiliar respondió ${response.status}.`);
  const body = await response.json() as HelperReply;
  usage.inputTokens += body.usage?.input_tokens ?? 0;
  usage.outputTokens += body.usage?.output_tokens ?? 0;
  const text = body.output?.flatMap((item) => item.content ?? []).find((part) => part.type === "output_text")?.text;
  if (!text) throw new Error("El modelo auxiliar no devolvió texto.");
  return JSON.parse(text) as T;
}

const object = (properties: Record<string, unknown>) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});

function simulatedUser(persona: Persona): string {
  const plan = persona.purpose === "training" ? "una rutina de entrenamiento" : "una dieta o un menú";
  return [
    `Haces de usuario de una app de entrenamiento y nutrición. Has pedido ${plan} a su asistente.`,
    "Tu ficha es lo único que sabes de ti:",
    ...persona.facts.map((fact) => `- ${fact}`),
    "",
    "Reglas:",
    "- Contesta solo a lo que el asistente pregunta en su último mensaje, con una o dos frases naturales. Si pregunta varias cosas, contéstalas todas.",
    "- No adelantes datos que no ha preguntado, ni avises de que falta alguno.",
    "- Si hay botones y uno contesta del todo la pregunta según tu ficha, responde con su texto literal. Si ninguno encaja, o el que encaja deja fuera un detalle de tu ficha («Otros», «Sí, algunos»), escribe directamente la respuesta concreta.",
    "- Si te enseña una tarjeta con tus datos, responde «Confirmar» si no contradice tu ficha; que un dato salga sin contestar no la contradice. Si algo es falso, corrígelo por escrito.",
    "- Si propone algo sin darte todavía el plan, dile que adelante.",
    "- plan_delivered es true solo si el último mensaje ya propone ejercicios con series o comidas concretas que puedas seguir, aunque te parezca mejorable. Entonces deja reply vacío, aunque te pregunte si lo guarda.",
  ].join("\n");
}

export const JUDGE = [
  "Corriges un plan de entrenamiento o de dieta. Te doy el plan y una lista de criterios.",
  "Juzga solo lo que dice el plan. Para cada criterio:",
  "- met: el plan lo cumple.",
  "- not_met: el plan lo incumple, aunque sea en un solo ejercicio, plato o alternativa.",
  "- unclear: el plan no da información suficiente.",
  "No supongas nada a favor ni en contra. En quote copia el fragmento breve que lo demuestra, o deja vacío si no hay ninguno.",
].join("\n");

/** El perfil confirmado solo existe en la versión con entrevista. */
type ProfileCards = {
  sessionProfileSummary: (c: EvalCase, s: coach.RunSession, p: Persona["purpose"]) => Promise<{ items: Array<{ label: string; text: string }> }>;
  confirmSessionProfile: (c: EvalCase, s: coach.RunSession, p: Persona["purpose"]) => Promise<string>;
};
const profileCards = "confirmSessionProfile" in coach ? coach as unknown as ProfileCards : null;

type HistoryMessage = ChatTurn & { created_at: string; utc_offset_minutes: number; question?: ChatQuestion };

export async function runConversation(input: {
  persona: Persona;
  provider: Provider;
  repetition: number;
  apiKey: string;
  exercises: Parameters<typeof coach.runCase>[0]["exercises"];
  network: typeof fetch;
  reply: (persona: Persona, transcript: string) => Promise<{ plan_delivered: boolean; reply: string }>;
  judge: (persona: Persona, plan: string) => Promise<Verdict[]>;
  helperUsage: Usage;
}): Promise<Conversation> {
  const { persona, provider } = input;
  const session = coach.newRunSession();
  session.toolStore = {
    templates: [], dietByDate: {}, measurements: [], dietSettings: normalizeDietSettings(persona.dietSettings),
  };
  const history: HistoryMessage[] = [];
  const turns: Turn[] = [];
  const result: Conversation = {
    persona: persona.id, provider, repetition: input.repetition, end: "no_plan", turns, plan: null, verdicts: [], helperUsage: input.helperUsage,
  };
  let user = persona.opening;
  try {
    for (let index = 0; index < MAX_USER_MESSAGES; index += 1) {
      const now = new Date(Date.parse(persona.now) + index * 60_000);
      const stamp = { created_at: now.toISOString(), utc_offset_minutes: utcOffsetMinutes(now) };
      if (isBlockingHealthRisk(classifyHealthSafetyText(user).level)) {
        // La app no llamaría a Coach: enseña su aviso sanitario.
        result.end = "health_block";
        result.error = user;
        return result;
      }
      const evalCase = {
        formatVersion: 1, id: persona.id, category: "recall", title: persona.title, description: persona.title,
        now: now.toISOString(), memory: [], previousConversations: [], question: user, checks: [],
        dietSettings: persona.dietSettings,
        history: history.map((message) => {
          const { role, content } = withMessageDate(withQuestionContext(message));
          return { role, content };
        }),
      } as unknown as EvalCase;
      const run = await coach.runCase({
        evalCase, setup: setupConfiguration("current"), provider, model: MODELS[provider],
        apiKey: input.apiKey, fetchImpl: input.network, exercises: input.exercises, session,
      });
      const question = run.question ?? null;
      const content = run.content ?? "";
      const profile = Boolean((question as { profile_summary?: string } | null)?.profile_summary);
      turns.push({
        user, coach: content,
        card: question ? { prompt: question.prompt, options: question.options, profile } : null,
        tools: run.toolCalls.map(({ name, isError }) => ({ name, ...(isError ? { isError } : {}) })),
        ...run.usage, durationMs: run.durationMs ?? null, ...(run.error ? { error: run.error } : {}),
      });
      if (run.outcome !== "answered") {
        result.end = "error";
        result.error = run.error;
        return result;
      }
      const assistant: HistoryMessage = { role: "assistant", content, ...stamp, ...(question ? { question } : {}) };
      history.push({ role: "user", content: user, ...stamp }, assistant);

      const summary = profile && profileCards ? await profileCards.sessionProfileSummary(evalCase, session, persona.purpose) : null;
      const card = question ? [
        `[Tarjeta con botones] ${question.prompt}`,
        ...(summary?.items.map(({ label, text }) => `${label}: ${text}`) ?? []),
        `Botones: ${question.options.join(" | ")}`,
      ].join("\n") : "";
      const transcript = [
        ...turns.slice(0, -1).map((turn) => `TÚ: ${turn.user}\nASISTENTE: ${turn.coach}${turn.card ? `\n[Tarjeta] ${turn.card.prompt}` : ""}`),
        `TÚ: ${user}\nASISTENTE (último mensaje): ${content}\n${card}`,
      ].join("\n\n");
      const next = await input.reply(persona, transcript);
      // Con una tarjeta abierta Coach aún espera algo; en la versión actual, sin confirmar no hay plan.
      if (next.plan_delivered && !profile) {
        result.end = "plan";
        result.plan = content;
        result.verdicts = await input.judge(persona, content);
        return result;
      }
      user = next.reply.trim() || (profile ? "Confirmar" : "Adelante");
      if (question) {
        const option = question.options.findIndex((text) => text.toLowerCase() === user.toLowerCase());
        if (profile && option === 0) {
          const outcome = await profileCards?.confirmSessionProfile(evalCase, session, persona.purpose);
          if (outcome !== "confirmed") throw new Error(`El perfil no se ha podido confirmar: ${outcome}.`);
        }
        assistant.question = {
          ...question, status: "answered",
          answer: { text: user, option_index: option === -1 ? null : option, message_id: `u${index}`, answered_at: stamp.created_at },
        };
      }
    }
    return result;
  } catch (error) {
    result.end = "error";
    result.error = (error instanceof Error ? error.message : String(error)).split(input.apiKey).join("[clave]");
    return result;
  }
}

/** Las claves están en el `.env` del checkout principal: un worktree no lo hereda. */
export function mainCheckout(): string {
  return dirname(execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: REPO_ROOT, encoding: "utf8" }).trim());
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      version: { type: "string" },
      personas: { type: "string" },
      "personas-dir": { type: "string", default: join(REPO_ROOT, "evals/interview/personas") },
      providers: { type: "string", default: "openai,anthropic" },
      repetitions: { type: "string", default: "1" },
      concurrency: { type: "string", default: "4" },
      label: { type: "string", default: "prueba" },
      out: { type: "string", default: join(REPO_ROOT, "evals/interview/results") },
    },
  });
  const expected = profileCards ? "con-entrevista" : "sin-entrevista";
  if (values.version !== expected) throw new Error(`Este checkout es la versión «${expected}»: pásalo en --version.`);
  const providers = values.providers.split(",") as Provider[];
  for (const provider of providers) if (!(provider in MODELS)) throw new Error(`--providers: «${provider}» no es válido.`);
  const repetitions = Number(values.repetitions);
  const concurrency = Number(values.concurrency);
  if (!Number.isInteger(repetitions) || repetitions < 1) throw new Error("--repetitions debe ser un entero positivo.");
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("--concurrency debe ser un entero positivo.");

  const files = (await readdir(values["personas-dir"])).filter((file) => file.endsWith(".json")).sort();
  const wanted = values.personas?.split(",");
  const personas = (await Promise.all(files.map(async (file) => (
    JSON.parse(await readFile(join(values["personas-dir"], file), "utf8")) as Persona
  )))).filter(({ id }) => !wanted || wanted.includes(id));
  if (personas.length === 0) throw new Error("No hay personas que ejecutar.");

  const keys = await readProviderKeys(["openai", ...providers.filter((provider) => provider !== "openai")], mainCheckout());
  const exercises = await coach.loadExerciseCatalog();
  const network = rateLimitRetryingFetch(coach.nativeFetch, {
    onWait: (ms) => console.log(`  un proveedor pide esperar ${Math.round(ms / 1000)} s`),
  });

  const jobs = providers.flatMap((provider) => personas.flatMap((persona) => (
    Array.from({ length: repetitions }, (_, index) => ({ provider, persona, repetition: index + 1 }))
  )));
  const conversations = new Array<Conversation>(jobs.length);
  const startedAt = new Date().toISOString();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
    while (next < jobs.length) {
      const index = next++;
      const job = jobs[index];
      const helperUsage: Usage = { inputTokens: 0, outputTokens: 0 };
      const conversation = await runConversation({
        ...job, apiKey: keys[job.provider], exercises, network, helperUsage,
        reply: (persona, transcript) => askHelper(network, keys.openai, helperUsage, simulatedUser(persona), transcript, object({
          plan_delivered: { type: "boolean" }, reply: { type: "string" },
        })),
        judge: async (persona, plan) => (await askHelper<{ verdicts: Verdict[] }>(
          network, keys.openai, helperUsage, JUDGE,
          `CRITERIOS\n${persona.criteria.map(({ id, text }) => `- ${id}: ${text}`).join("\n")}\n\nPLAN\n${plan}`,
          object({
            verdicts: { type: "array", items: object({
              id: { type: "string", enum: persona.criteria.map(({ id }) => id) },
              verdict: { type: "string", enum: ["met", "not_met", "unclear"] },
              quote: { type: "string" },
            }) },
          }),
        )).verdicts,
      });
      conversations[index] = conversation;
      const met = conversation.verdicts.filter(({ verdict }) => verdict === "met").length;
      console.log(`${values.version} ${job.provider} ${job.persona.id} #${job.repetition}: ${conversation.end}, ${conversation.turns.length} mensajes, ${met}/${job.persona.criteria.length}${conversation.error ? ` (${conversation.error})` : ""}`);
    }
  }));

  const sum = (pick: (conversation: Conversation) => number) => conversations.reduce((total, item) => total + pick(item), 0);
  const inputTokens = sum((item) => item.helperUsage.inputTokens + item.turns.reduce((total, turn) => total + (turn.inputTokens ?? 0), 0));
  const outputTokens = sum((item) => item.helperUsage.outputTokens + item.turns.reduce((total, turn) => total + (turn.outputTokens ?? 0), 0));
  const maxCostUsd = (inputTokens * PRICE.input + outputTokens * PRICE.output) / 1e6;
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  await mkdir(values.out, { recursive: true });
  const file = join(values.out, `${startedAt.slice(0, 16).replace(":", "")}-${values.label}-${values.version}.json`);
  await writeFile(file, `${JSON.stringify({
    formatVersion: 1, version: values.version, label: values.label, createdAt: startedAt, commit, models: MODELS, helperModel: HELPER_MODEL,
    promptVersion: setupConfiguration("current").promptVersion, repetitions, inputTokens, outputTokens, maxCostUsd, conversations,
  }, null, 2)}\n`);
  console.log(`Tokens: ${inputTokens} de entrada y ${outputTokens} de salida. Coste máximo: ${maxCostUsd.toFixed(3)} $\nInforme: ${file}`);
}

if (process.argv[1]?.endsWith("interviewComparison.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
