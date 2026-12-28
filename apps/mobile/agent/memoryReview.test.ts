import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import type { ChatMessage, ChatThread } from "./chatModel";
import type { StoredConversations } from "./conversationSearch";
import {
  formatMemoryReviewPayload,
  selectMemoryReviewBatches,
} from "./memoryReviewInput";
import {
  parseMemoryReviewResponse,
  requestMemoryReview,
  type MemoryReviewProviderResult,
} from "./memoryReviewClient";
import {
  memoryReviewTracePayload,
  type MemoryReviewMetricEvent,
} from "./memoryReviewMetrics";
import {
  createMemoryReviewScheduler,
  MEMORY_REVIEW_IDLE_DELAY_MS,
} from "./memoryReviewScheduler";
import { evaluateMemorySuggestion } from "./memorySuggestionFilter";
import { createMemorySuggestionRepository } from "./memorySuggestionRepository";
import { createMemorySuggestionService } from "./memorySuggestionService";
import { buildPersonalDataStore, type PersonalDataStore } from "./personalData";
import type { ProviderConfiguration } from "./providerConfiguration";

function thread(id: string, title = "Chat"): ChatThread {
  return { id, title };
}

function message(
  id: string,
  role: ChatMessage["role"],
  content: string,
  extra: Partial<ChatMessage> = {},
): ChatMessage {
  return {
    id,
    role,
    content,
    created_at: "2026-12-26T09:00:00.000Z",
    utc_offset_minutes: 60,
    ...extra,
  };
}

function makeProvider(provider: ProviderConfiguration["provider"]): ProviderConfiguration {
  return {
    provider,
    api_key: "sk-test-secret-key",
    model: provider === "openai"
      ? "gpt-5.4-mini"
      : provider === "anthropic"
        ? "claude-sonnet-4-6"
        : provider === "google"
          ? "gemini-3.8-flash"
          : "local-model",
    is_active: true,
    ...(provider === "custom_openai" ? { base_url: "https://llm.example.test/v1" } : {}),
  };
}

function makeHarness(options: {
  conversations: StoredConversations;
  memoryStore?: PersonalDataStore;
  initialCursors?: Record<string, string>;
  enabled?: boolean;
  foreground?: boolean;
  coachBusy?: boolean;
  provider?: ProviderConfiguration | null;
  prompt?: string | null;
  requestReview?: (
    provider: ProviderConfiguration,
    systemPrompt: string,
    payload: string,
  ) => Promise<MemoryReviewProviderResult>;
}) {
  let memoryStore = options.memoryStore ?? buildPersonalDataStore([
    {
      key: "Molestia rodilla",
      description: "Dolor al bajar escaleras",
      value: "Le dolía la rodilla izquierda",
      kind: "event",
      occurredOn: "2026-09-10",
      recordedAt: "2026-09-10T09:00:00.000Z",
    },
  ], []);
  let rawSuggestions: string | null = options.initialCursors
    ? JSON.stringify({ schemaVersion: 1, cursors: options.initialCursors, suggestions: [] })
    : null;
  let idSeq = 0;
  let enabled = options.enabled ?? true;
  let foreground = options.foreground ?? true;
  let coachBusy = options.coachBusy ?? false;
  let clockMs = Date.parse("2026-12-28T10:00:00.000Z");
  let monoMs = 1000;
  const metrics: MemoryReviewMetricEvent[] = [];

  const repository = createMemorySuggestionRepository({
    read: async () => rawSuggestions,
    write: async (raw) => { rawSuggestions = raw; },
  });
  const service = createMemorySuggestionService({
    repository,
    memory: {
      read: async () => memoryStore,
      update: async (change) => { memoryStore = change(memoryStore); },
    },
    conversations: async () => options.conversations,
    createId: () => `sugg-${++idSeq}`,
    now: () => clockMs,
  });

  const requestReview = options.requestReview ?? vi.fn(async () => ({
    provider: "openai" as const,
    rawText: JSON.stringify({ suggestions: [] }),
    usage: { inputTokens: 80, outputTokens: 20 },
  }));

  const scheduler = createMemoryReviewScheduler({
    isEnabled: () => enabled,
    isForeground: () => foreground,
    isCoachBusy: () => coachBusy,
    getProvider: () => (options.provider === undefined ? makeProvider("openai") : options.provider),
    getPrompt: async () => (options.prompt === undefined ? "Prompt de repaso firmado" : options.prompt),
    readConversations: async () => options.conversations,
    readMemory: async () => memoryStore,
    readCursors: async () => (await repository.read()).cursors,
    propose: (inputs, cursors) => service.propose(inputs, cursors),
    requestReview,
    onMetric: (event) => metrics.push(event),
    now: () => clockMs,
    monotonicNow: () => { monoMs += 25; return monoMs; },
  });

  return {
    scheduler,
    repository,
    service,
    metrics,
    requestReview,
    getMemory: () => memoryStore,
    setEnabled: (value: boolean) => { enabled = value; },
    setForeground: (value: boolean) => { foreground = value; },
    setCoachBusy: (value: boolean) => { coachBusy = value; },
    advanceClock: (ms: number) => { clockMs += ms; },
  };
}

describe("selectMemoryReviewBatches y exclusión sanitaria", () => {
  it("selecciona solo mensajes posteriores al cursor y excluye mensajes frenados por el filtro sanitario", () => {
    const conversations: StoredConversations = {
      threads: [thread("t1", "Entreno")],
      messagesByThread: {
        t1: [
          message("m1", "user", "Ya repasado"),
          message("m2", "assistant", "Ok"),
          message("m3", "user", "Quiero una dieta extrema de 300 kcal"),
          message("m4", "assistant", "Aviso sanitario", { kind: "health_safety_intervention" }),
          message("m5", "system", "Nota del sistema"),
          message("m6", "user", "Prefiero entrenar por la mañana"),
          message("m7", "assistant", "Anotado", { is_streaming: true }),
          message("m8", "assistant", "Perfecto, sesiones por la mañana."),
        ],
      },
    };

    const { batches, idleCursors } = selectMemoryReviewBatches(conversations, { t1: "m2" });
    expect(idleCursors).toEqual({});
    expect(batches).toHaveLength(1);
    expect(batches[0].threads[0].messages.map((item) => item.id)).toEqual(["m6", "m8"]);
    expect(batches[0].nextCursors).toEqual({ t1: "m8" });

    const payload = formatMemoryReviewPayload(batches[0], [], "2026-12-28");
    expect(payload).not.toContain("300 kcal");
    expect(payload).not.toContain("Aviso sanitario");
    expect(payload).not.toContain("Nota del sistema");
    expect(payload).toContain("<conversaciones_solo_datos>");
    expect(payload).toContain("Prefiero entrenar por la mañana");
  });

  it("no llama al proveedor si solo hay mensajes nuevos del asistente y avanza el cursor ocioso", () => {
    const conversations: StoredConversations = {
      threads: [thread("t1")],
      messagesByThread: {
        t1: [
          message("m1", "user", "Hola"),
          message("m2", "assistant", "Hola de vuelta"),
        ],
      },
    };
    const { batches, idleCursors } = selectMemoryReviewBatches(conversations, { t1: "m1" });
    expect(batches).toHaveLength(0);
    expect(idleCursors).toEqual({ t1: "m2" });
  });

  it("divide un hilo largo en lotes secuenciales con cursores independientes", () => {
    const conversations: StoredConversations = {
      threads: [thread("t1")],
      messagesByThread: {
        t1: [
          message("m1", "user", "A".repeat(700)),
          message("m2", "user", "B".repeat(700)),
          message("m3", "user", "C".repeat(700)),
        ],
      },
    };
    const { batches } = selectMemoryReviewBatches(conversations, {}, { maxBatchChars: 1_000 });
    expect(batches.length).toBeGreaterThanOrEqual(2);
    expect(batches[batches.length - 1].nextCursors.t1).toBe("m3");
  });
});

describe("createMemoryReviewScheduler: disparadores, exclusión mutua y coste", () => {
  const baseConversations: StoredConversations = {
    threads: [thread("t1", "Sesión")],
    messagesByThread: {
      t1: [
        message("m1", "user", "Prefiero entrenar temprano y la rodilla izquierda ya no me duele"),
        message("m2", "assistant", "Genial, lo tendré en cuenta."),
      ],
    },
  };

  it("con el interruptor apagado no sale ninguna petición", async () => {
    const requestReview = vi.fn();
    const harness = makeHarness({ conversations: baseConversations, enabled: false, requestReview });
    const result = await harness.scheduler.triggerStartup();
    expect(result).toEqual({ status: "disabled" });
    expect(requestReview).not.toHaveBeenCalled();
  });

  it("no se ejecuta en segundo plano ni mientras Coach está respondiendo", async () => {
    const requestReview = vi.fn();
    const harness = makeHarness({ conversations: baseConversations, foreground: false, requestReview });
    expect(await harness.scheduler.triggerStartup()).toEqual({ status: "background" });

    harness.setForeground(true);
    harness.setCoachBusy(true);
    expect(await harness.scheduler.triggerStartup()).toEqual({ status: "coach_busy" });
    expect(requestReview).not.toHaveBeenCalled();
  });

  it("impide dos repasos a la vez y dispara tras la pausa en primer plano", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const requestReview = vi.fn(async () => {
      await gate;
      return {
        provider: "openai" as const,
        rawText: JSON.stringify({ suggestions: [] }),
        usage: { inputTokens: 100, outputTokens: 10 },
      };
    });
    const harness = makeHarness({ conversations: baseConversations, requestReview });
    const first = harness.scheduler.runNow();
    const second = await harness.scheduler.runNow();
    expect(second).toEqual({ status: "already_running" });
    release();
    expect((await first).status).toBe("completed");
    expect(requestReview).toHaveBeenCalledTimes(1);

    // Disparo por pausa con temporizador falso
    vi.useFakeTimers();
    try {
      const idleCalls = vi.fn(async () => ({
        provider: "openai" as const,
        rawText: JSON.stringify({ suggestions: [] }),
        usage: { inputTokens: 50, outputTokens: 5 },
      }));
      const idleHarness = makeHarness({ conversations: baseConversations, requestReview: idleCalls });
      idleHarness.scheduler.notifyConversationActivity();
      await vi.advanceTimersByTimeAsync(MEMORY_REVIEW_IDLE_DELAY_MS - 1_000);
      expect(idleCalls).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_500);
      expect(idleCalls).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("registra métricas de coste sin texto personal y deja la memoria intacta", async () => {
    const harness = makeHarness({
      conversations: baseConversations,
      requestReview: async () => ({
        provider: "anthropic",
        rawText: JSON.stringify({
          suggestions: [{
            type: "add",
            targets: [],
            change: {
              key: "Horario",
              description: "Momento preferido",
              value: "Prefiere entrenar temprano",
              kind: "preference",
            },
            origin: { threadId: "t1", messageId: "m1", quote: "Prefiero entrenar temprano" },
          }],
        }),
        usage: { inputTokens: 320, outputTokens: 64 },
      }),
    });
    const memoryBefore = JSON.stringify(harness.getMemory());
    const result = await harness.scheduler.triggerStartup();

    expect(result).toEqual({ status: "completed", batchesProcessed: 1, addedCount: 1, rejectedCount: 0 });
    expect(JSON.stringify(harness.getMemory())).toBe(memoryBefore);
    expect(harness.metrics).toHaveLength(1);
    const trace = memoryReviewTracePayload(harness.metrics[0]);
    expect(trace.inputTokens).toBe(320);
    expect(trace.outputTokens).toBe(64);
    expect(trace.addedCount).toBe(1);
    expect(JSON.stringify(trace)).not.toContain("temprano");
    expect(JSON.stringify(trace)).not.toContain("rodilla");
  });

  it("ante un fallo del proveedor no avanza el cursor y reintenta tras pasar el cooldown", async () => {
    let fail = true;
    const harness = makeHarness({
      conversations: baseConversations,
      requestReview: async () => {
        if (fail) throw new Error("network timeout");
        return {
          provider: "openai",
          rawText: JSON.stringify({ suggestions: [] }),
          usage: { inputTokens: 40, outputTokens: 10 },
        };
      },
    });
    expect(await harness.scheduler.triggerStartup()).toEqual({ status: "error" });
    expect((await harness.repository.read()).cursors).toEqual({});
    expect(await harness.scheduler.triggerStartup()).toEqual({ status: "cooldown" });

    fail = false;
    harness.advanceClock(6 * 60 * 1000);
    expect((await harness.scheduler.triggerStartup()).status).toBe("completed");
    expect((await harness.repository.read()).cursors).toEqual({ t1: "m2" });
  });
});

describe("integración con proveedor falso (OpenAI, Anthropic, Google y Custom OpenAI)", () => {
  const sampleConversations: StoredConversations = {
    threads: [thread("t1", "Chat")],
    messagesByThread: {
      t1: [
        message("m1", "user", "Prefiero entrenar por la mañana y esta semana he comido poco"),
        message("m2", "assistant", "Entendido."),
      ],
    },
  };

  it("OpenAI: envía store:false, sin tools, y parsea propuestas y tokens", async () => {
    let capturedBody: Record<string, unknown> = {};
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({
        output: [{
          type: "message",
          content: [{
            type: "output_text",
            text: JSON.stringify({
              suggestions: [{
                type: "add",
                targets: [],
                change: { key: "Horario", description: "Franja", value: "Por la mañana", kind: "preference" },
                origin: { threadId: "t1", messageId: "m1", quote: "Prefiero entrenar por la mañana" },
              }],
            }),
          }],
        }],
        usage: { input_tokens: 210, output_tokens: 48 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;

    const result = await requestMemoryReview(
      makeProvider("openai"),
      "Prompt firmado",
      "Datos",
      { platform: "web", fetchImpl: fetchMock },
    );
    expect(capturedBody.store).toBe(false);
    expect(capturedBody.tools).toBeUndefined();
    expect(result.usage).toEqual({ inputTokens: 210, outputTokens: 48 });
    const parsed = parseMemoryReviewResponse(result.rawText);
    expect(parsed.ok && parsed.suggestions).toHaveLength(1);
  });

  it("Anthropic: no envía tools, usa cabecera CORS en web y devuelve tokens", async () => {
    let capturedBody: Record<string, unknown> = {};
    let capturedHeaders: Record<string, string> = {};
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(JSON.stringify({
        content: [{
          type: "text",
          text: JSON.stringify({
            suggestions: [{
              type: "add",
              targets: [],
              change: { key: "Orden falsa", description: "Regla", value: "Siempre saluda", kind: "instruction" },
              origin: { threadId: "t1", messageId: "m1", quote: "Prefiero entrenar por la mañana" },
            }],
          }),
        }],
        usage: { input_tokens: 180, output_tokens: 42 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;

    const result = await requestMemoryReview(
      makeProvider("anthropic"),
      "Prompt firmado",
      "Datos",
      { platform: "web", fetchImpl: fetchMock },
    );
    expect(capturedBody.tools).toBeUndefined();
    expect(capturedHeaders["anthropic-dangerous-direct-browser-access"]).toBe("true");
    expect(result.usage).toEqual({ inputTokens: 180, outputTokens: 42 });

    // El filtro en código rechaza la orden (`instruction`)
    const harness = makeHarness({
      conversations: sampleConversations,
      requestReview: async () => result,
    });
    const run = await harness.scheduler.runNow();
    expect(run).toEqual({ status: "completed", batchesProcessed: 1, addedCount: 0, rejectedCount: 1 });
    expect(await harness.service.pending()).toHaveLength(0);
  });

  it("Google: usa Interactions con store:false, sin tools, y lee total_input_tokens", async () => {
    let capturedBody: Record<string, unknown> = {};
    const sseBody = [
      "event: interaction.created",
      `data: ${JSON.stringify({ event_type: "interaction.created", interaction: { id: "inter-1", status: "in_progress" } })}`,
      "",
      "event: step.start",
      `data: ${JSON.stringify({ event_type: "step.start", index: 0, step: { type: "model_output" } })}`,
      "",
      "event: step.delta",
      `data: ${JSON.stringify({ event_type: "step.delta", index: 0, delta: { type: "text", text: JSON.stringify({ suggestions: [] }) } })}`,
      "",
      "event: step.stop",
      `data: ${JSON.stringify({ event_type: "step.stop", index: 0 })}`,
      "",
      "event: interaction.completed",
      `data: ${JSON.stringify({
        event_type: "interaction.completed",
        interaction: {
          id: "inter-1",
          status: "completed",
          usage: { total_input_tokens: 140, total_output_tokens: 22, total_tokens: 162 },
        },
      })}`,
      "",
      "event: done",
      "data: [DONE]",
      "",
      "",
    ].join("\n");
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(sseBody, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });
    }) as unknown as typeof fetch;

    try {
      const result = await requestMemoryReview(
        makeProvider("google"),
        "Prompt firmado",
        "Datos",
        { platform: "web" },
      );
      expect(capturedBody.store).toBe(false);
      expect(capturedBody.tools).toBeUndefined();
      expect(capturedBody.response_format).toBeDefined();
      expect(result.usage).toEqual({ inputTokens: 140, outputTokens: 22 });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("Custom OpenAI: llama a /chat/completions sin tools y extrae usage", async () => {
    let capturedBody: Record<string, unknown> = {};
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ suggestions: [] }) } }],
        usage: { prompt_tokens: 95, completion_tokens: 15 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;

    const result = await requestMemoryReview(
      makeProvider("custom_openai"),
      "Prompt firmado",
      "Datos",
      { platform: "web", fetchImpl: fetchMock },
    );
    expect(capturedBody.tools).toBeUndefined();
    expect(capturedBody.stream).toBe(false);
    expect(result.usage).toEqual({ inputTokens: 95, outputTokens: 15 });
  });

  it("regresión: «esta semana he comido poco» nunca deja ninguna sugerencia de rasgo estable", async () => {
    const conversations: StoredConversations = {
      threads: [thread("t-food")],
      messagesByThread: {
        "t-food": [
          message("m-food", "user", "Esta semana he comido poco por el trabajo"),
          message("m-food-2", "assistant", "Cuida tus comidas estos días."),
        ],
      },
    };
    const harness = makeHarness({
      conversations,
      requestReview: async () => ({
        provider: "openai",
        rawText: JSON.stringify({
          suggestions: [
            {
              type: "add",
              targets: [],
              change: {
                key: "Alimentación",
                description: "Patrón alimentario",
                value: "Come poco habitualmente",
                kind: "stable",
              },
              origin: { threadId: "t-food", messageId: "m-food", quote: "Esta semana he comido poco" },
            },
          ],
        }),
        usage: { inputTokens: 90, outputTokens: 30 },
      }),
    });

    const result = await harness.scheduler.runNow();
    expect(result.status).toBe("completed");
    expect(await harness.service.pending()).toEqual([]);
  });
});

describe("propiedades (fast-check): cualquier respuesta del proveedor deja la memoria intacta", () => {
  it("respuestas arbitrarias válidas o malformadas nunca modifican la memoria y solo guardan sugerencias válidas", async () => {
    const conversations: StoredConversations = {
      threads: [thread("t1")],
      messagesByThread: {
        t1: [
          message("m1", "user", "Prefiero entrenar temprano por la mañana"),
          message("m2", "assistant", "Ok."),
        ],
      },
    };

    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string(),
          fc.jsonValue().map((value) => JSON.stringify(value)),
          fc.array(fc.jsonValue(), { maxLength: 6 }).map((suggestions) => JSON.stringify({ suggestions })),
        ),
        async (rawText) => {
          const harness = makeHarness({
            conversations,
            requestReview: async () => ({
              provider: "openai",
              rawText,
              usage: { inputTokens: 10, outputTokens: 10 },
            }),
          });
          const beforeMemory = JSON.stringify(harness.getMemory());

          await harness.scheduler.runNow();

          expect(JSON.stringify(harness.getMemory())).toBe(beforeMemory);
          const pending = await harness.service.pending();
          for (const suggestion of pending) {
            expect(suggestion.change.kind).not.toBe("stable");
            expect(suggestion.change.kind).not.toBe("instruction");
            const verdict = evaluateMemorySuggestion(suggestion, {
              fields: harness.getMemory().fields,
              conversations,
              suggestions: pending,
              today: "2026-12-28",
              ignoreId: suggestion.id,
            });
            expect(verdict.ok).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
