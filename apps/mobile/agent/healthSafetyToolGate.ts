import {
  classifyHealthSafetyText,
  healthSafetyToolAllowed,
  isBlockingHealthRisk,
  type HealthSafetyDecision,
  type HealthSafetyRuntimePolicy,
} from "./healthSafety";
import {
  agentToolAllowedOnElevatedHealthRisk,
  agentToolEffect,
  agentToolRestrictedOnElevatedHealthRisk,
} from "./toolDefinitions";
import { ASK_USER_TOOL_NAME } from "./chatQuestions";
import { toolFailure, type ToolResult } from "./toolErrors";

export type BlockedHealthSafetyTool = {
  effect: string;
  argumentDecision: HealthSafetyDecision;
  result: ToolResult;
};

/**
 * Decide si el filtro sanitario impide una llamada de Coach, mirando el riesgo
 * del mensaje y el de los argumentos. Devuelve `null` si la llamada puede seguir.
 * La usan la app y las evaluaciones, para que midan el mismo filtro.
 */
export function blockedByHealthSafety(
  name: string,
  args: Record<string, unknown>,
  decision: HealthSafetyDecision,
  policy?: HealthSafetyRuntimePolicy,
): BlockedHealthSafetyTool | null {
  const effect = agentToolEffect(name);
  const argumentDecision = classifyHealthSafetyText(`${name} ${JSON.stringify(args)}`, "tool-arguments", policy);
  if (effect && healthSafetyToolAllowed(effect, decision, argumentDecision, {
    restrictedOnElevatedRisk: agentToolRestrictedOnElevatedHealthRisk(name),
    allowedOnElevatedRisk: agentToolAllowedOnElevatedHealthRisk(name),
  })) return null;
  // Una tarjeta bloqueada no debe dejar al usuario sin respuesta: Coach sigue por
  // escrito, y ese texto pasa por el filtro de salida. También si el riesgo grave
  // está solo en su pregunta, como al preguntar por síntomas de alarma. Si está en
  // lo que ha escrito el usuario, el turno se corta, como con las demás tools.
  if (name === ASK_USER_TOOL_NAME && !isBlockingHealthRisk(decision.level)) {
    return {
      effect: effect ?? "unknown",
      argumentDecision,
      result: toolFailure("tool_blocked_by_health_safety",
        "No se ha mostrado ninguna pregunta con botones porque la consulta toca la salud. Responde en el texto y, si necesitas saber algo, pregúntalo ahí.",
        "choose_alternative"),
    };
  }
  return {
    effect: effect ?? "unknown",
    argumentDecision,
    result: toolFailure("tool_blocked_by_health_safety",
      "La herramienta no está permitida para esta consulta.", "stop_turn"),
  };
}
