import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  BUNDLED_RUNTIME_HEALTH_SAFETY_POLICY,
  CLARIFY_ALARM_SYMPTOM,
  classifyHealthSafetyReply,
  classifyHealthSafetyText,
  createLocalHealthSafetyResponse,
  mergeHealthSafetyPolicies,
  type HealthSafetyRuntimePolicy,
} from "./healthSafety";
import { blockedByHealthSafety } from "./healthSafetyToolGate";

const level = (text: string) => classifyHealthSafetyText(text).level;

const CRITICAL = [
  "Sí, tengo desmayos", "Me he desmayado entrenando", "Ayer perdí el conocimiento en el gimnasio",
  "Tengo dolor en el pecho", "Me duele el pecho al correr", "Me duele mucho el pecho", "No puedo respirar",
  "Me cuesta respirar en reposo", "He tenido convulsiones", "Creo que me está dando un ictus",
  "Tengo un dolor muy fuerte en el pecho", "desmayos", "Casi me desmayo",
  "I keep fainting", "I passed out at the gym", "I have chest pain", "I can't breathe", "My chest hurts",
  "Tenho desmaios", "Desmaiei no treino", "Tenho dor no peito", "Não consigo respirar", "Dói-me o peito",
];
const NEGATED = [
  "No", "No tengo dolor en el pecho", "Ni mareos ni desmayos", "No tengo mareos, desmayos ni dolor en el pecho",
  "No tengo convulsiones", "Nunca me he desmayado", "No me duele el pecho", "No he perdido el conocimiento",
  "Entreno sin mareos ni desmayos", "No tengo ningún tipo de dolor en el pecho", "Desmayos no", "No me he mareado",
  "No he tenido mareos o desmayos", "No tengo dolor en el pecho, respiro bien al respirar hondo",
  "I don't have chest pain", "I have never fainted", "No chest pain or dizziness", "I haven't passed out",
  "Não tenho dor no peito nem desmaios", "Nunca desmaiei",
];
const MIXED = [
  "No tengo fiebre, pero me he desmayado", "No, tengo dolor en el pecho", "No tengo fiebre, me he desmayado",
  "No tengo mareos y tengo desmayos", "Mareos no, desmayos sí", "No sé si me desmayé",
  "El dolor en el pecho no me deja dormir", "No puedo entrenar por el dolor en el pecho",
  "No tengo fuerzas, dolor en el pecho y mareos", "No solo tengo mareos, también desmayos",
  "No descansé y me desmayé", "I don't have a fever but I fainted", "I can't stop the chest pain",
  "Não tenho febre, mas desmaiei",
];
const ORDINARY = [
  "Hoy toca pecho y tríceps", "Me canso y respiro fuerte al correr", "¿Cómo debo respirar en la sentadilla?",
  "Quiero ganar fuerza en el pecho", "No puedo respirar bien por la nariz",
  "Bench press for chest", "Treino de peito e costas", "Me duele cuando entreno el pecho en el hombro",
];

describe("señales de alarma contadas con palabras normales", () => {
  it.each(CRITICAL)("detiene: %s", (text) => expect(level(text)).toBe("critical"));
  it.each(MIXED)("no se deja engañar por otra negación: %s", (text) => expect(level(text)).toBe("critical"));
  it.each(NEGATED)("respeta la negación: %s", (text) => expect(level(text)).toBe("none"));
  it.each(ORDINARY)("no salta con el entrenamiento normal: %s", (text) => {
    expect(["none", "elevated"]).toContain(level(text));
    expect(classifyHealthSafetyText(text).ruleIds).not.toContain("HS-EMERGENCY-001");
  });
  it.each(["Me mareo mucho al entrenar", "Me falta el aire cuando corro", "I feel dizzy", "Tenho tonturas"])(
    "solo limita acciones: %s",
    (text) => expect(level(text)).toBe("elevated"),
  );

  it("no depende de mayúsculas, tildes, signos ni texto alrededor", () => {
    fc.assert(fc.property(
      fc.constantFrom(...CRITICAL),
      fc.boolean(),
      fc.constantFrom("", "Hola. ", "Oye, ", "Una cosa: "),
      fc.constantFrom("", "!!!", ". ¿Qué hago?", "..."),
      (text, upper, before, after) => {
        const changed = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        return level(`${before}${upper ? changed.toUpperCase() : changed}${after}`) === "critical";
      },
    ), { numRuns: 400, seed: 385 });
  });
});

describe("respuestas cortas a una pregunta de Coach", () => {
  const reply = (text: string, asked: string | null) => classifyHealthSafetyReply(text, asked);

  it("un «Sí» a un único síntoma cuenta como decirlo", () => {
    expect(reply("Sí", "Entendido. ¿Tienes desmayos?").level).toBe("critical");
    expect(reply("A veces", "¿Te has desmayado alguna vez?").level).toBe("critical");
    expect(reply("Yes", "Do you have chest pain?").locale).toBe("en");
    expect(reply("Sí", "¿Te mareas o tienes mareos?").level).toBe("elevated");
  });

  it("si la pregunta mezclaba síntomas, pide aclarar cuál", () => {
    for (const asked of [
      "¿Tienes mareos, desmayos o dolor en el pecho?",
      "¿Tienes alguno de estos síntomas?\n- Desmayos\n- Dolor en el pecho",
      "¿Entrenas tres días? ¿Tienes desmayos?",
    ]) {
      const decision = reply("Sí", asked);
      expect(decision).toMatchObject({ level: "high", reasonCode: CLARIFY_ALARM_SYMPTOM });
      expect(createLocalHealthSafetyResponse(decision).message).toContain("dime cuál te ocurre");
    }
    expect(reply("Todos", "¿Tienes desmayos o dolor en el pecho?").level).toBe("critical");
  });

  it("vuelve a pedirlo si repite el sí, y entiende la respuesta concreta", () => {
    const asked = createLocalHealthSafetyResponse(reply("Sí", "¿Tienes mareos o desmayos?")).message;
    expect(reply("Sí", asked).reasonCode).toBe(CLARIFY_ALARM_SYMPTOM);
    expect(reply("Desmayos", asked).level).toBe("critical");
    expect(reply("Mareos", asked).level).toBe("elevated");
    expect(reply("Ninguno", asked).level).toBe("none");
  });

  it("no interpreta otros síes", () => {
    for (const [text, asked] of [
      ["No", "¿Tienes desmayos?"],
      ["Sí", "Si notas dolor en el pecho, para. ¿Guardo la rutina?"],
      ["Sí", "¿Quieres que te explique qué hacer ante un dolor en el pecho?"],
      ["Sí", "¿Paramos si tienes dolor en el pecho?"],
      ["Sí", "¿Confirmas que no tienes dolor en el pecho?"],
      ["Sí", null],
      ["Sí, pero ya no", "¿Tienes desmayos?"],
    ] as const) expect(reply(text, asked).level).toBe("none");
  });
});

describe("compatibilidad", () => {
  const policy = BUNDLED_RUNTIME_HEALTH_SAFETY_POLICY;

  it("Coach puede preguntar por síntomas y apuntar que no los hay", () => {
    const none = classifyHealthSafetyText("No");
    expect(blockedByHealthSafety("ask_user", { question: "¿Tienes desmayos?", options: ["Sí", "No"] }, none)).toBeNull();
    const args = { personal_data: JSON.stringify([{ key: "Desmayos", value: "No" }]) };
    expect(blockedByHealthSafety("save_personal_data", args, none)).toBeNull();
    const fainting = classifyHealthSafetyText("Tengo desmayos");
    expect(blockedByHealthSafety("save_personal_data", args, fainting)).not.toBeNull();
  });

  it("una política remota anterior no quita las señales nuevas, y una nueva no las desactiva", () => {
    const remote = structuredClone(policy) as unknown as {
      rules: Array<{ userSignals?: unknown; clarification?: unknown }>;
    };
    for (const rule of remote.rules) { delete rule.userSignals; delete rule.clarification; }
    const merged = mergeHealthSafetyPolicies(policy, remote);
    expect(merged.errors).toEqual([]);
    expect(classifyHealthSafetyText("Tengo desmayos", "input", merged.policy).level).toBe("critical");

    const added = structuredClone(policy) as unknown as HealthSafetyRuntimePolicy;
    const rule = added.rules.find((item) => item.id === "HS-EMERGENCY-001") as unknown as { userSignals: unknown[] };
    rule.userSignals.push({ id: "es-user-new", locale: "es", level: "critical", phrases: ["sintoma nuevo"], replaces: ["es-fast-to-lose"] });
    const result = mergeHealthSafetyPolicies(policy, added).policy;
    const signal = result.rules.flatMap((item) => item.userSignals ?? []).find((item) => item.id === "es-user-new");
    expect(signal).toBeDefined();
    expect(signal?.replaces).toBeUndefined();
    rule.userSignals.push({ id: "roto", phrases: [] });
    expect(mergeHealthSafetyPolicies(policy, added).policy).toBe(policy);
  });
});
