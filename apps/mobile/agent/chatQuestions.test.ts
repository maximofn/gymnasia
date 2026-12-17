import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { normalizeChatMessage, type ChatMessage } from "./chatModel";
import {
  ASK_USER_TOOL_NAME,
  QUESTION_MAX_OPTIONS,
  QUESTION_OPTION_MAX_CHARS,
  QUESTION_PROMPT_MAX_CHARS,
  answerChatQuestion,
  answeredQuestionsByOrigin,
  askUserToolOutput,
  chatQuestionFromToolOutput,
  dismissChatQuestion,
  hasPendingQuestion,
  isQuestionAnswerable,
  normalizeChatQuestion,
  questionContextNote,
  questionReplyText,
  validateAskUserInput,
  withQuestionContext,
  type ChatQuestion,
} from "./chatQuestions";
import { createAgentToolExecutor } from "./toolExecutor";
import { AGENT_TOOL_DEFINITIONS, agentToolRestrictedOnElevatedHealthRisk, validateToolInput } from "./toolDefinitions";

const openQuestion: ChatQuestion = {
  id: "question_1",
  prompt: "¿Sigue doliéndote la rodilla?",
  options: ["Sí", "No", "A veces"],
  allow_free_text: true,
  status: "open",
};

function assistant(id: string, question?: ChatQuestion): ChatMessage {
  return { id, role: "assistant", content: "Vale.", created_at: "2026-12-17T10:00:00.000Z", ...(question ? { question } : {}) };
}

function user(id: string, content = "Hola"): ChatMessage {
  return { id, role: "user", content, created_at: "2026-12-17T10:01:00.000Z" };
}

describe("validación de ask_user", () => {
  it("acepta de 2 a 4 opciones y junta los espacios", () => {
    const result = validateAskUserInput({ question: "  ¿Qué  prefieres?\n", options: [" Fuerza ", "Cardio"] });
    expect(result).toEqual({
      ok: true,
      value: { prompt: "¿Qué prefieres?", options: ["Fuerza", "Cardio"], allow_free_text: true },
    });
  });

  it.each([
    [{ question: "", options: ["a", "b"] }, "vacía"],
    [{ question: "¿?", options: ["a"] }, "entre 2 y 4"],
    [{ question: "¿?", options: ["a", "b", "c", "d", "e"] }, "entre 2 y 4"],
    [{ question: "¿?", options: ["a", "  "] }, "vacía"],
    [{ question: "¿?", options: ["Sí", "sí"] }, "repetida"],
    [{ question: "¿?", options: ["a", "x".repeat(QUESTION_OPTION_MAX_CHARS + 1)] }, "como mucho"],
    [{ question: "x".repeat(QUESTION_PROMPT_MAX_CHARS + 1), options: ["a", "b"] }, "más corta"],
  ])("rechaza %j con un mensaje corregible", (args, fragment) => {
    const result = validateAskUserInput(args);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(fragment);
  });

  it("respeta allow_free_text: false", () => {
    const result = validateAskUserInput({ question: "¿?", options: ["a", "b"], allow_free_text: false });
    expect(result.ok && result.value.allow_free_text).toBe(false);
  });

  it("cuenta caracteres, no unidades UTF-16: un emoji es uno", () => {
    const option = "💪".repeat(QUESTION_OPTION_MAX_CHARS);
    expect(validateAskUserInput({ question: "¿?", options: [option, "b"] }).ok).toBe(true);
  });
});

describe("ciclo de vida de una pregunta", () => {
  it("una opción la deja contestada con el mensaje que la responde", () => {
    const answered = answerChatQuestion(openQuestion, { kind: "option", optionIndex: 1 }, "msg_u", "2026-12-17T10:02:00.000Z");
    expect(answered).toMatchObject({
      status: "answered",
      answer: { text: "No", option_index: 1, message_id: "msg_u" },
    });
    // Una vez contestada, no cambia de respuesta.
    expect(answerChatQuestion(answered, { kind: "option", optionIndex: 0 }, "msg_x", "x")).toBe(answered);
  });

  it("el texto libre solo vale si la pregunta lo permite y no está vacío", () => {
    expect(questionReplyText(openQuestion, { kind: "free_text", text: "  Solo al bajar escaleras " })).toBe("Solo al bajar escaleras");
    expect(questionReplyText(openQuestion, { kind: "free_text", text: "   " })).toBeNull();
    expect(questionReplyText({ ...openQuestion, allow_free_text: false }, { kind: "free_text", text: "hola" })).toBeNull();
    expect(questionReplyText(openQuestion, { kind: "option", optionIndex: 9 })).toBeNull();
  });

  it("cerrarla la saca de pendientes sin contestarla", () => {
    expect(dismissChatQuestion(openQuestion).status).toBe("dismissed");
    expect(hasPendingQuestion([assistant("a1", dismissChatQuestion(openQuestion))])).toBe(false);
  });

  it("deja de estar pendiente en cuanto el usuario escribe otra cosa, pero sigue pudiéndose contestar", () => {
    const thread = [assistant("a1", openQuestion)];
    expect(hasPendingQuestion(thread)).toBe(true);
    const afterTyping = [...thread, user("u1", "Otra cosa"), assistant("a2")];
    expect(hasPendingQuestion(afterTyping)).toBe(false);
    expect(isQuestionAnswerable(afterTyping, "a1")).toBe(true);
  });

  it("una pregunta más reciente desactiva la anterior", () => {
    const thread = [assistant("a1", openQuestion), user("u1"), assistant("a2", { ...openQuestion, id: "question_2" })];
    expect(isQuestionAnswerable(thread, "a1")).toBe(false);
    expect(isQuestionAnswerable(thread, "a2")).toBe(true);
  });

  it("una conversación sin preguntas no tiene nada pendiente", () => {
    expect(hasPendingQuestion([user("u1"), assistant("a1")])).toBe(false);
    expect(isQuestionAnswerable([user("u1"), assistant("a1")], "a1")).toBe(false);
  });

  it("encuentra las preguntas contestadas de un origen", () => {
    const fromConsolidation = { ...openQuestion, origin: "consolidation:7" };
    const answered = answerChatQuestion(fromConsolidation, { kind: "option", optionIndex: 0 }, "u1", "t");
    expect(answeredQuestionsByOrigin([assistant("a1", answered), assistant("a2", openQuestion)], "consolidation:7"))
      .toEqual([answered]);
  });
});

describe("lo que ve Coach en el turno siguiente", () => {
  it("añade al mensaje la pregunta, las opciones y cómo terminó", () => {
    expect(questionContextNote(openQuestion)).toContain("«¿Sigue doliéndote la rodilla?»");
    expect(questionContextNote(openQuestion)).toContain("«Sí», «No», «A veces»");
    expect(questionContextNote(openQuestion)).toContain("sin contestar");
    const answered = answerChatQuestion(openQuestion, { kind: "free_text", text: "Un poco" }, "u1", "t");
    expect(questionContextNote(answered)).toContain("contestada con texto libre: «Un poco»");
    expect(questionContextNote(dismissChatQuestion(openQuestion))).toContain("la cerró sin contestar");
  });

  it("no toca los mensajes sin pregunta", () => {
    const message = assistant("a1");
    expect(withQuestionContext(message)).toBe(message);
    expect(withQuestionContext(assistant("a2", openQuestion)).content).toMatch(/^Vale\.\n\n\[Pregunta con botones/);
  });
});

describe("contrato de la tool y del formato guardado", () => {
  it("la tarjeta se reconstruye igual desde la salida de la tool", () => {
    const output = askUserToolOutput("question_9", {
      prompt: openQuestion.prompt,
      options: openQuestion.options,
      allow_free_text: true,
    });
    expect(chatQuestionFromToolOutput(output)).toEqual({ ...openQuestion, id: "question_9" });
    expect(chatQuestionFromToolOutput("no es json")).toBeNull();
    expect(chatQuestionFromToolOutput(JSON.stringify({ error: "x" }))).toBeNull();
  });

  it("declara ask_user como lectura que se bloquea con riesgo sanitario", () => {
    const definition = AGENT_TOOL_DEFINITIONS.find((tool) => tool.name === ASK_USER_TOOL_NAME);
    expect(definition?.effect).toBe("read");
    expect(agentToolRestrictedOnElevatedHealthRisk(ASK_USER_TOOL_NAME)).toBe(true);
    expect(validateToolInput(definition!.inputSchema, { question: "¿?", options: ["a", "b", "c", "d", "e"] }).valid).toBe(false);
  });

  it("un mensaje antiguo sin pregunta se sigue leyendo igual", () => {
    const legacy = { id: "a1", role: "assistant", content: "Hola", created_at: "2026-01-01T00:00:00.000Z" } as ChatMessage;
    expect(normalizeChatMessage(legacy, 0)).not.toHaveProperty("question");
  });

  it("conserva una pregunta contestada al recargar", () => {
    const answered = answerChatQuestion(openQuestion, { kind: "option", optionIndex: 2 }, "u1", "2026-12-17T10:02:00.000Z");
    const restored = normalizeChatMessage(JSON.parse(JSON.stringify(assistant("a1", answered))), 0);
    expect(restored.question).toEqual(answered);
  });

  it("descarta preguntas manipuladas y las de mensajes del usuario", () => {
    expect(normalizeChatQuestion({ ...openQuestion, options: ["solo una"] })).toBeUndefined();
    expect(normalizeChatQuestion({ ...openQuestion, id: "" })).toBeUndefined();
    expect(normalizeChatMessage({ ...user("u1"), question: openQuestion } as ChatMessage, 0)).not.toHaveProperty("question");
    // «Contestada» sin una respuesta legible vuelve a estar abierta.
    expect(normalizeChatQuestion({ ...openQuestion, status: "answered" })?.status).toBe("open");
    expect(normalizeChatQuestion({ ...openQuestion, status: "raro" })?.status).toBe("open");
  });
});

describe("ask_user en el ejecutor", () => {
  const execute = createAgentToolExecutor({
    loadPersonalData: async () => [],
    savePersonalData: async () => {},
    loadMeasurements: async () => [],
    createId: (prefix) => `${prefix}_test`,
    getExerciseImageUrl: () => "",
    submitFeedbackIssue: async () => ({ status: "canceled" }),
  });
  const args = { question: "¿Entrenas hoy?", options: ["Sí", "No"] };

  it("se niega si ya hay una pregunta pendiente", async () => {
    const output = JSON.parse(await execute(ASK_USER_TOOL_NAME, args, { claimQuestionSlot: () => false }));
    expect(output.error).toBe("question_already_pending");
  });

  it("dos preguntas en paralelo: solo una se muestra", async () => {
    let claimed = false;
    const claimQuestionSlot = () => {
      if (claimed) return false;
      claimed = true;
      return true;
    };
    const outputs = await Promise.all([
      execute(ASK_USER_TOOL_NAME, args, { claimQuestionSlot }),
      execute(ASK_USER_TOOL_NAME, { ...args, question: "¿Y mañana?" }, { claimQuestionSlot }),
    ]);
    expect(outputs.map((output) => JSON.parse(output).status ?? JSON.parse(output).error).sort())
      .toEqual(["question_already_pending", "shown"]);
  });

  it("se niega si la app no puede comprobar el límite", async () => {
    const output = JSON.parse(await execute(ASK_USER_TOOL_NAME, args, {}));
    expect(output.error).toBe("question_unavailable");
  });

  it("devuelve un error corregible ante opciones repetidas", async () => {
    const output = JSON.parse(await execute(ASK_USER_TOOL_NAME, { ...args, options: ["Sí", "SÍ"] }, { claimQuestionSlot: () => true }));
    expect(output.error).toBe("invalid_question");
  });
});

describe("textos arbitrarios (property-based)", () => {
  it("para cualquier texto, o se rechaza con un mensaje o produce una tarjeta válida y estable", () => {
    fc.assert(fc.property(
      fc.string({ unit: "grapheme", maxLength: 250 }),
      fc.array(fc.string({ unit: "grapheme", maxLength: 80 }), { maxLength: 6 }),
      fc.boolean(),
      (question, options, allowFreeText) => {
        const result = validateAskUserInput({ question, options, allow_free_text: allowFreeText });
        if (!result.ok) {
          expect(result.message.trim().length).toBeGreaterThan(0);
          return;
        }
        const { value } = result;
        expect(value.options.length).toBeGreaterThanOrEqual(2);
        expect(value.options.length).toBeLessThanOrEqual(QUESTION_MAX_OPTIONS);
        for (const option of value.options) {
          expect(option.trim()).toBe(option);
          expect(option).not.toMatch(/\s{2,}|\n/u);
          expect(Array.from(option).length).toBeLessThanOrEqual(QUESTION_OPTION_MAX_CHARS);
        }
        const restored = chatQuestionFromToolOutput(askUserToolOutput("q", value));
        expect(restored).not.toBeNull();
        expect(normalizeChatQuestion(restored)).toEqual(restored);
      },
    ), { numRuns: 400, seed: 288 });
  });
});
