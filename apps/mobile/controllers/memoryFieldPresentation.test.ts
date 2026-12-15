import { describe, expect, it } from "vitest";

import {
  civilDateFromLocalDate,
  formatMemoryCivilDate,
  memoryKindHint,
  memoryPastValueText,
  memoryProvenanceText,
  memorySourceText,
} from "./memoryFieldPresentation";

describe("textos del tipo, la fecha y el origen de un dato (GYM-269)", () => {
  it("formatea fechas civiles y deja tal cual lo que no lo es", () => {
    expect(formatMemoryCivilDate("2026-12-01")).toBe("1 dic 2026");
    expect(formatMemoryCivilDate("2026-13-01")).toBe("2026-13-01");
    expect(civilDateFromLocalDate(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });

  it("un dato sin tipo se explica como rasgo", () => {
    expect(memoryKindHint({})).toContain("sigue siendo cierto");
    expect(memoryKindHint({ kind: "event" })).toContain("día concreto");
  });

  it("dice quién escribió el valor y no inventa nada en la memoria antigua", () => {
    const at = new Date(2026, 11, 12, 12).toISOString();
    expect(memoryProvenanceText({ origin: "coach", recordedAt: at })).toBe("Lo guardó el coach el 12 dic 2026.");
    expect(memoryProvenanceText({ origin: "user" })).toBe("Lo escribiste tú.");
    expect(memoryProvenanceText({})).toBeNull();
    expect(memorySourceText({ source: { status: "deleted" } })).toContain("se ha borrado");
    expect(memorySourceText({ source: { status: "linked", threadId: "t", messageId: "m" } })).toBeNull();
  });

  it("describe un valor anterior con la fecha en que dejó de valer", () => {
    const until = new Date(2026, 10, 3, 12).toISOString();
    expect(memoryPastValueText({ value: "Perder grasa", supersededAt: until })).toBe("«Perder grasa», hasta el 3 nov 2026");
  });
});
