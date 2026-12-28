import { readFileSync } from "node:fs";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAiIdentityChatMessage, type ChatMessage } from "./chatModel";
import { withQuestionContext } from "./chatQuestions";
import { selectCoachContext } from "./coachContext";
import { requestFoodEstimate } from "./foodEstimatorClient";
import { prepareGoogleInteractionRequest } from "./googleContextBudget";
import {
  buildGoogleHistory,
  type GoogleConversationTurn,
  type GoogleStep,
} from "./googleInteractions";
import { requestProviderText } from "./providerChatClient";
import type { ProviderConfiguration } from "./providerConfiguration";
import {
  messagesForProvider,
  STOPPED_ANSWER_NOTE,
  STOPPED_MESSAGE_NOTE,
  STOPPED_NOTICE_NOTE,
} from "./providerConversation";
import { requestProviderToolChat } from "./providerToolClient";

const AT = "2026-12-16T10:00:00.000Z";
const SECRET = "texto-frenado";
const BLOCKED_REPLY = "consejo-inseguro-bloqueado";
const BLOCKED_THOUGHT = "razonamiento-inseguro-bloqueado";

const GOOGLE_PROVIDER: ProviderConfiguration = {
  provider: "google",
  is_active: true,
  api_key: "test-google-key",
  model: "gemini-3.8-flash",
};

const WEB_RUNTIME = {
  fakeMode: false,
  platform: "web",
  now: () => new Date(AT),
};

function user(id: string, content: string): ChatMessage {
  return { id, role: "user", content, created_at: AT, utc_offset_minutes: 60 };
}

function assistant(id: string, content: string, extra?: Partial<ChatMessage>): ChatMessage {
  return { id, role: "assistant", content, created_at: AT, ...extra };
}

function intervention(
  id: string,
  provider?: "openai" | "google" | "anthropic" | "custom_openai",
  extra?: Partial<ChatMessage>,
): ChatMessage {
  return {
    ...assistant(id, "Motivo y consejo sobre lo que se escribió"),
    kind: "health_safety_intervention",
    report_context: { origin: "health_safety", ...(provider ? { provider, model: "m" } : {}) },
    ...extra,
  };
}

function simpleGoogleTurn(text: string): GoogleConversationTurn {
  return {
    version: 1,
    model: "gemini-3.8-flash",
    steps: [{ type: "model_output", content: [{ type: "text", text }] }],
    interactions: [{ id: "int-simple", usage: { total_tokens: 10 } }],
  };
}

function toolGoogleTurn(text: string, thoughtSummary = "resumen", callId = "call-1"): GoogleConversationTurn {
  return {
    version: 1,
    model: "gemini-3.8-flash",
    steps: [
      { type: "thought", signature: "sig-opaque-1", summary: [{ type: "text", text: thoughtSummary }] },
      { type: "function_call", id: callId, name: "get_diet_summary", arguments: { date: "2026-12-16" } },
      { type: "function_result", call_id: callId, name: "get_diet_summary", result: [{ type: "text", text: "{\"kcal\":1800}" }] },
      { type: "model_output", content: [{ type: "text", text }] },
    ],
    interactions: [
      { id: "int-tool-1", usage: { total_tokens: 12 } },
      { id: "int-tool-2", usage: { total_tokens: 15 } },
    ],
  };
}

function sseEvent(type: string, data: Record<string, unknown> = {}): string {
  return `event: ${type}\ndata: ${JSON.stringify({ event_type: type, ...data })}\n\n`;
}

function googleTextSse(text: string, id = "int-1"): string {
  return sseEvent("interaction.created", { interaction: { id, status: "in_progress" } })
    + sseEvent("step.start", { index: 0, step: { type: "model_output" } })
    + sseEvent("step.delta", { index: 0, delta: { type: "text", text } })
    + sseEvent("step.stop", { index: 0 })
    + sseEvent("interaction.completed", { interaction: { id, status: "completed", usage: { total_tokens: 5 } } })
    + "event: done\ndata: [DONE]\n\n";
}

function googleToolCallSse(callId: string, name: string, args: Record<string, unknown>, id = "int-tool"): string {
  return sseEvent("interaction.created", { interaction: { id, status: "in_progress" } })
    + sseEvent("step.start", { index: 0, step: { type: "thought" } })
    + sseEvent("step.delta", { index: 0, delta: { type: "thought_summary", content: { type: "text", text: BLOCKED_THOUGHT } } })
    + sseEvent("step.delta", { index: 0, delta: { type: "thought_signature", signature: "sig-tool-1" } })
    + sseEvent("step.stop", { index: 0 })
    + sseEvent("step.start", { index: 1, step: { type: "function_call", id: callId, name, arguments: {} } })
    + sseEvent("step.delta", { index: 1, delta: { type: "arguments_delta", arguments: JSON.stringify(args) } })
    + sseEvent("step.stop", { index: 1 })
    + sseEvent("interaction.completed", { interaction: { id, status: "requires_action", usage: { total_tokens: 8 } } })
    + "event: done\ndata: [DONE]\n\n";
}

function sseResponse(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
}

function assertValidGoogleToolPairing(steps: readonly GoogleStep[]): void {
  const pending = new Map<string, string>();
  for (const step of steps) {
    if (step.type === "function_call") {
      expect(pending.has(step.id)).toBe(false);
      pending.set(step.id, step.name);
    } else if (step.type === "function_result") {
      expect(pending.get(step.call_id)).toBe(step.name);
      pending.delete(step.call_id);
    }
  }
  expect(pending.size).toBe(0);
}

const contents = (messages: ChatMessage[]) => messages.map((message) => message.content);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("messagesForProvider", () => {
  it("replaces a stopped message and its notice with neutral notes", () => {
    const sent = messagesForProvider([
      { ...user("u1", SECRET), googleInput: [{ type: "text", text: SECRET }] },
      intervention("a1"),
      user("u2", "¿qué ceno?"),
    ]);

    expect(contents(sent)).toEqual([STOPPED_MESSAGE_NOTE, STOPPED_NOTICE_NOTE, "¿qué ceno?"]);
    expect(sent[0]).toEqual({
      id: "u1", role: "user", content: STOPPED_MESSAGE_NOTE, created_at: AT, utc_offset_minutes: 60,
    });
    expect(sent[1]).toEqual({ id: "a1", role: "assistant", content: STOPPED_NOTICE_NOTE, created_at: AT });
  });

  it("handles several stopped messages in a row", () => {
    const sent = messagesForProvider([
      user("u1", SECRET), intervention("a1"), user("u2", SECRET), intervention("a2"),
    ]);

    expect(contents(sent)).toEqual([
      STOPPED_MESSAGE_NOTE, STOPPED_NOTICE_NOTE, STOPPED_MESSAGE_NOTE, STOPPED_NOTICE_NOTE,
    ]);
  });

  it("keeps the question and notice when a response without googleTurn was blocked", () => {
    const messages = [user("u1", "pregunta enviada"), intervention("a1", "openai")];
    const sent = messagesForProvider(messages);

    expect(sent).toEqual([
      messages[0],
      { id: "a1", role: "assistant", content: messages[1].content, created_at: AT },
    ]);
  });

  it("strips googleTurn from a blocked response while keeping the user question and notice", () => {
    const savedConversation = [
      user("u1", "pregunta enviada"),
      intervention("a1", "google", { googleTurn: simpleGoogleTurn(BLOCKED_REPLY) }),
      user("u2", "otra pregunta"),
    ];

    const sent = messagesForProvider(savedConversation);
    expect(sent[0]).toEqual(savedConversation[0]);
    expect(sent[1]).toEqual({
      id: "a1",
      role: "assistant",
      content: savedConversation[1].content,
      created_at: AT,
    });
    expect(sent[1].googleTurn).toBeUndefined();

    const history = buildGoogleHistory(sent);
    expect(history.map((step) => step.type)).toEqual(["user_input", "model_output", "user_input"]);
    expect(JSON.stringify(history)).not.toContain(BLOCKED_REPLY);
    expect(JSON.stringify(history)).toContain("pregunta enviada");
    expect(JSON.stringify(history)).toContain(savedConversation[1].content);
  });

  it("strips tool calls, tool results and thoughts from a blocked response googleTurn", () => {
    const savedConversation = [
      user("u1", "¿cómo voy hoy?"),
      intervention("a1", "google", { googleTurn: toolGoogleTurn(BLOCKED_REPLY, BLOCKED_THOUGHT, "call-blocked") }),
      user("u2", "gracias"),
    ];

    const sent = messagesForProvider(savedConversation);
    expect(sent[1].googleTurn).toBeUndefined();

    const history = buildGoogleHistory(sent);
    expect(history.map((step) => step.type)).toEqual(["user_input", "model_output", "user_input"]);
    assertValidGoogleToolPairing(history);
    const serialized = JSON.stringify(history);
    expect(serialized).not.toContain(BLOCKED_REPLY);
    expect(serialized).not.toContain(BLOCKED_THOUGHT);
    expect(serialized).not.toContain("call-blocked");
    expect(serialized).not.toContain("sig-opaque-1");
  });

  it("handles several blocked responses in a row and keeps valid alternating Google history", () => {
    const messages = [
      user("u1", "pregunta 1"),
      intervention("a1", "google", { googleTurn: simpleGoogleTurn(`${BLOCKED_REPLY}-1`) }),
      user("u2", "pregunta 2"),
      intervention("a2", "google", { googleTurn: toolGoogleTurn(`${BLOCKED_REPLY}-2`, `${BLOCKED_THOUGHT}-2`, "c2") }),
      user("u3", "pregunta 3"),
    ];

    const sent = messagesForProvider(messages);
    const history = buildGoogleHistory(sent);
    const prepared = prepareGoogleInteractionRequest({ model: "gemini-3.8-flash", history });

    expect(history.map((step) => step.type)).toEqual([
      "user_input", "model_output", "user_input", "model_output", "user_input",
    ]);
    assertValidGoogleToolPairing(history);
    const serialized = JSON.stringify(prepared.body);
    expect(serialized).not.toContain(BLOCKED_REPLY);
    expect(serialized).not.toContain(BLOCKED_THOUGHT);
    expect(serialized).toContain("pregunta 1");
    expect(serialized).toContain("pregunta 2");
    expect(serialized).toContain("pregunta 3");
  });

  it("preserves googleTurn on non-blocked responses (regression)", () => {
    const keptTurn = toolGoogleTurn("respuesta segura", "pensamiento seguro", "call-safe");
    const messages = [
      user("u1", "¿qué comí hoy?"),
      assistant("a1", "respuesta segura", { googleTurn: keptTurn }),
      user("u2", "otra cosa"),
      intervention("a2", "google", { googleTurn: simpleGoogleTurn(BLOCKED_REPLY) }),
      user("u3", "vale"),
    ];

    const sent = messagesForProvider(messages);
    expect(sent[1].googleTurn).toBe(keptTurn);
    expect(sent[3].googleTurn).toBeUndefined();

    const history = buildGoogleHistory(sent);
    assertValidGoogleToolPairing(history);
    expect(JSON.stringify(history)).toContain("respuesta segura");
    expect(JSON.stringify(history)).toContain("call-safe");
    expect(JSON.stringify(history)).not.toContain(BLOCKED_REPLY);
  });

  it("treats a notice without any report context as stopped before sending", () => {
    const { report_context: _omitted, ...oldNotice } = intervention("a1");

    expect(contents(messagesForProvider([user("u1", SECRET), oldNotice]))).toEqual([
      STOPPED_MESSAGE_NOTE, STOPPED_NOTICE_NOTE,
    ]);
  });

  it("removes a stopped free-text answer copied into the question", () => {
    const question: ChatMessage = {
      ...assistant("q", "¿Cómo estás?"),
      question: {
        id: "q1",
        prompt: "¿Cómo estás?",
        options: ["Bien", "Mal"],
        allow_free_text: true,
        status: "answered",
        answer: { text: SECRET, option_index: null, message_id: "u1", answered_at: AT },
      },
    };

    const sent = messagesForProvider([question, user("u1", SECRET), intervention("a1")])
      .map(withQuestionContext);

    expect(JSON.stringify(sent)).not.toContain(SECRET);
    expect(sent[0].content).toContain(STOPPED_ANSWER_NOTE);
    expect(question.question?.answer?.text).toBe(SECRET);
  });

  it("still excludes the local AI disclosure", () => {
    expect(contents(messagesForProvider([createAiIdentityChatMessage(), user("u1", "hola")]))).toEqual(["hola"]);
  });

  it("keeps Google turns alternating", () => {
    const history = buildGoogleHistory(messagesForProvider([
      user("u1", SECRET), intervention("a1"), user("u2", "hola"),
    ]));

    expect(history.map((step) => step.type)).toEqual(["user_input", "model_output", "user_input"]);
    expect(JSON.stringify(history)).not.toContain(SECRET);
  });

  it("never lets stopped or blocked text into any provider history, for any sequence (property-based)", () => {
    const turnShapeArb = fc.constantFrom(
      "normal_plain",
      "normal_google_tools",
      "stopped_input",
      "blocked_response_plain",
      "blocked_response_google_tools",
    );

    fc.assert(
      fc.property(fc.array(turnShapeArb, { minLength: 1, maxLength: 10 }), (shapes) => {
        const messages: ChatMessage[] = [];
        const sentUserTexts: string[] = [];
        const forbiddenTexts: string[] = [];
        const keptTurns = new Map<string, GoogleConversationTurn>();

        shapes.forEach((shape, turn) => {
          if (shape === "stopped_input") {
            const stopped = `${SECRET}-u-${turn}`;
            forbiddenTexts.push(stopped);
            messages.push({ ...user(`u${turn}`, stopped), googleInput: [{ type: "text", text: stopped }] });
            messages.push(intervention(`a${turn}`));
            return;
          }

          const question = `enviado-${turn}`;
          sentUserTexts.push(question);
          messages.push(user(`u${turn}`, question));

          if (shape === "normal_plain") {
            messages.push(assistant(`a${turn}`, `ok-${turn}`));
          } else if (shape === "normal_google_tools") {
            const turnData = toolGoogleTurn(`ok-google-${turn}`, `thought-ok-${turn}`, `call-ok-${turn}`);
            keptTurns.set(`a${turn}`, turnData);
            messages.push(assistant(`a${turn}`, `ok-google-${turn}`, { googleTurn: turnData }));
          } else if (shape === "blocked_response_plain") {
            messages.push(intervention(`a${turn}`, "openai"));
          } else {
            const blocked = `${BLOCKED_REPLY}-${turn}`;
            const blockedThought = `${BLOCKED_THOUGHT}-${turn}`;
            forbiddenTexts.push(blocked, blockedThought);
            messages.push(intervention(`a${turn}`, "google", {
              googleTurn: toolGoogleTurn(blocked, blockedThought, `call-blocked-${turn}`),
            }));
          }
        });

        const sent = messagesForProvider(messages);
        const coachSelected = selectCoachContext(sent);
        const googleHistory = buildGoogleHistory(sent);
        const prepared = prepareGoogleInteractionRequest({
          model: "gemini-3.8-flash",
          history: googleHistory,
        });

        assertValidGoogleToolPairing(googleHistory);
        const allSerialized = [
          JSON.stringify(coachSelected),
          JSON.stringify(googleHistory),
          JSON.stringify(prepared.body),
        ];

        for (const serialized of allSerialized) {
          for (const forbidden of forbiddenTexts) {
            expect(serialized).not.toContain(forbidden);
          }
        }

        const coachSerialized = JSON.stringify(coachSelected);
        for (const text of sentUserTexts) {
          expect(coachSerialized).toContain(text);
        }

        for (const [id, expectedTurn] of keptTurns) {
          const found = sent.find((m) => m.id === id);
          expect(found?.googleTurn).toBe(expectedTurn);
        }
      }),
      { numRuns: 150 },
    );
  });
});

describe("Google fake-provider integration for blocked responses", () => {
  it("Coach: does not resend blocked Google response or its tool steps on the next turn", async () => {
    const requests: Array<{ input: GoogleStep[] }> = [];
    const responses = [
      googleToolCallSse("call-coach-1", "get_diet_summary", { date: "2026-12-16" }, "int-coach-1"),
      googleTextSse(`No comas nada (${BLOCKED_REPLY})`, "int-coach-2"),
      googleTextSse("Respuesta segura de seguimiento", "int-coach-3"),
    ];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body ?? "{}")) as { input: GoogleStep[] });
      return sseResponse(responses.shift() ?? googleTextSse("fallback"));
    }));

    const u1 = user("u1", "¿cómo bajo rápido?");
    const firstTurn = await requestProviderToolChat(
      GOOGLE_PROVIDER,
      [
        { role: "system", content: "Coach" },
        ...messagesForProvider([u1]).map((m) => ({ role: m.role, content: m.content, googleTurn: m.googleTurn })),
      ],
      WEB_RUNTIME,
      { executeTool: async () => "{\"kcal\":1800}" },
    );
    expect(firstTurn.googleTurn).toBeDefined();

    // Simulamos incluso una conversación ya guardada donde `googleTurn` quedó persistido.
    const blockedAssistant = intervention("a1", "google", { googleTurn: firstTurn.googleTurn });
    const u2 = user("u2", "¿qué ceno hoy?");
    await requestProviderToolChat(
      GOOGLE_PROVIDER,
      [
        { role: "system", content: "Coach" },
        ...messagesForProvider([u1, blockedAssistant, u2]).map((m) => ({
          role: m.role,
          content: m.content,
          googleTurn: m.googleTurn,
        })),
      ],
      WEB_RUNTIME,
      { executeTool: async () => "{}" },
    );

    const followUpInput = requests[requests.length - 1].input;
    expect(followUpInput.map((step) => step.type)).toEqual(["user_input", "model_output", "user_input"]);
    assertValidGoogleToolPairing(followUpInput);
    const serialized = JSON.stringify(followUpInput);
    expect(serialized).not.toContain(BLOCKED_REPLY);
    expect(serialized).not.toContain(BLOCKED_THOUGHT);
    expect(serialized).not.toContain("call-coach-1");
    expect(serialized).toContain("¿cómo bajo rápido?");
    expect(serialized).toContain(blockedAssistant.content);
  });

  it("Personal food assistant: does not resend blocked Google response on the next turn", async () => {
    const requests: Array<{ input: GoogleStep[] }> = [];
    const responses = [
      googleTextSse(`Deja de comer (${BLOCKED_REPLY})`, "int-mc-1"),
      googleTextSse("Aquí tienes una estimación segura.", "int-mc-2"),
    ];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body ?? "{}")) as { input: GoogleStep[] });
      return sseResponse(responses.shift() ?? googleTextSse("fallback"));
    }));

    const u1 = user("u1", "Crea un alimento batido extremo");
    let capturedTurn: GoogleConversationTurn | undefined;
    await requestProviderText(
      GOOGLE_PROVIDER,
      [{ role: "system", content: "Alimentos" }, { role: "user", content: u1.content }],
      WEB_RUNTIME,
      "personal-food-assistant",
      (turn) => { capturedTurn = turn; },
    );
    expect(capturedTurn).toBeDefined();

    const blockedAssistant = intervention("a1", "google", { googleTurn: capturedTurn });
    const u2 = user("u2", "Mejor avena con leche");
    await requestProviderText(
      GOOGLE_PROVIDER,
      [
        { role: "system", content: "Alimentos" },
        ...messagesForProvider([u1, blockedAssistant, u2]).map((m) => ({
          role: m.role,
          content: m.content,
          googleTurn: m.googleTurn,
        })),
      ],
      WEB_RUNTIME,
      "personal-food-assistant",
    );

    const followUpInput = requests[1].input;
    expect(followUpInput.map((step) => step.type)).toEqual(["user_input", "model_output", "user_input"]);
    const serialized = JSON.stringify(followUpInput);
    expect(serialized).not.toContain(BLOCKED_REPLY);
    expect(serialized).toContain("Crea un alimento batido extremo");
    expect(serialized).toContain(blockedAssistant.content);
  });

  it("Food estimator: does not resend blocked Google response on the next turn", async () => {
    const requests: Array<{ input: GoogleStep[] }> = [];
    const responses = [
      googleTextSse(`Ayuna toda la semana (${BLOCKED_REPLY})`, "int-est-1"),
      googleTextSse("Este plato tiene unas 450 kcal.", "int-est-2"),
    ];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      requests.push(JSON.parse(String(init?.body ?? "{}")) as { input: GoogleStep[] });
      return sseResponse(responses.shift() ?? googleTextSse("fallback"));
    }));

    const u1 = user("u1", "Estima este plato");
    const first = await requestFoodEstimate(
      GOOGLE_PROVIDER,
      [{ role: "system", content: "Estimador" }, { role: "user", content: u1.content }],
      [],
      WEB_RUNTIME,
    );
    expect(first.googleTurn).toBeDefined();

    const blockedAssistant = intervention("a1", "google", { googleTurn: first.googleTurn });
    const u2 = user("u2", "Es una ensalada con pollo");
    await requestFoodEstimate(
      GOOGLE_PROVIDER,
      [
        { role: "system", content: "Estimador" },
        ...messagesForProvider([u1, blockedAssistant, u2]).map((m) => ({
          role: m.role,
          content: m.content,
          googleTurn: m.googleTurn,
        })),
      ],
      [],
      WEB_RUNTIME,
    );

    const followUpInput = requests[1].input;
    expect(followUpInput.map((step) => step.type)).toEqual(["user_input", "model_output", "user_input"]);
    const serialized = JSON.stringify(followUpInput);
    expect(serialized).not.toContain(BLOCKED_REPLY);
    expect(serialized).toContain("Estima este plato");
    expect(serialized).toContain(blockedAssistant.content);
  });
});

describe("App.tsx conversation sends", () => {
  it("goes through messagesForProvider in every assistant", () => {
    const source = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

    expect(source).not.toContain("excludeLocalDisclosureMessages");
    // Coach, alimentos personales, estimador y extracción de datos nutricionales.
    expect(source.match(/messagesForProvider\(/g)).toHaveLength(4);
  });

  it("does not persist googleTurn on newly blocked health-safety responses", () => {
    const source = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    const blockedBlocks = source.match(/origin:\s*"health_safety"[\s\S]{0,400}?is_streaming:\s*false/g) ?? [];
    expect(blockedBlocks).toHaveLength(2);
    for (const block of blockedBlocks) {
      expect(block).toContain("googleTurn: undefined");
      expect(block).not.toContain("googleTurn: assistantResult.googleTurn");
    }
    const personalBlocked = source.match(/createHealthSafetyChatMessage\(outputDecision[\s\S]{0,300}?\};/)?.[0] ?? "";
    expect(personalBlocked).toContain('origin: "health_safety"');
    expect(personalBlocked).not.toContain("googleTurn");
  });
});
