/** GYM-301: sugerencias de memoria en Ajustes → Memoria. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { mentionsFoodOrBody } from "../agent/memorySuggestionPresentation";
import { createMemorySuggestionRepository } from "../agent/memorySuggestionRepository";
import { createMemorySuggestionService } from "../agent/memorySuggestionService";
import type { MemorySuggestionCandidate } from "../agent/memorySuggestions";
import {
  applyPersonalDataUndo,
  buildPersonalDataStore,
  plainPersonalDataFields,
  type PersonalDataField,
  type PersonalDataUndoOutcome,
} from "../agent/personalData";
import { createMemorySuggestionPanel } from "./memorySuggestionPanel";

const NOW = Date.parse("2026-12-27T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const SAID = "Ya no me duele la rodilla, hoy me salté la cena y prefiero entrenar por la tarde";
const FIELDS: PersonalDataField[] = [
  { key: "Rodilla", description: "", value: "Le duele la rodilla", kind: "event", occurredOn: "2026-09-10" },
  { key: "Cena", description: "", value: "Se saltó la cena", kind: "event", occurredOn: "2026-09-10" },
  { key: "Horario", description: "", value: "Por la mañana", kind: "preference" },
  { key: "Lesión", description: "", value: "Lesión de hombro" },
  { key: "Hombro", description: "", value: "Tiene mal el hombro" },
];

function setup() {
  let memory = buildPersonalDataStore(FIELDS, []);
  let raw: string | null = null;
  let damaged = false;
  let failing = false;
  let clock = NOW;
  let ids = 0;
  const conversations = {
    threads: [{ id: "t1", title: "Entreno" }] as Array<{ id: string; title: string | null }>,
    messagesByThread: { t1: [{ id: "m1", role: "user" as const, content: SAID, created_at: "2026-12-20T10:00:00Z" }] },
  };
  const repository = createMemorySuggestionRepository({ read: async () => raw, write: async (next) => { raw = next; } });
  const service = createMemorySuggestionService({
    repository,
    memory: {
      read: async () => memory,
      update: async (change) => {
        if (failing) throw new Error("disco lleno");
        memory = change(memory);
      },
    },
    conversations: async () => conversations,
    createId: () => `s${(ids += 1)}`,
    now: () => clock,
  });
  const panel = createMemorySuggestionPanel({
    service,
    inspectMemory: async () => (damaged
      ? { store: null, hasOriginal: false, damage: { kind: "damaged", checksum: "x", fields: [], issues: [] } }
      : { store: memory, damage: null, hasOriginal: false }),
    conversations: () => conversations,
    undo: async (entryId) => {
      const result = applyPersonalDataUndo(memory, { entryId, now: clock });
      memory = result.store;
      return result.outcome as PersonalDataUndoOutcome;
    },
    subscribe: () => () => undefined,
    now: () => clock,
  });
  const target = (key: string) => {
    const field = memory.fields.find((item) => item.key === key)!;
    return { id: field.id, revision: field.revision };
  };
  return {
    panel,
    service,
    conversations,
    target,
    plain: () => plainPersonalDataFields(memory.fields),
    edit: (key: string, value: string) => {
      memory = buildPersonalDataStore(
        plainPersonalDataFields(memory.fields).map((field) => (field.key === key ? { ...field, value } : field)),
        [], undefined, { current: memory, update: { mode: "keep" }, now: clock },
      );
    },
    setRaw: (next: string) => { raw = next; },
    raw: () => raw,
    damage: () => { damaged = true; },
    fail: (value: boolean) => { failing = value; },
    advance: (ms: number) => { clock += ms; },
    async propose(...candidates: MemorySuggestionCandidate[]) {
      const { added, rejected } = await service.propose(candidates, {});
      expect(rejected).toEqual([]);
      await panel.refresh();
      return added.map((item) => item.id);
    },
  };
}

type Setup = ReturnType<typeof setup>;
const origin = (quote: string) => ({ threadId: "t1", messageId: "m1", quote });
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
const actions = (s: Setup, index = 0) => s.panel.getState().pending[index].options.map((option) => option.action);

describe("lo que se enseña", () => {
  it("un hecho pasado: antes, después, frase, conversación y tres botones", async () => {
    const s = setup();
    await s.propose(past(s));
    expect(s.panel.getState().pending).toMatchObject([{
      question: "¿Sigue siendo así?",
      before: [{ key: "Rodilla", value: "Le duele la rodilla", detail: "Hecho puntual · 10 sept 2026" }],
      after: [{ detail: "Hecho puntual · 10 sept 2026 · Ya pasó (20 dic 2026)" }],
      quote: "Ya no me duele la rodilla",
      source: "Entreno · 20 dic 2026",
      options: [
        { label: "Ya no", action: "accept" },
        { label: "Sigue igual", action: "reject" },
        { label: "Es algo crónico", action: "stable" },
      ],
    }]);
  });

  it("no ofrece «Es algo crónico» si habla de comida ni en los demás tipos", async () => {
    const s = setup();
    await s.propose(past(s, "Cena", "hoy me salté la cena"), correct(s), merge(s), add);
    for (const index of [0, 1, 2, 3]) expect(actions(s, index)).toEqual(["accept", "reject"]);
  });

  it("juntar, corregir y añadir", async () => {
    const s = setup();
    await s.propose(merge(s), correct(s), add);
    const [joined, corrected, added] = s.panel.getState().pending;
    expect(joined.before.map((field) => field.key)).toEqual(["Lesión", "Hombro"]);
    expect(joined.after.map((field) => field.value)).toEqual(["Lesión de hombro"]);
    expect([corrected.before[0].value, corrected.after[0].value]).toEqual(["Por la mañana", "Por la tarde"]);
    expect(added.before).toEqual([]);
    expect(added.after).toEqual([{ key: "Momento", value: "Por la tarde", detail: "Preferencia", description: "Cuándo entrena" }]);
  });

  it("rebajar un rasgo a hecho puntual tiene su propia pregunta", async () => {
    const s = setup();
    await s.propose({
      type: "correct", targets: [s.target("Hombro")], change: { kind: "event", occurredOn: "2026-12-20" }, origin: origin("la rodilla"),
    });
    expect(s.panel.getState().pending[0]).toMatchObject({
      question: "¿Fue algo puntual del 20 dic 2026?",
      before: [{ detail: "Rasgo" }],
      after: [{ detail: "Hecho puntual · 20 dic 2026" }],
    });
  });

  it("reconoce comida y cuerpo sin confundir otras frases", () => {
    for (const text of ["me salté la cena", "Come poco", "como poco", "Desayunó tarde", "se ve gordo", "peso 80", "atracón", "me noto hinchado"]) {
      expect(mentionsFoodOrBody(text), text).toBe(true);
    }
    for (const text of ["le duele la rodilla como siempre", "comienza el lunes", "usa pesas", "lesión de hombro", "el comité"]) {
      expect(mentionsFoodOrBody(text), text).toBe(false);
    }
  });
});

describe("responder y deshacer", () => {
  it("aceptar la quita de pendientes, la apunta como aplicada y deshacer devuelve todo", async () => {
    const s = setup();
    const before = s.plain();
    const [id] = await s.propose(past(s));
    await s.panel.resolve(id, "accept");
    expect(s.panel.getState()).toMatchObject({ pending: [], busy: false, notice: { tone: "info" } });
    const [applied] = s.panel.getState().applied;
    expect(applied.before[0].detail).not.toContain("Ya pasó");
    expect(applied.after[0].detail).toContain("Ya pasó");
    await s.panel.undo(applied.entryId);
    expect(s.plain()).toEqual(before);
    // Deshacer no reabre la sugerencia.
    expect(s.panel.getState()).toMatchObject({ pending: [], applied: [] });
    expect((await s.service.propose([past(s)], {})).added).toEqual([]);
  });

  it("rechazar no cambia nada ni aparece como aplicada", async () => {
    const s = setup();
    const before = s.plain();
    const [id] = await s.propose(correct(s));
    await s.panel.resolve(id, "reject");
    expect(s.plain()).toEqual(before);
    expect(s.panel.getState()).toMatchObject({ pending: [], applied: [] });
  });

  it("si el dato cambió después, deshacer lo explica y no toca nada", async () => {
    const s = setup();
    const [id] = await s.propose(correct(s));
    await s.panel.resolve(id, "accept");
    s.edit("Horario", "A mediodía");
    const before = s.plain();
    await s.panel.undo(s.panel.getState().applied[0].entryId);
    expect(s.plain()).toEqual(before);
    expect(s.panel.getState().notice).toMatchObject({ tone: "error", text: expect.stringContaining("ha cambiado después") });
  });

  it("a los 7 días deja de ofrecerse deshacer", async () => {
    const s = setup();
    const [id] = await s.propose(past(s));
    await s.panel.resolve(id, "accept");
    const [{ entryId }] = s.panel.getState().applied;
    s.advance(7 * DAY);
    await s.panel.undo(entryId);
    expect(s.panel.getState()).toMatchObject({ applied: [], notice: { tone: "error" } });
  });

  it("si no se puede guardar, sigue pendiente y se puede repetir", async () => {
    const s = setup();
    const [id] = await s.propose(past(s));
    s.fail(true);
    await s.panel.resolve(id, "accept");
    expect(s.panel.getState()).toMatchObject({ pending: [{ id }], busy: false, notice: { tone: "error" } });
    s.fail(false);
    await s.panel.resolve(id, "accept");
    expect(s.panel.getState().pending).toEqual([]);
  });

  it("una pulsación doble solo cuenta una vez", async () => {
    const s = setup();
    const [id] = await s.propose(past(s));
    await Promise.all([s.panel.resolve(id, "accept"), s.panel.resolve(id, "reject")]);
    expect(s.panel.getState()).toMatchObject({ applied: [{}], notice: { tone: "info" } });
  });

  it("si el dato cambió mientras tanto, avisa y no lo toca", async () => {
    const s = setup();
    const [id] = await s.propose(correct(s));
    s.edit("Horario", "A mediodía");
    const before = s.plain();
    await s.panel.resolve(id, "accept");
    expect(s.plain()).toEqual(before);
    expect(s.panel.getState()).toMatchObject({ pending: [], notice: { tone: "error" } });
  });
});

describe("lo que no se enseña", () => {
  it("las caducadas, por dato cambiado o conversación borrada", async () => {
    const s = setup();
    await s.propose(correct(s), past(s));
    s.edit("Horario", "A mediodía");
    await s.panel.refresh();
    expect(s.panel.getState().pending.map((item) => item.type)).toEqual(["mark_past"]);
    s.conversations.threads = [];
    await s.panel.refresh();
    expect(s.panel.getState().pending).toEqual([]);
  });

  it("nada con la memoria dañada; con la bandeja ilegible, solo lo aplicado y sin sobrescribirla", async () => {
    const s = setup();
    const [id] = await s.propose(past(s));
    await s.panel.resolve(id, "accept");
    s.setRaw("{");
    await s.panel.refresh();
    expect(s.panel.getState()).toMatchObject({ pending: [], applied: [{}] });
    expect(s.raw()).toBe("{");
    s.damage();
    await s.panel.refresh();
    expect(s.panel.getState()).toMatchObject({ pending: [], applied: [] });
  });
});

it("con cualquier orden de respuestas, cada sugerencia se resuelve una vez y solo aceptar cambia la memoria", async () => {
  const step = fc.record({ index: fc.nat(3), action: fc.constantFrom("accept" as const, "reject" as const, "stable" as const, "undo" as const) });
  await fc.assert(fc.asyncProperty(fc.array(step, { maxLength: 12 }), async (steps) => {
    const s = setup();
    const initial = s.plain();
    const ids = await s.propose(past(s), correct(s), merge(s), add);
    for (const { index, action } of steps) {
      const { pending, applied } = s.panel.getState();
      const before = s.plain();
      if (action === "undo") {
        if (applied[index]) await s.panel.undo(applied[index].entryId);
        continue;
      }
      const shown = pending.find((item) => item.id === ids[index]);
      const wasOffered = shown?.options.some((option) => option.action === action);
      await s.panel.resolve(ids[index], action);
      if (!wasOffered || action === "reject") expect(s.plain()).toEqual(before);
      else expect(s.plain()).not.toEqual(before);
      if (wasOffered) expect(s.panel.getState().pending.some((item) => item.id === ids[index])).toBe(false);
    }
    // Deshaciendo todo lo aplicado se vuelve al principio.
    while (s.panel.getState().applied.length > 0) await s.panel.undo(s.panel.getState().applied[0].entryId);
    expect(s.plain()).toEqual(initial);
  }), { numRuns: 100, seed: 301 });
});
