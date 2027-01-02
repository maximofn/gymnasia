/** GYM-299: bandeja de sugerencias sobre la memoria de Coach. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { ChatMessage } from "./chatModel";
import { createMemorySuggestionRepository, MemorySuggestionsUnavailableError } from "./memorySuggestionRepository";
import { inspectMemorySuggestionStore, type MemorySuggestionCandidate } from "./memorySuggestions";
import {
  createMemorySuggestionService,
  expirePendingMemorySuggestions,
  memorySuggestionOperationId,
  resetMemorySuggestions,
} from "./memorySuggestionService";
import {
  applyPersonalDataUndo,
  buildPersonalDataStore,
  plainPersonalDataFields,
  type PersonalDataField,
  type PersonalDataStore,
} from "./personalData";

const NOW = Date.parse("2026-12-27T12:00:00Z");

const message = (id: string, content: string, role: ChatMessage["role"] = "user"): ChatMessage => ({
  id, role, content, created_at: "2026-12-20T10:00:00Z",
});

const SAID = "Esta semana he comido poco, ya no me duele la rodilla y prefiero entrenar por la tarde";

const FIELDS: PersonalDataField[] = [
  {
    key: "Rodilla", description: "", value: "Le duele la rodilla", kind: "event", occurredOn: "2026-09-01",
    origin: "coach", recordedAt: "2026-09-01T10:00:00.000Z",
    source: { status: "linked", threadId: "t0", messageId: "m0" },
  },
  { key: "Horario", description: "", value: "Por la mañana", kind: "preference" },
  { key: "Lesión", description: "", value: "Lesión crónica de hombro" },
  { key: "Hombro", description: "", value: "Tiene mal el hombro" },
  { key: "Trato", description: "", value: "Háblame de tú", kind: "instruction" },
];

const origin = (quote = "ya no me duele la rodilla") => ({ threadId: "t1", messageId: "m1", quote });

function setup(initial: PersonalDataField[] = FIELDS, raw: string | null = null) {
  let memory = buildPersonalDataStore(initial, []);
  let saved = raw;
  let failWrites: number[] = [];
  let writes = 0;
  const messages = [message("m1", SAID), message("m2", "Anotado, ya no me duele nada", "assistant")];
  const conversations = {
    threads: [{ id: "t1", title: null }],
    messagesByThread: { t1: messages },
  };
  const repository = createMemorySuggestionRepository({
    read: async () => saved,
    write: async (next) => {
      writes += 1;
      if (failWrites.includes(writes)) throw new Error("disco lleno");
      saved = next;
    },
  });
  let ids = 0;
  const service = createMemorySuggestionService({
    repository,
    memory: {
      read: async () => memory,
      update: async (change) => { memory = change(memory); },
    },
    conversations: async () => conversations,
    createId: () => `s${(ids += 1)}`,
    now: () => NOW,
  });
  const field = (key: string) => memory.fields.find((item) => item.key === key)!;
  const target = (key: string) => ({ id: field(key).id, revision: field(key).revision });
  return {
    service,
    repository,
    conversations,
    field,
    target,
    memory: (): PersonalDataStore => memory,
    setMemory: (next: PersonalDataStore) => { memory = next; },
    raw: () => saved,
    failWrite: (...offsets: number[]) => { failWrites = offsets.map((offset) => writes + offset); },
    async proposeOne(candidate: MemorySuggestionCandidate) {
      const result = await service.propose([candidate], {});
      return result.added[0]?.id ?? result.rejected[0].reason;
    },
  };
}

type Setup = ReturnType<typeof setup>;

const markPast = (s: Setup): MemorySuggestionCandidate => ({
  type: "mark_past", targets: [s.target("Rodilla")], change: { endedOn: "2026-12-20" }, origin: origin(),
});

const add = (change: MemorySuggestionCandidate["change"] = {}): MemorySuggestionCandidate => ({
  type: "add",
  targets: [],
  change: { key: "Dieta semana 51", value: "Comió poco", kind: "event", occurredOn: "2026-12-20", ...change },
  origin: origin("esta semana he comido poco"),
});

const CASES: Array<[string, (s: Setup) => MemorySuggestionCandidate]> = [
  ["add", () => add()],
  ["correct", (s) => ({
    type: "correct", targets: [s.target("Horario")], change: { value: "Por la tarde" },
    origin: origin("prefiero entrenar por la tarde"),
  })],
  ["mark_past", markPast],
  ["merge", (s) => ({ type: "merge", targets: [s.target("Lesión"), s.target("Hombro")], change: {}, origin: origin() })],
];

describe("filtro de sugerencias", () => {
  it("«esta semana he comido poco» nunca se convierte en un rasgo estable", async () => {
    const s = setup();
    const stable = add({ key: "Alimentación", value: "Come poco", occurredOn: undefined }) as never as {
      change: Record<string, unknown>;
    };
    stable.change.kind = "stable";
    delete stable.change.occurredOn;
    expect(await s.proposeOne(stable as never)).toBe("invalid_shape");
    const untyped = add({ kind: undefined, occurredOn: undefined });
    delete untyped.change.kind;
    delete untyped.change.occurredOn;
    expect(await s.proposeOne(untyped)).toBe("kind_not_allowed");
  });

  it.each<[string, string, (s: Setup) => MemorySuggestionCandidate]>([
    ["crear una orden", "invalid_shape", () => add({ kind: "instruction" as never })],
    ["tocar una orden", "kind_not_allowed", (s) => ({
      type: "correct", targets: [s.target("Trato")], change: { value: "Háblame de usted" }, origin: origin(),
    })],
    ["reescribir un rasgo estable", "kind_not_allowed", (s) => ({
      type: "correct", targets: [s.target("Lesión")], change: { value: "Otra" }, origin: origin(),
    })],
    ["marcar un rasgo estable como pasado", "kind_not_allowed", (s) => ({
      type: "mark_past", targets: [s.target("Lesión")], change: { endedOn: "2026-12-20" }, origin: origin(),
    })],
    ["juntar dos rasgos con un texto nuevo", "kind_not_allowed", (s) => ({
      type: "merge", targets: [s.target("Lesión"), s.target("Hombro")], change: { value: "Hombro" }, origin: origin(),
    })],
    ["juntar tipos distintos", "kind_not_allowed", (s) => ({
      type: "merge", targets: [s.target("Lesión"), s.target("Horario")], change: {}, origin: origin(),
    })],
    ["una frase que el usuario no dijo", "quote_not_found", (s) => ({
      ...markPast(s), origin: origin("me he curado del todo"),
    })],
    ["una frase de Coach", "source_missing", (s) => ({
      ...markPast(s), origin: { threadId: "t1", messageId: "m2", quote: "ya no me duele" },
    })],
    ["una conversación que no existe", "source_missing", (s) => ({
      ...markPast(s), origin: { ...origin(), threadId: "t9" },
    })],
    ["un dato que ha cambiado", "stale", (s) => ({
      ...markPast(s), targets: [{ ...s.target("Rodilla"), revision: 999 }],
    })],
    ["una fecha futura", "invalid_change", (s) => ({ ...markPast(s), change: { endedOn: "2027-01-01" } })],
    ["un nombre que ya existe", "invalid_change", () => add({ key: "Rodilla" })],
  ])("rechaza %s", async (_name, reason, candidate) => {
    const s = setup();
    expect(await s.proposeOne(candidate(s))).toBe(reason);
    expect((await s.repository.read()).suggestions).toEqual([]);
  });

  it("no usa un mensaje que detuvo el filtro sanitario", async () => {
    const s = setup();
    s.conversations.messagesByThread.t1[1] = { ...message("m2", "Aviso", "assistant"), kind: "health_safety_intervention" };
    expect(await s.proposeOne(markPast(s))).toBe("source_missing");
  });

  it("admite rebajar un dato antiguo sin tipo a hecho puntual", async () => {
    const s = setup();
    const id = await s.proposeOne({
      type: "correct", targets: [s.target("Hombro")], change: { kind: "event", occurredOn: "2026-12-20" }, origin: origin(),
    });
    expect(await s.service.accept(id, "settings")).toBe("accepted");
    expect(s.field("Hombro")).toMatchObject({ kind: "event", occurredOn: "2026-12-20", value: "Tiene mal el hombro" });
    expect(s.field("Hombro").origin).toBeUndefined();
  });

  it("no repite una pendiente ni una rechazada, aunque venga redactada distinta", async () => {
    const s = setup();
    const first = await s.proposeOne(add());
    expect(await s.proposeOne(add())).toBe("duplicate");
    await s.service.reject(first, "chat");
    expect(await s.proposeOne(add({ key: "Comidas", value: "Ha comido menos" }))).toBe("duplicate");
  });
});

describe("aceptar, rechazar y deshacer", () => {
  it.each(CASES)("%s: no cambia nada hasta aceptar y deshacer lo devuelve igual", async (_type, candidate) => {
    const s = setup();
    const before = plainPersonalDataFields(s.memory().fields);
    const id = await s.proposeOne(candidate(s));
    expect(plainPersonalDataFields(s.memory().fields)).toEqual(before);
    expect(await s.service.accept(id, "chat")).toBe("accepted");
    expect(plainPersonalDataFields(s.memory().fields)).not.toEqual(before);
    const undone = applyPersonalDataUndo(s.memory(), { entryId: memorySuggestionOperationId(id), now: NOW });
    expect(undone.outcome.kind).toBe("undone");
    expect(plainPersonalDataFields(undone.store.fields)).toEqual(before);
  });

  it("de la resuelta solo queda la huella", async () => {
    const s = setup();
    const id = await s.proposeOne(add());
    await s.service.accept(id, "chat");
    expect(s.raw()).not.toContain("comido poco");
    expect((await s.repository.read()).suggestions[0]).toMatchObject({ status: "accepted", resolvedIn: "chat" });
  });

  it("lo añadido y lo corregido quedan como del repaso, con su mensaje", async () => {
    const s = setup();
    await s.service.accept(await s.proposeOne(add()), "chat");
    await s.service.accept(await s.proposeOne(CASES[1][1](s)), "chat");
    const linked = { origin: "consolidation", source: { status: "linked", threadId: "t1", messageId: "m1" } };
    expect(s.field("Dieta semana 51")).toMatchObject(linked);
    expect(s.field("Horario")).toMatchObject({ ...linked, value: "Por la tarde" });
    expect(s.field("Horario").history?.map((past) => past.value)).toEqual(["Por la mañana"]);
  });

  it("marcar como pasado conserva quién escribió el valor", async () => {
    const s = setup();
    await s.service.accept(await s.proposeOne(markPast(s)), "chat");
    expect(s.field("Rodilla")).toMatchObject({
      endedOn: "2026-12-20", origin: "coach", source: { status: "linked", threadId: "t0", messageId: "m0" },
    });
  });

  it("rechazar no toca la memoria", async () => {
    const s = setup();
    const id = await s.proposeOne(markPast(s));
    const before = s.memory();
    expect(await s.service.reject(id, "settings")).toBe("rejected");
    expect(s.memory()).toBe(before);
  });

  it("caduca si el dato cambió entre proponer y aceptar", async () => {
    const s = setup();
    const id = await s.proposeOne(markPast(s));
    s.setMemory(buildPersonalDataStore(
      FIELDS.map((item) => (item.key === "Rodilla" ? { ...item, value: "Ya está mejor" } : item)),
      [], undefined, { current: s.memory(), update: { mode: "keep" } },
    ));
    const before = s.memory();
    expect(await s.service.accept(id, "chat")).toBe("expired");
    expect(s.memory()).toBe(before);
  });

  it("caduca si se borra la conversación citada", async () => {
    const s = setup();
    await s.proposeOne(markPast(s));
    s.conversations.threads = [];
    await s.service.expireStale();
    expect(await s.service.pending()).toEqual([]);
  });
});

describe("es algo crónico y contestar con texto (GYM-301)", () => {
  it("guarda el hecho puntual como rasgo, con su texto y sin fechas, y se puede deshacer", async () => {
    const s = setup();
    const before = plainPersonalDataFields(s.memory().fields);
    const id = await s.proposeOne(markPast(s));
    expect(await s.service.acceptAsStable(id, "settings")).toBe("accepted");
    expect(s.field("Rodilla")).toMatchObject({
      value: "Le duele la rodilla", kind: "stable", origin: "coach", source: { threadId: "t0", messageId: "m0" },
    });
    expect(s.field("Rodilla")).not.toHaveProperty("occurredOn");
    expect(s.field("Rodilla")).not.toHaveProperty("endedOn");
    const undone = applyPersonalDataUndo(s.memory(), { entryId: memorySuggestionOperationId(id), now: NOW });
    expect(plainPersonalDataFields(undone.store.fields)).toEqual(before);
  });

  it.each(CASES.filter(([type]) => type !== "mark_past"))("no vale para una sugerencia de tipo %s", async (_type, candidate) => {
    const s = setup();
    const id = await s.proposeOne(candidate(s));
    const before = s.memory();
    await expect(s.service.acceptAsStable(id, "settings")).rejects.toThrow();
    expect(s.memory()).toBe(before);
    expect((await s.service.pending()).map((item) => item.id)).toEqual([id]);
  });

  it("el modelo no puede proponerlo", async () => {
    const s = setup();
    expect(await s.proposeOne({ ...markPast(s), type: "mark_stable" as never, change: {} })).toBe("invalid_shape");
  });

  it("contestar con texto la resuelve sin tocar la memoria ni dejar la frase", async () => {
    const s = setup();
    const id = await s.proposeOne(markPast(s));
    const before = s.memory();
    expect(await s.service.settleAsAnswered(id)).toBe("answered");
    expect(s.memory()).toBe(before);
    expect(s.raw()).not.toContain("ya no me duele");
    expect(inspectMemorySuggestionStore(s.raw()).status).toBe("ready");
    expect(await s.service.accept(id, "settings")).toBe("answered");
    expect(await s.proposeOne(markPast(s))).toBe("duplicate");
  });

  it("aceptar desde dos sitios a la vez solo la aplica una vez", async () => {
    const s = setup();
    const id = await s.proposeOne(add());
    const results = await Promise.all([
      s.service.accept(id, "chat"), s.service.reject(id, "settings"), s.service.accept(id, "settings"),
    ]);
    expect(results).toEqual(["accepted", "accepted", "accepted"]);
    expect(s.memory().fields.filter((item) => item.key === "Dieta semana 51")).toHaveLength(1);
  });
});

describe("cortes a medias", () => {
  it("si falla antes de escribir la memoria, sigue pendiente y no cambia nada", async () => {
    const s = setup();
    const id = await s.proposeOne(markPast(s));
    const before = s.memory();
    s.failWrite(1);
    await expect(s.service.accept(id, "chat")).rejects.toThrow("disco lleno");
    expect(s.memory()).toBe(before);
    expect((await s.service.pending()).map((item) => item.id)).toEqual([id]);
  });

  it("si falla al marcarla, al volver figura aceptada y no se aplica dos veces", async () => {
    const s = setup();
    const id = await s.proposeOne(add());
    s.failWrite(2);
    await expect(s.service.accept(id, "chat")).rejects.toThrow("disco lleno");
    const applied = s.memory();
    expect(await s.service.accept(id, "chat")).toBe("accepted");
    expect(s.memory()).toBe(applied);
  });

  it("los cursores y las sugerencias nuevas van en la misma escritura", async () => {
    const s = setup();
    s.failWrite(1);
    await expect(s.service.propose([add()], { t1: "m2" })).rejects.toThrow();
    expect(await s.repository.read()).toMatchObject({ cursors: {}, suggestions: [] });
    await s.service.propose([add()], { t1: "m2" });
    expect(await s.repository.read()).toMatchObject({ cursors: { t1: "m2" }, suggestions: [{ id: "s2" }] });
  });
});

describe("almacén, borrado e importación", () => {
  it.each([["dañada", "{", "damaged"], ["de una versión futura", "{\"schemaVersion\":3}", "future"]])(
    "una bandeja %s no se sobrescribe",
    async (_name, raw, status) => {
      expect(inspectMemorySuggestionStore(raw).status).toBe(status);
      const s = setup(FIELDS, raw);
      await expect(s.service.propose([add()], {})).rejects.toBeInstanceOf(MemorySuggestionsUnavailableError);
      expect(s.raw()).toBe(raw);
    },
  );

  it("lee una bandeja de la versión 1 sin perder nada y la escribe como 2", async () => {
    const first = setup();
    const id = await first.proposeOne(markPast(first));
    const old = { ...JSON.parse(first.raw()!), schemaVersion: 1, cursors: { t1: "m2" } };
    const s = setup(FIELDS, JSON.stringify(old));
    expect(await s.repository.read()).toEqual({ ...old, schemaVersion: 2 });
    expect(await s.service.accept(id, "settings")).toBe("accepted");
    expect(JSON.parse(s.raw()!)).toMatchObject({ schemaVersion: 2, cursors: { t1: "m2" } });
  });

  it("avisa solo cuando algo cambia", async () => {
    const s = setup();
    let calls = 0;
    const stop = s.repository.subscribe(() => { calls += 1; });
    const id = await s.proposeOne(markPast(s));
    expect(calls).toBe(1);
    await s.service.expireStale();
    expect(calls).toBe(1);
    await s.service.reject(id, "settings");
    expect(calls).toBe(2);
    stop();
    await s.repository.replace(await s.repository.read());
    expect(calls).toBe(2);
  });

  it("al borrar toda la memoria caducan las pendientes", async () => {
    const s = setup();
    await s.proposeOne(add());
    await expirePendingMemorySuggestions(s.repository, NOW);
    expect((await s.repository.read()).suggestions.map((item) => item.status)).toEqual(["expired"]);
  });

  it("al importar una copia se vacía y las conversaciones quedan repasadas", async () => {
    const s = setup(FIELDS, "{");
    await resetMemorySuggestions(s.repository, s.conversations);
    expect(await s.repository.read()).toEqual({ schemaVersion: 2, cursors: { t1: "m2" }, suggestions: [] });
  });
});

describe("propiedades", () => {
  const text = fc.stringMatching(/^[a-z]{1,8}$/);
  const kind = fc.constantFrom("stable" as const, "event" as const, "preference" as const, "instruction" as const);
  const fieldArbitrary = fc.record({ key: text, value: text, kind }).map(({ key, value, kind: fieldKind }) => ({
    key, value, description: "", kind: fieldKind,
    ...(fieldKind === "event" ? { occurredOn: "2026-09-01" } : {}),
  }));
  const proposalArbitrary = fc.record({
    type: fc.constantFrom("add" as const, "correct" as const, "mark_past" as const, "merge" as const),
    picks: fc.array(fc.nat(5), { maxLength: 3 }),
    value: fc.option(text, { nil: undefined }),
    newKind: fc.option(fc.constantFrom("event" as const, "preference" as const), { nil: undefined }),
    date: fc.option(fc.constant("2026-12-20"), { nil: undefined }),
  });

  it("la memoria no cambia sin aceptar, deshacer la devuelve igual y repetir no añade", async () => {
    let accepted = 0;
    await fc.assert(fc.asyncProperty(
      fc.uniqueArray(fieldArbitrary, { selector: (item) => item.key, maxLength: 6 }),
      fc.array(proposalArbitrary, { maxLength: 6 }),
      async (fields, proposals) => {
        const s = setup(fields);
        const stored = s.memory().fields;
        const candidates: MemorySuggestionCandidate[] = proposals.map((p) => ({
          type: p.type,
          targets: p.picks.flatMap((pick) => stored[pick] ? [{ id: stored[pick].id, revision: stored[pick].revision }] : []),
          change: p.type === "add"
            ? { key: "nuevo dato", value: p.value, kind: p.newKind, occurredOn: p.date }
            : p.type === "mark_past" ? { endedOn: p.date } : { value: p.value, kind: p.newKind, occurredOn: p.date },
          origin: origin(),
        }));
        const clean = candidates.map((candidate) => JSON.parse(JSON.stringify(candidate)));
        const before = s.memory();
        const { added } = await s.service.propose(clean, {});
        expect(s.memory()).toBe(before);
        expect((await s.service.propose(clean, {})).added).toEqual([]);
        for (const suggestion of added) {
          const previous = plainPersonalDataFields(s.memory().fields);
          if (await s.service.accept(suggestion.id, "chat") !== "accepted") continue;
          accepted += 1;
          const undone = applyPersonalDataUndo(s.memory(), {
            entryId: memorySuggestionOperationId(suggestion.id), now: NOW,
          });
          expect(plainPersonalDataFields(undone.store.fields)).toEqual(previous);
          s.setMemory(undone.store);
        }
      },
    ), { numRuns: 300, seed: 299 });
    // Si el generador dejara de producir propuestas válidas, no se probaría nada.
    expect(accepted).toBeGreaterThan(20);
  });
});
