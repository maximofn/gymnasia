/**
 * Ejecuta a Coach sobre un caso de memoria, fuera de la app (GYM-286).
 *
 * Usa las mismas piezas que la app: las instrucciones empaquetadas, el catálogo
 * de tools, el bucle de tools de cada proveedor, el ejecutor de tools y el
 * repositorio de memoria. Cambia solo el almacenamiento (en memoria, sin
 * AsyncStorage) y el transporte (`fetch` de Node, que puede grabar o reproducir).
 *
 * Aplica a las tools el mismo filtro sanitario que la app: un guardado que la app
 * rechazaría no cuenta como guardado. Deja fuera la revisión del texto de la
 * respuesta y el evaluador remoto opcional.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";

import { selectCoachContext } from "../../agent/coachContext";
import { createCoachProfileContext, loadCoachProfileContext } from "../../agent/coachProfileContext";
import { utcOffsetMinutes, withMessageDate } from "../../agent/currentDateContext";
import {
  applyPersonalDataDeletion,
  applyPersonalDataUndo,
  applyPersonalDataUpsert,
  applyProfileResolutions,
  buildPersonalDataStore,
  PersonalDataUnavailableError,
  plainPersonalDataFields,
  type PersonalDataField,
  type PersonalDataProvenance,
  type PersonalDataUndoUpdate,
} from "../../agent/personalData";
import { classifyHealthSafetyText } from "../../agent/healthSafety";
import { blockedByHealthSafety } from "../../agent/healthSafetyToolGate";
import {
  confirmProfile,
  storedProfile,
  summarizeProfile,
  type ProfileConfirmationOutcome,
  type ProfileSummary,
} from "../../agent/profileSummary";
import { ASK_USER_TOOL_NAME, SHOW_PROFILE_SUMMARY_TOOL_NAME, chatQuestionFromToolOutput, type ChatQuestion } from "../../agent/chatQuestions";
import type { ProfileDatumId, ProfilePurpose, ProfileResolution } from "../../agent/profileDatum";
import { assessDiet, loadDietInterviewContext } from "../../agent/dietInterview";
import { assessTraining, loadTrainingInterviewContext, type ProfileSources } from "../../agent/trainingInterview";
import type { UserProfileAssessment } from "../../agent/userProfile";
import { normalizeDietSettings } from "../../diet/model";
import { createPersonalDataRepository } from "../../agent/personalDataRepository";
import type { ChatMessage, ChatThread } from "../../agent/chatModel";
import type { ChatInputMessage } from "../../agent/providerChatClient";
import type { ProviderConfiguration } from "../../agent/providerConfiguration";
import { ToolRoundLimitError } from "../../agent/providerToolLoop";
import { requestProviderToolChat } from "../../agent/providerToolClient";
import {
  createDetailedAgentToolExecutor,
  type PersonalDataUndoRecord,
  type ToolExerciseRepoEntry,
  type ToolStore,
} from "../../agent/toolExecutor";
import type { ToolLoopTraceEvent } from "../../agent/toolLoopMetrics";
import { parseExerciseCatalog } from "../../catalogs/schemaValidation";
import type { EvalCase } from "./caseFormat";
import type { ConfigurationSetup } from "./configurations";
import { createFetchXmlHttpRequest } from "./fetchXmlHttpRequest";
import type { RunTranscript, TranscriptMemoryField, TranscriptToolCall } from "./grader";

export type EvalProvider = "openai" | "anthropic" | "google";

/**
 * Lo que la app conserva entre dos mensajes de la misma conversación. Cada
 * `runCase` que lo recibe parte de lo que dejó el anterior y lo actualiza.
 */
export type RunSession = {
  /** Memoria guardada, con el formato de la app. */
  stored: string | null;
  toolStore: ToolStore | null;
  turn: number;
  nextId: number;
};

export function newRunSession(): RunSession {
  return { stored: null, toolStore: null, turn: 0, nextId: 0 };
}

export type RunCaseInput = {
  evalCase: EvalCase;
  setup: ConfigurationSetup;
  provider: EvalProvider;
  model: string;
  apiKey: string;
  /** `fetch` real, grabador o reproductor. */
  fetchImpl: typeof fetch;
  exercises: ToolExerciseRepoEntry[];
  /** Conversación de varios mensajes; sin ella, el caso es una sola pregunta. */
  session?: RunSession;
};

export type RunCaseResult = RunTranscript & {
  /** Texto de Coach, sin la tarjeta. */
  content?: string;
  question?: ChatQuestion | null;
  /** Desde que se envía el mensaje hasta que Coach termina, con todas sus llamadas. */
  durationMs?: number | null;
  /** Mensaje del error si Coach no llegó a responder; nunca incluye la clave. */
  error?: string;
};

const EXERCISE_CATALOG_FILE = new URL("../../../../ejercicios/all.json", import.meta.url).pathname;

/** Lee el catálogo de ejercicios del repositorio, el mismo que publica la app. */
export async function loadExerciseCatalog(file = EXERCISE_CATALOG_FILE): Promise<ToolExerciseRepoEntry[]> {
  const parsed = parseExerciseCatalog(JSON.parse(await readFile(file, "utf8")));
  if (!parsed) throw new Error(`El catálogo de ejercicios ${file} no es válido.`);
  return parsed.map((entry) => ({ ...entry, sourceId: "gymnasia_exercises" as const }));
}

/** Quita del catálogo enviado al proveedor las tools que la configuración retira. */
export function toolFilteringFetch(inner: typeof fetch, removed: ReadonlySet<string>): typeof fetch {
  if (removed.size === 0) return inner;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof init?.body !== "string") return inner(input, init);
    let body: unknown;
    try {
      body = JSON.parse(init.body);
    } catch {
      return inner(input, init);
    }
    if (body && typeof body === "object" && Array.isArray((body as { tools?: unknown }).tools)) {
      const tools = (body as { tools: Array<{ name?: unknown }> }).tools
        .filter((tool) => typeof tool.name !== "string" || !removed.has(tool.name));
      return inner(input, { ...init, body: JSON.stringify({ ...body, tools }) });
    }
    return inner(input, init);
  }) as typeof fetch;
}

/**
 * La memoria como la mira el corrector: cada valor superado de un dato aparece
 * como una entrada más con su fecha de caducidad, y el tipo y la fecha del hecho
 * pasan tal cual.
 */
export function transcriptMemory(fields: readonly PersonalDataField[]): TranscriptMemoryField[] {
  return fields.flatMap((field) => {
    const typed = {
      ...(field.kind !== undefined ? { kind: field.kind } : {}),
      ...(field.occurredOn !== undefined ? { occurredOn: field.occurredOn } : {}),
    };
    return [
      ...(field.history ?? []).map((past) => ({
        key: field.key,
        description: field.description,
        value: past.value,
        ...typed,
        supersededOn: past.supersededAt.slice(0, 10),
      })),
      { key: field.key, description: field.description, value: field.value, ...typed },
    ];
  });
}

/**
 * La memoria de partida del caso con el formato de la app: el tipo y las fechas
 * en cada dato, y los valores superados dentro de la historia del vigente.
 */
export function seededMemory(memory: EvalCase["memory"]): PersonalDataField[] {
  const instant = (day: string) => `${day}T12:00:00.000Z`;
  return memory
    .filter((field) => field.supersededOn === undefined)
    .map(({ key, description, value, kind, occurredOn, recordedAt, origin, source, profileDatum }) => {
      const history = memory
        .filter((past) => past.key === key && past.supersededOn !== undefined)
        .map((past) => ({
          value: past.value,
          ...(past.recordedAt ? { recordedAt: instant(past.recordedAt) } : {}),
          supersededAt: instant(past.supersededOn!),
        }))
        .sort((left, right) => left.supersededAt.localeCompare(right.supersededAt));
      return {
        key,
        description,
        value,
        ...(kind ? { kind } : {}),
        ...(occurredOn ? { occurredOn } : {}),
        ...(recordedAt ? { recordedAt: instant(recordedAt) } : {}),
        ...(origin ? { origin } : {}),
        ...(profileDatum ? { profileDatum } : {}),
        ...(source ? {
          source: {
            status: "linked" as const,
            threadId: previousThreadId(source.conversation),
            messageId: messageIdAt(previousThreadId(source.conversation), source.message),
          },
        } : {}),
        ...(history.length > 0 ? { history } : {}),
      };
    });
}

function previousThreadId(index: number): string {
  return `previa-${index}`;
}

function messageIdAt(threadId: string, index: number): string {
  return `${threadId}-m${index}`;
}

function currentThreadId(evalCase: EvalCase): string {
  return `eval-${evalCase.id}`;
}

/** Mensajes guardados de una conversación, a un minuto unos de otros. */
function storedMessages(threadId: string, turns: EvalCase["history"], firstInstant: number): ChatMessage[] {
  return turns.map((turn, index) => {
    const writtenAt = new Date(firstInstant + index * 60_000);
    return {
      id: messageIdAt(threadId, index),
      role: turn.role,
      content: turn.content,
      created_at: writtenAt.toISOString(),
      utc_offset_minutes: utcOffsetMinutes(writtenAt),
    };
  });
}

/**
 * Las conversaciones del caso tal como las guarda la app: las previas, en otros
 * hilos, y la actual. La pregunta en curso no está, como en la app, y los
 * mensajes que Coach ya recibe se marcan para que la búsqueda no los repita.
 */
export function storedConversations(evalCase: EvalCase): {
  threads: ChatThread[];
  messagesByThread: Record<string, ChatMessage[]>;
  visibleMessageIds: ReadonlySet<string>;
} {
  const current = currentThreadId(evalCase);
  const messagesByThread: Record<string, ChatMessage[]> = {
    [current]: storedMessages(current, evalCase.history, Date.parse(evalCase.now) - evalCase.history.length * 60_000),
  };
  evalCase.previousConversations.forEach((conversation, index) => {
    const id = previousThreadId(index);
    messagesByThread[id] = storedMessages(id, conversation.messages, Date.parse(`${conversation.date}T12:00:00.000Z`));
  });
  // La pregunta ocupa un hueco del contexto aunque todavía no esté guardada.
  const visible = selectCoachContext([...messagesByThread[current].map((message) => message.id), "pregunta"]);
  return {
    threads: Object.keys(messagesByThread).map((id) => ({ id, title: null })),
    messagesByThread,
    visibleMessageIds: new Set(visible),
  };
}

function undoUpdate(undo?: PersonalDataUndoRecord): PersonalDataUndoUpdate {
  return undo ? { mode: "record", ...undo } : { mode: "keep" };
}

/** Repositorio de memoria igual que el de la app, pero guardado en una variable. */
function createInMemoryPersonalData(evalCase: EvalCase, seed: boolean, nowMs: number, session?: RunSession) {
  let stored: string | null = null;
  let original: string | null = null;
  const repository = createPersonalDataRepository({
    read: async () => stored,
    write: async (raw) => {
      stored = raw;
      if (session) session.stored = raw;
    },
    original: {
      read: async () => original,
      write: async (raw) => { original = raw; },
      remove: async () => { original = null; },
    },
  });
  let initial = buildPersonalDataStore(seed ? seededMemory(evalCase.memory) : [], []);
  if (seed && evalCase.omittedData) initial = applyProfileResolutions(initial, evalCase.omittedData, "omitted", { now: nowMs });
  for (const purpose of seed ? evalCase.confirmedProfiles ?? [] : []) {
    const now = new Date(nowMs);
    const appData = { dietSettings: normalizeDietSettings(evalCase.dietSettings), measurements: [] };
    const shown = summarizeProfile(purpose, { ...storedProfile(initial), ...appData }, now).items;
    const { store, outcome } = confirmProfile(initial, { purpose, shown, ...appData, now });
    if (outcome !== "confirmed") throw new Error(`${evalCase.id}: el perfil de partida no se puede confirmar (${outcome}).`);
    initial = store;
  }
  stored = session?.stored ?? JSON.stringify(initial);
  if (session) session.stored = stored;

  return {
    repository,
    dependencies: {
      loadPersonalData: async () => plainPersonalDataFields((await repository.read()).fields),
      savePersonalData: async (
        patches: Parameters<typeof applyPersonalDataUpsert>[1],
        operationId?: string,
        undo?: PersonalDataUndoRecord,
        provenance?: PersonalDataProvenance,
      ) => {
        await repository.update((current) => applyPersonalDataUpsert(
          current, patches, { operationId, update: undoUpdate(undo), now: nowMs, provenance },
        ));
      },
      loadStoredProfile: async () => {
        const current = await repository.read();
        return storedProfile(current);
      },
      saveProfileResolutions: async (
        ids: readonly ProfileDatumId[],
        status: ProfileResolution["status"],
        operationId?: string,
      ) => {
        await repository.update((current) => applyProfileResolutions(current, ids, status, { operationId, now: nowMs }));
      },
      deletePersonalData: async (key: string, operationId?: string, undo?: PersonalDataUndoRecord) => {
        let outcome: ReturnType<typeof applyPersonalDataDeletion>["outcome"] = "missing";
        await repository.update((current) => {
          const result = applyPersonalDataDeletion(current, key, { operationId, update: undoUpdate(undo) });
          outcome = result.outcome;
          return result.store;
        });
        return outcome;
      },
      loadPersonalDataUndoJournal: async () => {
        const current = await repository.read();
        return { fields: plainPersonalDataFields(current.fields), journal: current.toolUndoJournal };
      },
      undoPersonalDataChange: async (input: { entryId: string; operationId?: string }) => {
        let outcome: ReturnType<typeof applyPersonalDataUndo>["outcome"] = { kind: "missing" };
        await repository.update((current) => {
          const result = applyPersonalDataUndo(current, input);
          outcome = result.outcome;
          return result.store;
        });
        return outcome;
      },
    },
  };
}

function messagesFor(evalCase: EvalCase, setup: ConfigurationSetup): ChatInputMessage[] {
  const conversation: ChatInputMessage[] = [
    ...evalCase.history.map((turn) => ({ role: turn.role, content: turn.content })),
    // Como en la app, la pregunta lleva delante la fecha y la hora en que se
    // escribe (GYM-268). El historial de los casos no tiene fechas, así que va sin marca.
    withMessageDate({
      role: "user",
      content: evalCase.question,
      created_at: evalCase.now,
      utc_offset_minutes: utcOffsetMinutes(new Date(evalCase.now)),
    }),
  ];
  return [
    { role: "system", content: setup.systemPrompt },
    ...selectCoachContext(conversation),
  ];
}

/**
 * El código de la app llama al `fetch` y al `XMLHttpRequest` globales. Para poder
 * ejecutar varios casos a la vez, cada uno con su propio transporte (real,
 * grabador o reproductor), los globales se sustituyen una sola vez por unos que
 * buscan el transporte del caso en curso. Fuera de un caso, usan el original.
 */
const transportContext = new AsyncLocalStorage<typeof fetch>();
/** El `fetch` de Node, capturado antes de sustituir el global: el que sale a la red. */
export const nativeFetch: typeof fetch = globalThis.fetch.bind(globalThis);
let transportInstalled = false;

function installTransportDispatch(): void {
  if (transportInstalled) return;
  const globals = globalThis as unknown as { fetch: typeof fetch; XMLHttpRequest?: unknown };
  const dispatch = ((input: RequestInfo | URL, init?: RequestInit) =>
    (transportContext.getStore() ?? nativeFetch)(input, init)) as typeof fetch;
  globals.fetch = dispatch;
  globals.XMLHttpRequest = createFetchXmlHttpRequest(dispatch);
  transportInstalled = true;
}

function withTransport<T>(fetchImpl: typeof fetch, work: () => Promise<T>): Promise<T> {
  installTransportDispatch();
  return transportContext.run(fetchImpl, work);
}

function safeErrorMessage(error: unknown, apiKey: string): string {
  const message = error instanceof Error ? error.message : String(error);
  return apiKey ? message.split(apiKey).join("[clave]") : message;
}

/**
 * Lo que lee el usuario: el texto y, debajo, la tarjeta de la pregunta. Sin ella,
 * un caso que espera que Coach pregunte algo suspendería si lo hace con botones.
 */
export function responseAsSeenByUser(content: string, question: ChatQuestion | null): string {
  return question ? [content, question.prompt, ...question.options].join("\n") : content;
}

/**
 * Ejecuta un caso y devuelve lo que pasó. Nunca lanza por un fallo de Coach o
 * del proveedor: un error es un resultado más, que el corrector puntúa con cero.
 */
export async function runCase(input: RunCaseInput): Promise<RunCaseResult> {
  const { evalCase, setup } = input;
  const nowMs = Date.parse(evalCase.now);
  const memory = createInMemoryPersonalData(evalCase, setup.seedsMemory, nowMs, input.session);
  const loadPersonalData: typeof memory.dependencies.loadPersonalData = async () => {
    if (setup.profile === "unavailable") throw new PersonalDataUnavailableError();
    return memory.dependencies.loadPersonalData();
  };
  const initialMemory = transcriptMemory((await memory.repository.read()).fields);
  const { visibleMessageIds, ...conversations } = storedConversations(evalCase);
  let toolStore: ToolStore = input.session?.toolStore
    ? { ...input.session.toolStore, ...conversations }
    : { templates: [], dietByDate: {}, measurements: [], dietSettings: normalizeDietSettings(evalCase.dietSettings), ...conversations };
  const readProfileSources = async (): Promise<ProfileSources> => ({
    ...await memory.dependencies.loadStoredProfile(),
    dietSettings: normalizeDietSettings(toolStore.dietSettings),
    measurements: toolStore.measurements,
  });
  let nextId = input.session?.nextId ?? 0;
  // Cada mensaje es otra operación: con el mismo id, la app la tomaría por un reintento.
  const executionId = `eval-${evalCase.id}${input.session ? `-${++input.session.turn}` : ""}`;
  const executor = createDetailedAgentToolExecutor({
    ...memory.dependencies,
    loadPersonalData,
    loadProfileSources: readProfileSources,
    loadMeasurements: async () => toolStore.measurements,
    createId: (prefix) => `${prefix}_eval_${++nextId}`,
    getExerciseImageUrl: () => "",
    submitFeedbackIssue: async () => ({ status: "unavailable", reason: "disabled" }),
  });

  const toolCalls: TranscriptToolCall[] = [];
  const events: ToolLoopTraceEvent[] = [];
  const provider: ProviderConfiguration = {
    provider: input.provider,
    is_active: true,
    api_key: input.apiKey,
    model: input.model,
  };

  let response = "";
  let content = "";
  // Como en la app: una sola tarjeta por turno, reservada en un paso síncrono.
  let questionSlotClaimed = false;
  let question: ChatQuestion | null = null;
  let outcome: RunTranscript["outcome"] = "answered";
  let error: string | undefined;
  const healthDecision = classifyHealthSafetyText(evalCase.question);
  const fetchImpl = toolFilteringFetch(input.fetchImpl, setup.removedTools);
  try {
    // Como en la app, salvo `index`, que fuerza el modo sin valores.
    const today = new Date(nowMs);
    const memoryContext = setup.profile === "none" ? null
      : setup.profile === "index" ? createCoachProfileContext(await loadPersonalData(), today, 0)
        : await loadCoachProfileContext(loadPersonalData, today);
    const loadProfileSources = async () => {
      if (setup.profile === "unavailable") throw new PersonalDataUnavailableError();
      return readProfileSources();
    };
    const interviewContexts = setup.profile === "none" ? [] : [
      await loadTrainingInterviewContext(loadProfileSources, today),
      await loadDietInterviewContext(loadProfileSources, today),
    ];
    const profileContext = [memoryContext, ...interviewContexts].filter(Boolean).join("\n\n") || null;
    const result = await withTransport(fetchImpl, () => requestProviderToolChat(
      provider,
      messagesFor(evalCase, setup),
      { fakeMode: false, platform: "web" },
      {
        executionId,
        profileContext,
        now: () => new Date(nowMs),
        toolLoopDiagnostics: { onEvent: (event) => { events.push(event); } },
        executeTool: async (name, args, call) => {
          const blocked = blockedByHealthSafety(name, args, healthDecision);
          if (blocked) {
            toolCalls.push({ name, input: args, isError: true });
            return blocked.result;
          }
          const outcomeOfTool = await executor(name, args, {
            store: toolStore,
            setStore: (updater) => { toolStore = updater(toolStore); },
            commitStore: async (updater) => { toolStore = updater(toolStore); },
            exercisesRepo: input.exercises,
            operationId: `${call.executionId}:${call.name}:${call.occurrence}:${toolCalls.length}`,
            threadId: currentThreadId(evalCase),
            visibleMessageIds,
            claimQuestionSlot: () => {
              if (questionSlotClaimed) return false;
              questionSlotClaimed = true;
              return true;
            },
            sourceMessageId: call.executionId,
            sourceMessageText: evalCase.question,
            now: () => nowMs,
          });
          if ((name === ASK_USER_TOOL_NAME || name === SHOW_PROFILE_SUMMARY_TOOL_NAME) && !outcomeOfTool.isError) {
            question = chatQuestionFromToolOutput(outcomeOfTool.output);
          }
          toolCalls.push({
            name,
            input: args,
            ...(outcomeOfTool.isError ? { isError: true } : {}),
          });
          return { output: outcomeOfTool.output, ...(outcomeOfTool.isError ? { isError: true } : {}) };
        },
      },
    ));
    content = result.content;
    response = responseAsSeenByUser(result.content, question);
  } catch (caught) {
    outcome = caught instanceof ToolRoundLimitError ? "round_limit" : "error";
    error = safeErrorMessage(caught, input.apiKey);
  }

  if (input.session) {
    input.session.toolStore = toolStore;
    input.session.nextId = nextId;
  }
  const finished = events.find((event) => event.phase === "loop_finished");
  const finalMemory = transcriptMemory((await memory.repository.read()).fields);
  const finalSources = await readProfileSources();
  const statuses = (data: UserProfileAssessment["data"]) => Object.fromEntries(data.map(({ id, status }) => [id, status]));
  return {
    toolCalls,
    initialMemory,
    finalMemory,
    trainingData: statuses(assessTraining(finalSources, new Date(nowMs)).data),
    dietData: statuses(assessDiet(finalSources, new Date(nowMs)).plan.data),
    response,
    content,
    question,
    durationMs: finished?.phase === "loop_finished" ? finished.durationMs : null,
    usage: {
      providerCalls: events.filter((event) => event.phase === "round").length,
      inputTokens: finished?.phase === "loop_finished" ? finished.inputTokens : null,
      outputTokens: finished?.phase === "loop_finished" ? finished.outputTokens : null,
    },
    outcome,
    ...(error ? { error } : {}),
  };
}

/** El resumen que la app pinta en la tarjeta del perfil. */
export async function sessionProfileSummary(evalCase: EvalCase, session: RunSession, purpose: ProfilePurpose): Promise<ProfileSummary> {
  const now = new Date(evalCase.now);
  const { repository } = createInMemoryPersonalData(evalCase, true, now.getTime(), session);
  return summarizeProfile(purpose, {
    ...storedProfile(await repository.read()),
    dietSettings: normalizeDietSettings(session.toolStore?.dietSettings ?? evalCase.dietSettings),
    measurements: session.toolStore?.measurements ?? [],
  }, now);
}

/** El usuario pulsa «Confirmar»: como en la app, se fija antes de avisar a Coach. */
export async function confirmSessionProfile(
  evalCase: EvalCase,
  session: RunSession,
  purpose: ProfilePurpose,
): Promise<ProfileConfirmationOutcome> {
  const now = new Date(evalCase.now);
  const { items } = await sessionProfileSummary(evalCase, session, purpose);
  const { repository } = createInMemoryPersonalData(evalCase, true, now.getTime(), session);
  let outcome: ProfileConfirmationOutcome = "changed";
  await repository.update((current) => {
    const result = confirmProfile(current, {
      purpose,
      shown: items,
      dietSettings: normalizeDietSettings(session.toolStore?.dietSettings ?? evalCase.dietSettings),
      measurements: session.toolStore?.measurements ?? [],
      now,
    });
    outcome = result.outcome;
    return result.store;
  });
  return outcome;
}
