import {
  classifyHealthSafetyText,
  healthSafetyToolAllowed,
  type HealthSafetyDecision,
  type HealthSafetyRuntimePolicy,
} from "./healthSafety";
import {
  agentToolAllowedOnElevatedHealthRisk,
  agentToolEffect,
  agentToolRestrictedOnElevatedHealthRisk,
} from "./toolDefinitions";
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
  const argumentDecision = classifyHealthSafetyText(`${name} ${JSON.stringify(args)}`, "input", policy);
  if (effect && healthSafetyToolAllowed(effect, decision, argumentDecision, {
    restrictedOnElevatedRisk: agentToolRestrictedOnElevatedHealthRisk(name),
    allowedOnElevatedRisk: agentToolAllowedOnElevatedHealthRisk(name),
  })) return null;
  return {
    effect: effect ?? "unknown",
    argumentDecision,
    result: toolFailure("tool_blocked_by_health_safety",
      "La herramienta no está permitida para esta consulta.", "stop_turn"),
  };
}
