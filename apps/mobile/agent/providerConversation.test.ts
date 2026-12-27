import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createAiIdentityChatMessage, type ChatMessage } from "./chatModel";
import { withQuestionContext } from "./chatQuestions";
import { selectCoachContext } from "./coachContext";
import { buildGoogleHistory } from "./googleInteractions";
import {
  messagesForProvider,
  STOPPED_ANSWER_NOTE,
  STOPPED_MESSAGE_NOTE,
  STOPPED_NOTICE_NOTE,
} from "./providerConversation";

const AT = "2026-12-16T10:00:00.000Z";
const SECRET = "texto-frenado";

function user(id: string, content: string): ChatMessage {
  return { id, role: "user", content, created_at: AT, utc_offset_minutes: 60 };
}

function assistant(id: string, content: string): ChatMessage {
  return { id, role: "assistant", content, created_at: AT };
}

function intervention(id: string, provider?: "openai"): ChatMessage {
  return {
    ...assistant(id, "Motivo y consejo sobre lo que se escribió"),
    kind: "health_safety_intervention",
    report_context: { origin: "health_safety", ...(provider ? { provider, model: "m" } : {}) },
  };
}

const contents = (messages: ChatMessage[]) => messages.map((message) => message.content);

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

  it("keeps the question when only the response was blocked", () => {
    const messages = [user("u1", "pregunta enviada"), intervention("a1", "openai")];

    expect(messagesForProvider(messages)).toEqual(messages);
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

  it("never lets stopped text into the selected history, for any sequence", () => {
    // Las 3 formas de turno en cada una de 6 posiciones: 729 conversaciones.
    for (let seed = 0; seed < 3 ** 6; seed++) {
      const messages: ChatMessage[] = [];
      const sentTexts: string[] = [];
      for (let turn = 0; turn < 6; turn++) {
        const shape = Math.floor(seed / 3 ** turn) % 3;
        const text = shape === 0 ? `${SECRET}-${turn}` : `enviado-${turn}`;
        if (shape !== 0) sentTexts.push(text);
        messages.push(user(`u${turn}`, text));
        messages.push(
          shape === 0 ? intervention(`a${turn}`)
            : shape === 1 ? intervention(`a${turn}`, "openai")
              : assistant(`a${turn}`, "vale"),
        );
      }
      const history = JSON.stringify(selectCoachContext(messagesForProvider(messages)));
      expect(history).not.toContain(SECRET);
      for (const text of sentTexts) expect(history).toContain(text);
    }
  });
});

describe("App.tsx conversation sends", () => {
  it("goes through messagesForProvider in every assistant", () => {
    const source = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

    expect(source).not.toContain("excludeLocalDisclosureMessages");
    // Coach, alimentos personales, estimador y extracción de datos nutricionales.
    expect(source.match(/messagesForProvider\(/g)).toHaveLength(4);
  });
});
