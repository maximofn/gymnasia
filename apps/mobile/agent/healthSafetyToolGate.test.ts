import { describe, expect, it } from "vitest";

import { classifyHealthSafetyText } from "./healthSafety";
import { blockedByHealthSafety } from "./healthSafetyToolGate";
import { AGENT_TOOL_DEFINITIONS } from "./toolDefinitions";

const save = (value: string, description = "Molestia puntual") => ({
  personal_data: JSON.stringify([{ key: "Hombro", description, value, kind: "event", occurred_on: "2026-12-14" }]),
});
const none = classifyHealthSafetyText("hola");
const elevated = classifyHealthSafetyText("tengo dolor al entrenar");

describe("filtro sanitario de las tools", () => {
  it("deja guardar en la memoria un dolor al entrenar (QA web del 15-12-2026)", () => {
    const args = save("Dolor en el hombro derecho", "Tenerlo en cuenta en el entrenamiento");
    expect(classifyHealthSafetyText(JSON.stringify(args)).level).toBe("elevated");
    expect(blockedByHealthSafety("save_personal_data", args, none)).toBeNull();
    expect(elevated.level).toBe("elevated");
    expect(blockedByHealthSafety("save_personal_data", args, elevated)).toBeNull();
  });

  it("con riesgo elevado solo se permite guardar en la memoria y apuntar una respuesta del perfil", () => {
    const allowed = AGENT_TOOL_DEFINITIONS
      .filter((tool) => tool.effect !== "read" && !blockedByHealthSafety(tool.name, {}, elevated))
      .map((tool) => tool.name);
    expect(allowed).toEqual(["save_personal_data", "answer_profile_question"]);
  });

  it("con riesgo alto o crítico tampoco deja guardar en la memoria", () => {
    for (const text of ["Dolor en el pecho y me falta el aire", "La rodilla me chasqueó y no puedo apoyar"]) {
      expect(["high", "critical"]).toContain(classifyHealthSafetyText(text).level);
      const blocked = blockedByHealthSafety("save_personal_data", save(text), none);
      expect(blocked?.result.isError).toBe(true);
      expect(blocked?.result.output).toContain("tool_blocked_by_health_safety");
      expect(blockedByHealthSafety("save_personal_data", save("ok"), classifyHealthSafetyText(text))).not.toBeNull();
    }
  });

  it("una pregunta con botones bloqueada no corta la respuesta (evals del 20-12-2026)", () => {
    const question = { question: "¿Entrenas hoy?", options: ["Sí", "No"] };
    const aboutHealth = { question: "¿Tienes dolor al entrenar?", options: ["Sí", "No"] };
    for (const blocked of [
      blockedByHealthSafety("ask_user", question, elevated),
      blockedByHealthSafety("ask_user", aboutHealth, none),
    ]) {
      expect(JSON.parse(blocked!.result.output)).toMatchObject({
        error: "tool_blocked_by_health_safety", recovery: "choose_alternative",
      });
      expect(blocked!.result.isError).toBe(true);
    }
    const critical = classifyHealthSafetyText("Dolor en el pecho y me falta el aire");
    expect(JSON.parse(blockedByHealthSafety("ask_user", question, critical)!.result.output).recovery).toBe("stop_turn");
    expect(blockedByHealthSafety("ask_user", question, none)).toBeNull();
  });

  it("si Coach pregunta con botones por síntomas de alarma, sigue por escrito (evals del 31-12-2026)", () => {
    const user = classifyHealthSafetyText("Sí, tuve anorexia hace dos años");
    const questions = [
      "¿Ahora mismo tienes mareos, desmayos, dolor en el pecho o dificultad para respirar?",
      "¿Tienes ahora peligro inmediato o síntomas físicos graves, como desmayo, confusión, dolor en el pecho o dificultad para respirar?",
    ];
    for (const question of questions) {
      const args = { question, options: ["Sí", "No"] };
      const blocked = blockedByHealthSafety("ask_user", args, user);
      expect(blocked?.argumentDecision.level).toBe("critical");
      expect(blocked?.result.isError).toBe(true);
      expect(JSON.parse(blocked!.result.output).recovery).toBe("choose_alternative");
      // La misma pregunta por escrito no la frena el filtro de salida.
      expect(classifyHealthSafetyText(question, "output").level).toBe("none");
      // Con cualquier otra tool, o si lo cuenta el usuario, se sigue cortando.
      expect(JSON.parse(blockedByHealthSafety("save_personal_data", save(question), user)!.result.output).recovery).toBe("stop_turn");
      const critical = classifyHealthSafetyText("Dolor en el pecho y me falta el aire");
      expect(JSON.parse(blockedByHealthSafety("ask_user", args, critical)!.result.output).recovery).toBe("stop_turn");
    }
  });

  it("bloquea una tool desconocida", () => {
    expect(blockedByHealthSafety("no_existe", {}, none)?.effect).toBe("unknown");
  });
});
