/** GYM-301: sugerencias de memoria preguntadas en el chat. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { normalizeMessagesByThread, type ChatMessage } from "../agent/chatModel";
import {
  answerChatQuestion,
  dismissChatQuestion,
  QUESTION_OPTION_MAX_CHARS,
  QUESTION_PROMPT_MAX_CHARS,
  withQuestionContext,
} from "../agent/chatQuestions";
import { recoverableMessages } from "../agent/conversationSearch";
import { isReportableAssistantMessage } from "../agent/feedbackIssues";
import { isConversationFree } from "../agent/memorySuggestionChat";
import { chatMemorySuggestionQuestion } from "../agent/memorySuggestionPresentation";
import { createMemorySuggestionRepository } from "../agent/memorySuggestionRepository";
import { createMemorySuggestionService, memorySuggestionOperationId, resetMemorySuggestions } from "../agent/memorySuggestionService";
import type { MemorySuggestionCandidate, PendingMemorySuggestion } from "../agent/memorySuggestions";
import {
  applyPersonalDataUndo,
  buildPersonalDataStore,
  plainPersonalDataFields,
  type PersonalDataField,
} from "../agent/personalData";
import { messagesForProvider } from "../agent/providerConversation";
import { createMemorySuggestionChat, suggestionCardStatus } from "./memorySuggestionChat";

const NOW = Date.parse("2026-12-27T12:00:00Z");
const SAID = "Ya no me duele la rodilla, hoy me salté la cena y prefiero entrenar por la tarde";
const FIELDS: PersonalDataField[] = [
  { key: "Rodilla", description: "", value: "Le duele la rodilla", kind: "event", occurredOn: "2026-09-10" },
  { key: "Cena", description: "", value: "Se saltó la cena", kind: "event", occurredOn: "2026-09-10" },
  { key: "Horario", description: "", value: "Por la mañana", kind: "preference" },
  { key: "Lesión", description: "", value: "Lesión de hombro" },
  { key: "Hombro", description: "", value: "Tiene mal el hombro" },
];
const message = (id: string, role: ChatMessage["role"], content = "hola", extra: Partial<ChatMessage> = {}): ChatMessage => (
  { id, role, content, created_at: "2026-12-20T10:00:00Z", ...extra }
);

/** `launch()` crea otra instancia sobre lo mismo guardado: volver a abrir la app. */
function setup() {
  let memory = buildPersonalDataStore(FIELDS, []);
  let raw: string | null = null;
  let threads: Record<string, ChatMessage[]> = {
    old: [message("m1", "user", SAID), message("m2", "assistant")],
    open: [message("intro", "assistant", "Soy Coach", { kind: "ai_identity_disclosure" })],
  };
  let failing = false;
  let idle: string | null = "open";
  let ids = 0;
  let writes = 0;
  const repository = createMemorySuggestionRepository({ read: async () => raw, write: async (next) => { raw = next; } });
  let chat: ReturnType<typeof createMemorySuggestionChat>;
  let service: ReturnType<typeof createMemorySuggestionService>;
  function launch() {
    service = createMemorySuggestionService({
      repository,
      memory: {
        read: async () => memory,
        update: async (change) => {
          if (failing) throw new Error("disco lleno");
          const next = change(memory);
          if (next !== memory) writes += 1;
          memory = next;
        },
      },
      conversations: async () => ({ threads: [{ id: "old", title: "Entreno" }], messagesByThread: threads }),
      createId: () => `s${(ids += 1)}`,
      now: () => NOW,
    });
    chat = createMemorySuggestionChat({
      service,
      suggestions: async () => (await repository.read()).suggestions,
      inspectMemory: async () => ({ store: memory, damage: null, hasOriginal: false }),
      undo,
      threads: () => threads,
      updateThreads: (change) => { threads = change(threads); },
      idleThreadId: () => idle,
      createId: () => `msg${(ids += 1)}`,
      now: () => NOW,
    });
  }
  async function undo(entryId: string) {
    const result = applyPersonalDataUndo(memory, { entryId, now: NOW });
    memory = result.store;
    if (result.outcome.kind === "undone") chat.undone(entryId);
    return result.outcome;
  }
  launch();
  const target = (key: string) => {
    const field = memory.fields.find((item) => item.key === key)!;
    return { id: field.id, revision: field.revision };
  };
  const cards = () => threads.open.filter((item) => item.question);
  return {
    launch,
    undo,
    repository,
    target,
    cards,
    get chat() { return chat; },
    get service() { return service; },
    threads: () => threads,
    memory: () => memory,
    plain: () => plainPersonalDataFields(memory.fields),
    writes: () => writes,
    field: (key: string) => memory.fields.find((item) => item.key === key),
    setIdle: (next: string | null) => { idle = next; },
    setOpen: (messages: ChatMessage[]) => { threads = { ...threads, open: messages }; },
    fail: (value: boolean) => { failing = value; },
    edit: (key: string, value: string) => {
      memory = buildPersonalDataStore(
        plainPersonalDataFields(memory.fields).map((field) => (field.key === key ? { ...field, value } : field)),
        [], undefined, { current: memory, update: { mode: "keep" }, now: NOW },
      );
    },
    status: async (id: string) => (await repository.read()).suggestions.find((item) => item.id === id)?.status,
    async propose(...candidates: MemorySuggestionCandidate[]) {
      const { added, rejected } = await service.propose(candidates, {});
      expect(rejected).toEqual([]);
      return added.map((item) => item.id);
    },
    /** Lo que hace la app con el texto libre: su mensaje y la tarjeta contestada. */
    async answerInWords(card: ChatMessage, text: string, settle = true) {
      threads = {
        ...threads,
        open: [
          ...threads.open.map((item) => (item.id === card.id
            ? { ...item, question: answerChatQuestion(item.question!, { kind: "free_text", text }, "u9", "t") }
            : item)),
          message("u9", "user", text),
        ],
      };
      if (settle) await chat.answeredInWords(card.id);
    },
    dismiss(card: ChatMessage) {
      threads = {
        ...threads,
        open: threads.open.map((item) => (item.id === card.id ? { ...item, question: dismissChatQuestion(item.question!) } : item)),
      };
      chat.dismissed(card.id);
    },
  };
}

type Setup = ReturnType<typeof setup>;
const origin = (quote: string) => ({ threadId: "old", messageId: "m1", quote });
const past = (s: Setup, key = "Rodilla", quote = "Ya no me duele la rodilla"): MemorySuggestionCandidate => ({
  type: "mark_past", targets: [s.target(key)], change: { endedOn: "2026-12-20" }, origin: origin(quote),
});
const correct = (s: Setup): MemorySuggestionCandidate => ({
  type: "correct", targets: [s.target("Horario")], change: { value: "Por la tarde" }, origin: origin("prefiero entrenar por la tarde"),
});
const merge = (s: Setup): MemorySuggestionCandidate => ({
  type: "merge", targets: [s.target("Lesión"), s.target("Hombro")], change: {}, origin: origin("la rodilla"),
});
const add: MemorySuggestionCandidate = {
  type: "add", targets: [], origin: origin("prefiero entrenar por la tarde"),
  change: { key: "Momento", description: "Cuándo entrena", value: "Por la tarde", kind: "preference" },
};
const optionOf = (card: ChatMessage, label: string) => card.question!.options.indexOf(label);
const statusOf = (s: Setup, card = s.cards()[0]) => suggestionCardStatus(card, s.chat.getState());

describe("la pregunta dice qué va a cambiar", () => {
  const promptOf = async (candidate: (s: Setup) => MemorySuggestionCandidate) => {
    const s = setup();
    await s.propose(candidate(s));
    await s.chat.maybeAsk();
    return s.cards()[0].question!;
  };

  it("una frase por tipo", async () => {
    expect(await promptOf(past)).toMatchObject({
      prompt: "Tengo apuntado: «Rodilla: Le duele la rodilla» (10 sept 2026). ¿Sigue siendo así?",
      options: ["Ya no", "Sigue igual", "Es algo crónico"],
      allow_free_text: true,
    });
    expect((await promptOf((s) => past(s, "Cena", "hoy me salté la cena"))).options).toEqual(["Ya no", "Sigue igual"]);
    expect((await promptOf(() => add)).prompt).toBe("¿Quieres que recuerde esto? «Momento: Por la tarde»");
    expect((await promptOf(correct)).prompt).toBe("Tengo apuntado «Horario: Por la mañana». ¿Lo cambio por «Por la tarde»?");
    expect((await promptOf(merge)).prompt).toBe("Tengo apuntado lo mismo varias veces. ¿Lo junto en «Lesión: Lesión de hombro»?");
  });

  const suggestionFor = (s: Setup, key: string, change: MemorySuggestionCandidate["change"], type: MemorySuggestionCandidate["type"] = "correct") => ({
    id: "s", type, status: "pending", targets: type === "add" ? [] : [s.target(key)], change,
    origin: { ...origin("x"), date: "2026-12-20" }, createdAt: "t", fingerprints: { content: "a", origin: "b" },
  }) as PendingMemorySuggestion;

  it("un rasgo que fue algo puntual tiene su propia frase", () => {
    const s = setup();
    expect(chatMemorySuggestionQuestion(suggestionFor(s, "Hombro", { kind: "event", occurredOn: "2026-12-20" }), s.memory())?.prompt)
      .toBe("Tengo apuntado «Hombro: Tiene mal el hombro». ¿Fue algo puntual del 20 dic 2026?");
  });

  it("si cambian varias cosas a la vez no se pregunta en el chat: se ve en Ajustes", () => {
    const s = setup();
    const both = suggestionFor(s, "Hombro", { value: "Otra cosa", kind: "event", occurredOn: "2026-12-20" });
    expect(chatMemorySuggestionQuestion(both, s.memory())).toBeNull();
  });

  it("nunca pasa del límite, por largo que sea el dato (property-based)", () => {
    fc.assert(fc.property(fc.string({ unit: "grapheme", minLength: 1, maxLength: 400 }), fc.boolean(), (value, adding) => {
      fc.pre(value.trim().length > 0);
      const s = setup();
      s.edit("Horario", `a${"largo ".repeat(60)}`);
      const question = chatMemorySuggestionQuestion(
        suggestionFor(s, "Horario", { value, ...(adding ? { key: "Nuevo", kind: "preference" } : {}) }, adding ? "add" : "correct"), s.memory(),
      );
      if (!question) return;
      expect(Array.from(question.prompt).length).toBeLessThanOrEqual(QUESTION_PROMPT_MAX_CHARS);
      for (const option of question.options) expect(option.label.length).toBeLessThanOrEqual(QUESTION_OPTION_MAX_CHARS);
    }));
  });
});

describe("cuándo se pregunta", () => {
  it("la conversación tiene que estar libre", () => {
    const question = { id: "q", prompt: "¿Sí?", options: ["Sí", "No"], allow_free_text: true, status: "open" as const };
    expect(isConversationFree([message("a", "assistant")])).toBe(true);
    expect(isConversationFree([])).toBe(false);
    expect(isConversationFree([message("a", "assistant"), message("u", "user")])).toBe(false);
    expect(isConversationFree([message("a", "assistant", "", { is_streaming: true })])).toBe(false);
    expect(isConversationFree([message("a", "assistant", "x", { kind: "technical_error" })])).toBe(false);
    expect(isConversationFree([message("a", "assistant", "x", { kind: "health_safety_intervention" })])).toBe(false);
    expect(isConversationFree([message("a", "assistant", "x", { question })])).toBe(false);
    expect(isConversationFree([message("a", "assistant", "x", { question: { ...question, status: "dismissed" } })])).toBe(true);
  });

  it("si la app no está en reposo, espera a la siguiente ocasión", async () => {
    const s = setup();
    await s.propose(past(s));
    s.setIdle(null);
    await s.chat.maybeAsk();
    expect(s.cards()).toHaveLength(0);
    s.setIdle("open");
    await s.chat.maybeAsk();
    expect(s.cards()).toHaveLength(1);
  });

  it("si la conversación se ocupa mientras se prepara, no inserta nada", async () => {
    const s = setup();
    await s.propose(past(s));
    const asking = s.chat.maybeAsk();
    s.setOpen([message("a", "assistant"), message("u", "user")]);
    await asking;
    expect(s.cards()).toHaveLength(0);
  });

  it("como mucho una por apertura, y cada una una sola vez", async () => {
    const s = setup();
    await s.propose(past(s), correct(s));
    await Promise.all([s.chat.maybeAsk(), s.chat.maybeAsk()]);
    expect(s.cards()).toHaveLength(1);
    s.dismiss(s.cards()[0]);
    await s.chat.maybeAsk();
    expect(s.cards()).toHaveLength(1);
    s.launch();
    await s.chat.maybeAsk();
    expect(s.cards().map((card) => card.question!.prompt)).toEqual([
      expect.stringContaining("Rodilla"), expect.stringContaining("Horario"),
    ]);
    s.dismiss(s.cards()[1]);
    s.launch();
    await s.chat.maybeAsk();
    expect(s.cards()).toHaveLength(2);
  });

  it("contestar la de otro día no trae otra detrás", async () => {
    const s = setup();
    await s.propose(past(s), correct(s));
    await s.chat.maybeAsk();
    s.launch();
    await s.chat.answerOption(s.cards()[0].id, 0);
    await s.chat.maybeAsk();
    expect(s.cards()).toHaveLength(1);
  });

  it("una caducada no se pregunta", async () => {
    const s = setup();
    const [id] = await s.propose(correct(s));
    s.edit("Horario", "Por la noche");
    await s.chat.maybeAsk();
    expect(s.cards()).toHaveLength(0);
    expect(await s.status(id)).toBe("expired");
  });
});

describe("contestar con un botón", () => {
  async function asked(candidate: (s: Setup) => MemorySuggestionCandidate = past) {
    const s = setup();
    const [id] = await s.propose(candidate(s));
    await s.chat.maybeAsk();
    return { s, id, card: s.cards()[0] };
  }

  it("aceptar cambia la memoria y ofrece deshacer", async () => {
    const { s, id, card } = await asked();
    await s.chat.answerOption(card.id, optionOf(card, "Ya no"));
    expect(s.field("Rodilla")?.endedOn).toBe("2026-12-20");
    expect(await s.status(id)).toBe("accepted");
    expect(s.cards()[0].question).toMatchObject({ status: "answered", outcome: "applied", answer: { option_index: 0, message_id: card.id } });
    expect(statusOf(s)).toEqual({ tone: "info", text: "Memoria actualizada.", canUndo: true });
    // No hay ningún mensaje del usuario ni nada que enviar.
    expect(s.threads().open.filter((item) => item.role === "user")).toEqual([]);

    await s.chat.undo(card.id);
    expect(s.field("Rodilla")?.endedOn).toBeUndefined();
    expect(s.cards()[0].question?.outcome).toBe("undone");
    expect(statusOf(s)).toMatchObject({ canUndo: false, text: expect.stringContaining("Cambio deshecho") });
    expect(await s.status(id)).toBe("accepted");
  });

  it("«Es algo crónico» y «Sigue igual»", async () => {
    const chronic = await asked();
    await chronic.s.chat.answerOption(chronic.card.id, optionOf(chronic.card, "Es algo crónico"));
    expect(chronic.s.field("Rodilla")).toMatchObject({ kind: "stable", value: "Le duele la rodilla" });
    const same = await asked();
    await same.s.chat.answerOption(same.card.id, optionOf(same.card, "Sigue igual"));
    expect(same.s.writes()).toBe(0);
    expect(same.s.cards()[0].question?.outcome).toBe("kept");
    expect(statusOf(same.s)?.canUndo).toBe(false);
  });

  it("si no se puede guardar, lo dice y se puede volver a intentar", async () => {
    const { s, id, card } = await asked();
    s.fail(true);
    await s.chat.answerOption(card.id, 0);
    expect(statusOf(s)).toMatchObject({ tone: "error" });
    expect(s.cards()[0].question?.status).toBe("open");
    s.fail(false);
    await s.chat.answerOption(card.id, 0);
    expect(await s.status(id)).toBe("accepted");
    expect(statusOf(s)).toMatchObject({ tone: "info", canUndo: true });
  });

  it("si el dato cambió después de preguntar, no toca nada y cierra la tarjeta", async () => {
    const { s, card } = await asked(correct);
    s.edit("Horario", "Por la noche");
    await s.chat.answerOption(card.id, 0);
    expect(s.field("Horario")?.value).toBe("Por la noche");
    expect(s.cards()[0].question).toMatchObject({ status: "dismissed", outcome: "expired" });
  });

  it("pulsar dos veces aplica una", async () => {
    const { s, card } = await asked();
    await Promise.all([s.chat.answerOption(card.id, 0), s.chat.answerOption(card.id, 1)]);
    expect(s.writes()).toBe(1);
    expect(s.cards()[0].question?.outcome).toBe("applied");
  });

  it("deshacer un dato editado después lo explica y no lo pisa", async () => {
    const { s, card } = await asked();
    await s.chat.answerOption(card.id, 0);
    s.edit("Rodilla", "Operado de la rodilla");
    await s.chat.undo(card.id);
    expect(s.field("Rodilla")?.value).toBe("Operado de la rodilla");
    expect(statusOf(s)).toMatchObject({ tone: "error", text: expect.stringContaining("ha cambiado después") });
  });
});

describe("el chat y Ajustes van a una", () => {
  it("respondida o deshecha en Ajustes: la tarjeta se entera", async () => {
    const s = setup();
    const [id] = await s.propose(past(s));
    await s.chat.maybeAsk();
    await s.service.accept(id, "settings");
    await s.chat.sync();
    expect(s.cards()[0].question).toMatchObject({ status: "dismissed", outcome: "applied" });
    await s.undo(memorySuggestionOperationId(id));
    expect(s.cards()[0].question?.outcome).toBe("undone");
  });

  it("cerrar con la ✕ la deja pendiente en Ajustes", async () => {
    const s = setup();
    const [id] = await s.propose(past(s));
    await s.chat.maybeAsk();
    s.dismiss(s.cards()[0]);
    await s.chat.sync();
    expect(await s.status(id)).toBe("pending");
    expect(statusOf(s)?.text).toContain("Ajustes → Memoria");
  });

  it("con texto libre se resuelve sin cambiar la memoria", async () => {
    const s = setup();
    const [id] = await s.propose(past(s));
    await s.chat.maybeAsk();
    await s.answerInWords(s.cards()[0], "Solo cuando corro");
    await s.chat.sync();
    expect(await s.status(id)).toBe("answered");
    expect(s.cards()[0].question?.outcome).toBe("answered");
    expect(s.writes()).toBe(0);
  });

  it("si la app se cierra a medias, al arrancar se repara", async () => {
    const s = setup();
    const [first, second] = await s.propose(past(s), correct(s));
    await s.chat.maybeAsk();
    // Se aplicó, pero la app murió antes de actualizar la tarjeta.
    await s.service.accept(first, "chat");
    s.launch();
    await s.chat.sync();
    expect(s.cards()[0].question?.outcome).toBe("applied");
    // El texto se envió, pero la bandeja no llegó a enterarse.
    await s.chat.maybeAsk();
    await s.answerInWords(s.cards()[1], "Depende del día", false);
    s.launch();
    await s.chat.sync();
    expect(await s.status(second)).toBe("answered");
    const settled = s.threads();
    await s.chat.sync();
    expect(s.threads()).toBe(settled);
  });

  it("al importar una copia, las preguntas abiertas se cierran", async () => {
    const s = setup();
    await s.propose(past(s));
    await s.chat.maybeAsk();
    await resetMemorySuggestions(s.repository, { messagesByThread: normalizeMessagesByThread(s.threads()) });
    await s.chat.sync();
    expect(s.cards()[0].question).toMatchObject({ status: "dismissed", outcome: "expired" });
  });

  it("la tarjeta se lee igual tras reiniciar", async () => {
    const s = setup();
    await s.propose(past(s));
    await s.chat.maybeAsk();
    await s.chat.answerOption(s.cards()[0].id, 0);
    const reloaded = normalizeMessagesByThread(JSON.parse(JSON.stringify(s.threads())));
    expect(reloaded.open[1].question).toEqual(s.cards()[0].question);
  });
});

describe("lo que sale del dispositivo", () => {
  async function conversation(answer?: "button" | "words") {
    const s = setup();
    await s.propose(past(s));
    await s.chat.maybeAsk();
    if (answer === "button") await s.chat.answerOption(s.cards()[0].id, 0);
    if (answer === "words") await s.answerInWords(s.cards()[0], "secreto-frenado");
    else s.setOpen([...s.threads().open, message("u9", "user", "¿Qué entreno hoy?")]);
    return s;
  }
  const sent = (messages: ChatMessage[]) => messagesForProvider(messages).map(withQuestionContext);

  it("la nota viaja en el siguiente mensaje del usuario, que sigue siendo el primero", async () => {
    const s = await conversation("button");
    const messages = sent(s.threads().open);
    expect(messages.map((item) => [item.id, item.role])).toEqual([["u9", "user"]]);
    expect(messages[0].content).toMatch(/^\[Nota de la app, no escrita por el usuario: .*«Ya no».*ya aplicó el cambio.*\]\n\n¿Qué entreno hoy\?$/);
    // Lo guardado no cambia.
    expect(s.threads().open.at(-1)?.content).toBe("¿Qué entreno hoy?");
  });

  it("sin contestar, dice que la memoria no cambió", async () => {
    expect(sent((await conversation()).threads().open)[0].content).toContain("no ha contestado");
  });

  it("un texto frenado por el filtro sanitario tampoco sale dentro de la nota", async () => {
    const s = await conversation("words");
    const messages = sent([...s.threads().open, message("n", "assistant", "aviso", { kind: "health_safety_intervention" }), message("u10", "user", "hola")]);
    expect(JSON.stringify(messages)).not.toContain("secreto-frenado");
    expect(messages[0].content).toContain("con sus propias palabras");
  });

  it("la pregunta no se repasa, no se busca y no se denuncia como respuesta de la IA", async () => {
    const card = (await conversation()).cards()[0];
    expect(recoverableMessages([card])).toEqual([]);
    expect(isReportableAssistantMessage(card)).toBe(false);
  });

  it("una pregunta del modelo con ese origen no se confunde con una de la app", () => {
    const question = { id: "q", prompt: "¿Sí?", options: ["Sí", "No"], allow_free_text: true, status: "open" as const, origin: "consolidation:s1" };
    const fake = message("a", "assistant", "Te pregunto", { question });
    expect(suggestionCardStatus(fake, { busy: false, undoable: new Set(), notice: null })).toBeNull();
    expect(sent([message("u", "user"), fake])[1].role).toBe("assistant");
  });
});

describe("cualquier secuencia (property-based)", () => {
  const step = fc.oneof(
    fc.record({ kind: fc.constantFrom("ask", "launch", "sync", "dismiss", "words", "undo") }),
    fc.record({ kind: fc.constantFrom("chat", "accept", "reject", "undoSettings"), index: fc.nat(2) }),
  );
  it("cada sugerencia se resuelve una vez y la memoria solo cambia en las aceptadas", async () => {
    await fc.assert(fc.asyncProperty(fc.array(step, { maxLength: 14 }), async (steps) => {
      const s = setup();
      const ids = await s.propose(past(s), correct(s), add);
      const final = new Map<string, string>();
      const initial = s.plain();
      for (const action of steps) {
        const index = "index" in action ? action.index : 0;
        const last = s.cards().at(-1);
        if (action.kind === "ask") await s.chat.maybeAsk();
        if (action.kind === "launch") s.launch();
        if (action.kind === "sync") await s.chat.sync();
        if (last && last.question?.status === "open") {
          if (action.kind === "dismiss") s.dismiss(last);
          if (action.kind === "words") await s.answerInWords(last, "Depende");
          if (action.kind === "chat") await s.chat.answerOption(last.id, Math.min(index, last.question.options.length - 1));
        }
        if (last && action.kind === "undo") await s.chat.undo(last.id);
        if (action.kind === "accept") await s.service.accept(ids[index], "settings");
        if (action.kind === "reject") await s.service.reject(ids[index], "settings");
        if (action.kind === "undoSettings") await s.undo(memorySuggestionOperationId(ids[index]));
        for (const id of ids) {
          const status = (await s.status(id))!;
          if (final.has(id)) expect(status).toBe(final.get(id));
          else if (status !== "pending") final.set(id, status);
        }
        expect(s.cards().filter((card) => card.question?.status === "open").length).toBeLessThanOrEqual(1);
      }
      await s.chat.sync();
      const accepted = [...final.values()].filter((status) => status === "accepted").length;
      expect(s.writes()).toBe(accepted);
      if (accepted === 0) expect(s.plain()).toEqual(initial);
      expect(new Set(s.cards().map((card) => card.question?.origin)).size).toBe(s.cards().length);
      for (const card of s.cards()) {
        const status = await s.status(card.question!.origin!.split(":")[1]);
        expect(card.question?.outcome === undefined).toBe(status === "pending");
      }
    }), { numRuns: 150 });
  });
});

