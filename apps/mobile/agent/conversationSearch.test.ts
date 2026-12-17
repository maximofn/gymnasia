import fc from "fast-check";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CONVERSATION_SEARCH_EXCERPT_CHARS,
  CONVERSATION_SEARCH_MAX_RESULTS,
  CONVERSATION_SEARCH_REPLY_CHARS,
  MEMORY_SOURCE_MESSAGE_CHARS,
  readMemorySource,
  searchConversations,
  type StoredConversations,
} from "./conversationSearch";
import type { ChatMessage } from "./chatModel";
import { PersonalDataUnavailableError, type PersonalDataField } from "./personalData";
import { createDetailedAgentToolExecutor } from "./toolExecutor";

let sequence = 0;
function message(role: ChatMessage["role"], content: string, createdAt: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  sequence += 1;
  return { id: `m${sequence}`, role, content, created_at: createdAt, utc_offset_minutes: 60, ...extra };
}

function conversations(messagesByThread: Record<string, ChatMessage[]>): StoredConversations {
  return { threads: Object.keys(messagesByThread).map((id) => ({ id, title: `Chat ${id}` })), messagesByThread };
}

type Result = {
  nota: string;
  encontrados: number;
  coincidencia?: string;
  mensajes: Array<{ fecha: string | null; autor: string; chat: string; texto: string; recortado?: boolean; coincidencia?: string; respuesta_de_coach?: string }>;
};

function search(store: StoredConversations, request: Parameters<typeof searchConversations>[1], options = {}): Result {
  const outcome = searchConversations(store, request, options);
  if (!outcome.ok) throw new Error(outcome.error.message);
  return outcome.value as Result;
}

const texts = (result: Result) => result.mensajes.map((item) => item.texto);

describe("searchConversations", () => {
  it("encuentra en otra conversación sin distinguir mayúsculas, tildes, plurales ni infinitivos", () => {
    const store = conversations({
      a: [message("user", "Me crujen las RODILLAS al hacer sentadillas búlgaras", "2026-12-01T09:30:00.000Z")],
      b: [message("user", "Entreno por la mañana", "2026-12-02T09:30:00.000Z")],
    });
    expect(search(store, { query: "rodilla bulgara" }).mensajes).toEqual([{
      fecha: "2026-12-01 10:30", autor: "usuario", chat: "Chat a", texto: "Me crujen las RODILLAS al hacer sentadillas búlgaras",
    }]);
    expect(texts(search(store, { query: "entrenar" }))).toEqual(["Entreno por la mañana"]);
  });

  it("ignora palabras vacías y no confunde raíces cortas ni números", () => {
    const store = conversations({ a: [
      message("user", "La mesa de casa", "2026-12-01T09:00:00.000Z"),
      message("user", "Peso 700 gramos menos", "2026-12-01T09:01:00.000Z"),
    ] });
    expect(search(store, { query: "mes" }).encontrados).toBe(0);
    expect(search(store, { query: "70" }).encontrados).toBe(0);
    expect(texts(search(store, { query: "qué te dije de la mesa" }))).toEqual(["La mesa de casa"]);
  });

  it("exige todas las palabras y, si ningún mensaje las tiene, avisa de que es parcial", () => {
    const store = conversations({ a: [
      message("user", "Creatina por la noche", "2026-12-01T09:00:00.000Z"),
      message("user", "Creatina con agua", "2026-12-02T09:00:00.000Z"),
    ] });
    const complete = search(store, { query: "creatina noche" });
    expect(texts(complete)).toEqual(["Creatina con agua", "Creatina por la noche"]);
    expect(complete.encontrados).toBe(1);
    expect(complete.coincidencia).toBeUndefined();
    const partial = search(store, { query: "creatina zumo" });
    expect(partial.coincidencia).toBe("parcial");
    expect(partial.nota).toContain("solo alguna");
    expect(texts(partial)).toEqual(["Creatina con agua", "Creatina por la noche"]);
  });

  it("añade los mensajes posteriores que solo tienen parte de las palabras, marcados, y no los anteriores", () => {
    const store = conversations({ a: [
      message("user", "Los días de lluvia no salgo", "2026-08-01T09:00:00.000Z"),
      message("user", "Entreno dos días por semana", "2026-09-05T09:00:00.000Z"),
      message("user", "He pasado a cuatro días", "2026-11-25T09:00:00.000Z"),
    ] });
    const result = search(store, { query: "días entreno" });
    expect(result.mensajes.map((item) => [item.texto, item.coincidencia])).toEqual([
      ["He pasado a cuatro días", "parcial"],
      ["Entreno dos días por semana", undefined],
    ]);
    expect(result.nota).toContain("posteriores");
    // Con una sola palabra de tres no llega a la mitad: sería ruido.
    expect(texts(search(store, { query: "días entreno semana" }))).toEqual(["Entreno dos días por semana"]);
  });

  it("acompaña el mensaje del usuario con lo que Coach le respondió a continuación", () => {
    const at = "2026-12-01T09:00:00.000Z";
    const store = conversations({ a: [
      message("user", "Quiero mejorar el agarre", at),
      message("assistant", `Cuélgate con una toalla. ${"x".repeat(400)}`, "2026-12-01T09:01:00.000Z"),
    ] });
    const [found] = search(store, { query: "agarre" }).mensajes;
    expect(found.respuesta_de_coach).toContain("Cuélgate con una toalla");
    expect(found.respuesta_de_coach?.length).toBeLessThanOrEqual(CONVERSATION_SEARCH_REPLY_CHARS + 2);
    // Si la respuesta ya sale por su cuenta, no se repite.
    const both = search(store, { query: "agarre toalla" });
    expect(both.mensajes.filter((item) => item.respuesta_de_coach)).toEqual([]);
  });

  it("no acompaña con una respuesta que el filtro interceptó, con la de otra pregunta ni con la que Coach ya ve", () => {
    const at = "2026-12-01T09:00:00.000Z";
    const visible = message("assistant", "respuesta que ya ve", at);
    const store = conversations({
      a: [
        message("user", "clave uno", at),
        message("assistant", "texto interceptado", at, {
          kind: "health_safety_intervention", report_context: { origin: "health_safety", provider: "openai" },
        }),
        message("assistant", "otra respuesta", at),
      ],
      b: [message("user", "clave dos", at), message("user", "otra pregunta", at), message("assistant", "respuesta a la otra", at)],
      c: [message("user", "clave tres", at), visible],
    });
    const result = search(store, { query: "clave" }, { currentThreadId: "c", visibleMessageIds: new Set([visible.id]) });
    expect(result.encontrados).toBe(3);
    expect(result.mensajes.every((item) => item.respuesta_de_coach === undefined)).toBe(true);
  });

  it("no repite lo que Coach ya ve, pero sí encuentra la parte anterior del mismo chat", () => {
    const old = message("user", "Quiero correr una maratón", "2026-12-01T09:00:00.000Z");
    const visible = message("user", "¿Y la maratón?", "2026-12-02T09:00:00.000Z");
    const result = search(conversations({ a: [old, visible] }), { query: "maratón" }, {
      currentThreadId: "a", visibleMessageIds: new Set([visible.id]),
    });
    expect(result.mensajes).toMatchObject([{ texto: old.content, chat: "este chat" }]);
  });

  it("filtra por el día civil en que se escribió, con un extremo o con los dos", () => {
    // 23:30 UTC del día 1 es ya el día 2 en la zona en que se escribió.
    const store = conversations({ a: [
      message("user", "uno", "2026-12-01T10:00:00.000Z"),
      message("user", "dos", "2026-12-01T23:30:00.000Z"),
      message("user", "tres", "2026-12-05T10:00:00.000Z"),
      message("user", "sin fecha", "nunca"),
    ] });
    expect(texts(search(store, { from: "2026-12-02", to: "2026-12-02" }))).toEqual(["dos"]);
    expect(texts(search(store, { from: "2026-12-02" }))).toEqual(["tres", "dos"]);
    expect(texts(search(store, { to: "2026-12-01", query: "" }))).toEqual(["uno"]);
  });

  it("rechaza una búsqueda vacía y unas fechas imposibles", () => {
    expect(searchConversations({}, {})).toMatchObject({ ok: false, error: { code: "invalid_search" } });
    expect(searchConversations({}, { query: " ¿? " })).toMatchObject({ ok: false, error: { code: "invalid_search" } });
    expect(searchConversations({}, { from: "2026-02-31" })).toMatchObject({ ok: false, error: { code: "invalid_period" } });
    expect(searchConversations({}, { from: "2026-12-05", to: "2026-12-01" })).toMatchObject({ ok: false, error: { code: "invalid_period" } });
  });

  it("dice que no hay nada sin dar a entender que no se habló", () => {
    const result = search({}, { query: "maratón" });
    expect(result).toMatchObject({ encontrados: 0, mensajes: [] });
    expect(result.nota).toContain("No supongas");
  });

  it("deja fuera avisos, errores, razonamiento, resultados de tools y lo que interceptó el filtro sanitario", () => {
    const at = "2026-12-01T09:00:00.000Z";
    const store = conversations({ a: [
      message("assistant", "clave aviso", at, { kind: "ai_disclosure" as ChatMessage["kind"] }),
      message("system", "clave sistema", at),
      message("user", "clave interceptada antes de enviarse", at),
      message("assistant", "clave intervención", at, { kind: "health_safety_intervention", report_context: { origin: "health_safety" } }),
      message("user", "clave enviada con normalidad", at),
      message("assistant", "clave respuesta bloqueada", at, {
        kind: "health_safety_intervention", report_context: { origin: "health_safety", provider: "openai" },
      }),
      message("assistant", "clave error", at, { kind: "technical_error" }),
      message("assistant", "respuesta normal", at, {
        thinking: "clave pensada",
        googleTurn: { steps: [{ type: "function_result", result: "clave consultada" }] } as unknown as ChatMessage["googleTurn"],
      }),
    ] });
    expect(texts(search(store, { query: "clave" }))).toEqual(["clave enviada con normalidad"]);
  });

  it("limita los resultados a los más recientes y avisa de que hay más", () => {
    const store = conversations({ a: Array.from({ length: 12 }, (_, index) => (
      message("user", `nota ${index}`, `2026-12-${`${index + 1}`.padStart(2, "0")}T09:00:00.000Z`)
    )) });
    const result = search(store, { query: "nota" });
    expect(result.encontrados).toBe(12);
    expect(texts(result)[0]).toBe("nota 11");
    expect(result.mensajes).toHaveLength(CONVERSATION_SEARCH_MAX_RESULTS);
    expect(result.nota).toContain("Hay más mensajes");
  });

  it("recorta un mensaje largo alrededor de lo encontrado", () => {
    const store = conversations({ a: [message("user", `${"relleno ".repeat(300)}maratón ${"final ".repeat(300)}`, "2026-12-01T09:00:00.000Z")] });
    const [found] = search(store, { query: "maratón" }).mensajes;
    expect(found.recortado).toBe(true);
    expect(found.texto).toMatch(/^….*maratón.*…$/s);
    expect(found.texto.length).toBeLessThanOrEqual(CONVERSATION_SEARCH_EXCERPT_CHARS + 2);
  });

  it("property-based: con cualquier texto no falla, respeta los límites y no cambia lo guardado", () => {
    const anyMessage = fc.record({
      role: fc.constantFrom<ChatMessage["role"]>("user", "assistant", "system"),
      content: fc.oneof(fc.string({ unit: "binary", maxLength: 900 }), fc.constant("🏋️".repeat(400))),
      created_at: fc.oneof(fc.constant("2026-12-01T09:00:00.000Z"), fc.string()),
      kind: fc.constantFrom<ChatMessage["kind"]>(undefined, "technical_error", "health_safety_intervention"),
    });
    fc.assert(fc.property(
      fc.array(anyMessage, { maxLength: 25 }),
      fc.string({ unit: "binary", maxLength: 80 }),
      (raw, query) => {
        const store = conversations({ a: raw.map((item, index) => ({ ...item, id: `p${index}` })) });
        const before = JSON.stringify(store);
        const outcome = searchConversations(store, { query, to: "2026-12-31" }, { currentThreadId: "a", visibleMessageIds: new Set(["p0"]) });
        expect(JSON.stringify(store)).toBe(before);
        if (!outcome.ok) return;
        const result = outcome.value as Result;
        expect(result.mensajes.length).toBeLessThanOrEqual(CONVERSATION_SEARCH_MAX_RESULTS);
        for (const item of result.mensajes) {
          expect(item.texto.length).toBeLessThanOrEqual(CONVERSATION_SEARCH_EXCERPT_CHARS + 2);
        }
      },
    ), { numRuns: 300 });
  });

  it("property-based: una palabra de un mensaje siempre lo encuentra, sin importar mayúsculas ni tildes", () => {
    const word = fc.string({ unit: fc.constantFrom(..."abcdeilmnorstuáéíóúñ"), minLength: 1, maxLength: 12 });
    fc.assert(fc.property(word, fc.array(word, { maxLength: 8 }), (wanted, others) => {
      const store = conversations({ a: [message("user", [...others, wanted].join(" "), "2026-12-01T09:00:00.000Z")] });
      const query = wanted.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      expect(search(store, { query }).encontrados).toBe(1);
    }));
  });
});

describe("readMemorySource", () => {
  const thread = [
    message("assistant", "¿Alguna molestia?", "2026-12-01T09:00:00.000Z"),
    message("user", "Sí, la rodilla", "2026-12-01T09:01:00.000Z"),
    message("assistant", "Lo apunto", "2026-12-01T09:02:00.000Z"),
    message("user", "Gracias", "2026-12-01T09:03:00.000Z"),
    message("assistant", "De nada", "2026-12-01T09:04:00.000Z"),
  ];
  const store = conversations({ a: thread });
  const field = (extra: Partial<PersonalDataField>): PersonalDataField => ({ key: "Rodilla", description: "", value: "Molestia", ...extra });
  const linked = (messageId: string, threadId = "a") => field({ origin: "coach", source: { status: "linked", threadId, messageId } });

  it("devuelve el mensaje original con uno anterior y dos siguientes", () => {
    const result = readMemorySource(store, linked(thread[1].id)) as { origen: string; mensajes: Array<Record<string, unknown>> };
    expect(result.origen).toBe("conversacion");
    expect(result.mensajes.map((item) => item.texto)).toEqual(["¿Alguna molestia?", "Sí, la rodilla", "Lo apunto", "Gracias"]);
    expect(result.mensajes.map((item) => item.es_el_origen === true)).toEqual([false, true, false, false]);
  });

  it("distingue cada motivo por el que no hay mensaje y no invalida el dato", () => {
    expect(readMemorySource(store, field({ origin: "user", recordedAt: "2026-12-03T12:00:00.000Z" })))
      .toMatchObject({ origen: "usuario", guardado_el: "2026-12-03" });
    expect(readMemorySource(store, field({}))).toMatchObject({ origen: "desconocido", explicacion: expect.stringContaining("sigue siendo válido") });
    expect(readMemorySource(store, field({ source: { status: "deleted" } }))).toMatchObject({ origen: "borrado", explicacion: expect.stringContaining("sigue siendo válido") });
    expect(readMemorySource(store, linked("perdido"))).toMatchObject({ origen: "no_disponible", explicacion: expect.stringContaining("sigue siendo válido") });
    expect(readMemorySource(store, linked(thread[1].id, "otro"))).toMatchObject({ origen: "no_disponible" });
    expect(readMemorySource({}, linked(thread[1].id))).toMatchObject({ origen: "no_disponible" });
  });

  it("reconoce un dato guardado en el mensaje que se está respondiendo, que aún no está en lo guardado", () => {
    expect(readMemorySource(store, linked("ahora"), { currentMessageId: "ahora" })).toMatchObject({ origen: "mensaje_actual" });
  });

  it("avisa de que los valores anteriores no conservan su origen y recorta un mensaje enorme", () => {
    const long = message("user", "x".repeat(5_000), "2026-12-01T09:00:00.000Z");
    const result = readMemorySource(conversations({ a: [long] }), {
      ...linked(long.id), history: [{ value: "Antes", supersededAt: "2026-12-01T00:00:00.000Z" }],
    }) as { valores_anteriores: string; mensajes: Array<{ texto: string; recortado?: boolean }> };
    expect(result.valores_anteriores).toContain("No se conserva");
    expect(result.mensajes[0].recortado).toBe(true);
    expect(result.mensajes[0].texto).toHaveLength(MEMORY_SOURCE_MESSAGE_CHARS + 1);
  });
});

describe("conexión con la app", () => {
  it("la búsqueda excluye exactamente los mensajes que se envían a Coach", () => {
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    expect(app).toContain("new Set(selectCoachContext(allHistory).map((message) => message.id))");
    expect(app).toContain("options?.visibleMessageIds,");
  });
});

describe("las tools", () => {
  const execute = (loadPersonalData: () => Promise<PersonalDataField[]>) => createDetailedAgentToolExecutor({
    loadPersonalData,
    savePersonalData: async () => {},
    loadMeasurements: async () => [],
    createId: (prefix) => prefix,
    getExerciseImageUrl: () => "",
    submitFeedbackIssue: async () => ({ status: "canceled" }),
  });
  const store = { templates: [], dietByDate: {}, measurements: [] };

  it("devuelven errores que Coach puede corregir, sin tocar nada", async () => {
    const run = execute(async () => []);
    expect(await run("search_past_conversations", {}, { store })).toMatchObject({ isError: true, status: "no_effect" });
    const missing = await run("read_memory_source", { key: "Nada" }, { store });
    expect(JSON.parse(missing.output)).toMatchObject({ error: "not_found", recovery: "choose_alternative" });
    const extra = await run("search_past_conversations", { query: "a", limit: 99 }, { store });
    expect(JSON.parse(extra.output).error).toBe("invalid_tool_arguments");
  });

  it("no confunden una memoria dañada con un dato inexistente", async () => {
    const run = execute(async () => { throw new PersonalDataUnavailableError(); });
    expect(JSON.parse((await run("read_memory_source", { key: "Rodillas" }, { store })).output).error).toBe("memory_unavailable");
  });
});
