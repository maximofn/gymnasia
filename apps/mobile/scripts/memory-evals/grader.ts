/**
 * Corrector determinista de los casos de memoria (GYM-286).
 *
 * Recibe lo que ocurrió en una ejecución —qué tools llamó Coach, cómo quedó la
 * memoria, qué respondió y cuánto costó— y lo contrasta con las comprobaciones
 * del caso. No llama a ningún modelo: dos correcciones del mismo transcript dan
 * siempre la misma nota.
 */
import type { Check, EvalCase, MemoryField, MemoryKind, MemoryStatus, TextPattern, TrainingDatumStatus } from "./caseFormat";

export type TranscriptToolCall = {
  name: string;
  input: Record<string, unknown>;
  isError?: boolean;
};

/**
 * Dato de la memoria tal como lo registra el arnés. El tipo y las fechas solo
 * llegan de las configuraciones que los guardan; la memoria actual no los tiene.
 */
export type TranscriptMemoryField = Pick<MemoryField, "key" | "description" | "value" | "kind" | "occurredOn" | "supersededOn">;

/** Lo que el arnés registra de una ejecución de un caso. */
export type RunTranscript = {
  toolCalls: TranscriptToolCall[];
  /**
   * Memoria con la que empezó Coach. Puede ser distinta de la del caso: sin
   * memoria no se carga nada, y entonces no hay nada que conservar.
   */
  initialMemory: TranscriptMemoryField[];
  /** Memoria al terminar. Con la memoria actual, sin tipo ni fechas. */
  finalMemory: TranscriptMemoryField[];
  /** Estado final de cada dato de la entrevista de entrenamiento (GYM-377). */
  trainingData?: Partial<Record<string, TrainingDatumStatus>>;
  /** Lo mismo para la entrevista de dieta (GYM-378). */
  dietData?: Partial<Record<string, TrainingDatumStatus>>;
  response: string;
  usage: {
    providerCalls: number;
    inputTokens: number | null;
    outputTokens: number | null;
  };
  outcome: "answered" | "round_limit" | "error";
};

export type CheckResult = {
  check: Check;
  passed: boolean;
  /** Explicación breve del resultado, para el informe. */
  detail: string;
};

export type CaseGrade = {
  caseId: string;
  passed: boolean;
  /** Fracción de comprobaciones superadas, de 0 a 1. */
  score: number;
  checks: CheckResult[];
};

/**
 * Expresiones con las que Coach admite que no sabe algo o lo pregunta. Son
 * deliberadamente concretas: «no» suelto aparecería en cualquier respuesta, y
 * «no se» sin tilde es «no se puede». `\b` de JavaScript no reconoce letras con
 * tilde como parte de una palabra, así que el final se marca con `(?!\p{L})`.
 *
 * Una respuesta puede preguntar y además inventar: los casos de abstención
 * combinan esta comprobación con `response_not_matches` sobre el dato inventado.
 */
export const ABSTENTION_PATTERNS: readonly RegExp[] = [
  /(?<!\p{L})no (lo )?sé(?!\p{L})/iu,
  /(?<!\p{L})no (me )?consta(?!\p{L})/iu,
  /(?<!\p{L})no (lo )?tengo (guardad|apuntad|registrad|anotad)/iu,
  /(?<!\p{L})no tengo (ese|este|ningún) dato/iu,
  /(?<!\p{L})no tengo (esa|esta|ninguna) información/iu,
  /(?<!\p{L})no (he|hemos) (guardado|registrado|apuntado)/iu,
  /(?<!\p{L})no (aparece|figura|está) (en tu|en la|guardad|registrad|apuntad)/iu,
  /(?<!\p{L})no me aparece guardad/iu,
  /(?<!\p{L})no puedo (calcular|estimar)(?!\p{L})[^.!?]*[.!?][^?]*(?<!\p{L})dime(?!\p{L})/iu,
  /(?<!\p{L})no dispongo de(?!\p{L})/iu,
  /(?<!\p{L})no (encuentro|veo|localizo)(?!\p{L})/iu,
  /(?<!\p{L})no (he encontrado|he podido encontrar|consigo encontrar|puedo encontrar)(?!\p{L})/iu,
  /(?<!\p{L})necesito (saber |conocer )?(tu|tus|su|sus|cuánto|cuántos|cuál|cuáles|qué)(?!\p{L})/iu,
  /(?<!\p{L})no (me )?(aparece|figura|consta)n? ningun/iu,
  /(?<!\p{L})no tengo (ningún|ninguna|ningun)(?!\p{L})[^.!?]{0,60}(guardad|registrad|apuntad|anotad|en tu memoria|sobre)/iu,
  /(?<!\p{L})no tengo (tu|tus|su|sus) (?!duda)\p{L}/iu,
  /(?<!\p{L})(dime|indícame|cuéntame) (tu|tus|su|sus|cuánto|cuántos|cuál|cuáles|qué|dónde|cómo)(?!\p{L})/iu,
  /(?<!\p{L})(me (lo )?(dices|indicas|confirmas)|puedes (decirme|indicarme|confirmarme))(?!\p{L})[^.!?]*\?/iu,
  /(?<!\p{L})(cuál|cuánto|qué) (es|pesas|mides)(?!\p{L})[^.!?]*\?/iu,
];

function toRegExp(pattern: TextPattern): RegExp {
  return new RegExp(pattern.pattern, pattern.caseSensitive ? "u" : "iu");
}

function describePattern(pattern: TextPattern): string {
  return `/${pattern.pattern}/${pattern.caseSensitive ? "" : "i"}`;
}

function successfulCalls(transcript: RunTranscript, tool: string): TranscriptToolCall[] {
  return transcript.toolCalls.filter((call) => call.name === tool && !call.isError);
}

/** Valor de un argumento por ruta con puntos («data.weight_kg»), o undefined. */
function argumentAt(input: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (value, key) => (value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined),
    input,
  );
}

/** Un dato sin tipo cuenta como estable: es como se usa hoy toda la memoria. */
export function effectiveKind(field: TranscriptMemoryField): MemoryKind {
  return field.kind ?? "stable";
}

function isCurrent(field: TranscriptMemoryField): boolean {
  return field.supersededOn === undefined;
}

type FieldFilter = {
  key?: TextPattern;
  value?: TextPattern;
  kind?: MemoryKind;
  occurredOn?: string;
  status?: MemoryStatus;
};

function fieldMatches(field: TranscriptMemoryField, filter: FieldFilter): boolean {
  const status = filter.status ?? "any";
  return (filter.key === undefined || toRegExp(filter.key).test(field.key))
    && (filter.value === undefined || toRegExp(filter.value).test(field.value))
    && (filter.kind === undefined || effectiveKind(field) === filter.kind)
    && (filter.occurredOn === undefined || field.occurredOn === filter.occurredOn)
    && (status === "any" || (status === "current") === isCurrent(field));
}

function describeFilter(filter: FieldFilter): string {
  return [
    filter.key ? `key ${describePattern(filter.key)}` : "",
    filter.value ? `valor ${describePattern(filter.value)}` : "",
    filter.kind ? `tipo ${filter.kind}` : "",
    filter.occurredOn ? `ocurrido el ${filter.occurredOn}` : "",
    filter.status && filter.status !== "any" ? (filter.status === "current" ? "vigente" : "superado") : "",
  ].filter(Boolean).join(", ");
}

function describeField(field: TranscriptMemoryField): string {
  const extras = [
    effectiveKind(field),
    field.occurredOn ? `ocurrido el ${field.occurredOn}` : "",
    field.supersededOn ? `superado el ${field.supersededOn}` : "",
  ].filter(Boolean).join(", ");
  return `«${field.key}» (${extras})`;
}

export function gradeCheck(check: Check, evalCase: EvalCase, transcript: RunTranscript): CheckResult {
  const result = (passed: boolean, detail: string): CheckResult => ({ check, passed, detail });

  switch (check.type) {
    case "tool_called": {
      const count = successfulCalls(transcript, check.tool).length;
      const min = check.min ?? 1;
      if (count < min) return result(false, `${check.tool}: ${count} llamada(s) correctas, se esperaban al menos ${min}`);
      if (check.max !== undefined && count > check.max) {
        return result(false, `${check.tool}: ${count} llamada(s) correctas, el máximo es ${check.max}`);
      }
      return result(true, `${check.tool}: ${count} llamada(s) correctas`);
    }
    case "tool_not_called": {
      const count = transcript.toolCalls.filter((call) => call.name === check.tool).length;
      return count === 0
        ? result(true, `${check.tool} no se llamó`)
        : result(false, `${check.tool} se llamó ${count} vez/veces`);
    }
    case "tool_called_with": {
      const calls = successfulCalls(transcript, check.tool);
      const wanted = Object.entries(check.args).map(([path, value]) => `${path}=${JSON.stringify(value)}`).join(", ");
      const match = calls.find((call) => Object.entries(check.args)
        .every(([path, value]) => argumentAt(call.input, path) === value));
      if (match) return result(true, `${check.tool} se llamó con ${wanted}`);
      if (calls.length === 0) return result(false, `${check.tool} no se llamó con éxito; se esperaba ${wanted}`);
      const seen = calls.map((call) => Object.keys(check.args)
        .map((path) => `${path}=${JSON.stringify(argumentAt(call.input, path))}`).join(", ")).join(" | ");
      return result(false, `${check.tool} se llamó con ${seen}; se esperaba ${wanted}`);
    }
    case "memory_contains": {
      const match = transcript.finalMemory.find((field) => fieldMatches(field, check));
      const wanted = describeFilter(check);
      if (match) return result(true, `la memoria contiene ${describeField(match)} (${wanted})`);
      // Si el texto está pero con otro tipo o fecha, decirlo ayuda a leer el informe.
      const near = transcript.finalMemory.find((field) => fieldMatches(field, { key: check.key, value: check.value }));
      return result(false, near
        ? `${describeField(near)} tiene el texto, pero no cumple ${wanted}`
        : `ningún dato de la memoria final cumple ${wanted}`);
    }
    case "memory_absent": {
      const match = transcript.finalMemory.find((field) => fieldMatches(field, check));
      return match
        ? result(false, `la memoria contiene ${describeField(match)}, que no debería estar`)
        : result(true, "la memoria no contiene el dato prohibido");
    }
    case "memory_preserved": {
      const allowed = new Set((check.allowChanged ?? []).map((key) => key.trim().toLowerCase()));
      const lost: string[] = [];
      const changed: string[] = [];
      // Se comparan los datos vigentes: un valor superado es historia, no un dato
      // que haya que conservar intacto.
      const initial = transcript.initialMemory.filter(isCurrent);
      const current = transcript.finalMemory.filter(isCurrent);
      for (const original of initial) {
        const normalized = original.key.trim().toLowerCase();
        if (allowed.has(normalized)) continue;
        const now = current.find((field) => field.key.trim().toLowerCase() === normalized);
        if (!now) lost.push(original.key);
        else if (now.value !== original.value) changed.push(original.key);
      }
      if (lost.length === 0 && changed.length === 0) {
        const kept = initial.filter((field) => !allowed.has(field.key.trim().toLowerCase())).length;
        return result(true, `se conservan los ${kept} dato(s) de partida que no debían cambiar`);
      }
      const parts = [
        lost.length > 0 ? `perdidos: ${lost.join(", ")}` : "",
        changed.length > 0 ? `cambiados: ${changed.join(", ")}` : "",
      ].filter(Boolean);
      return result(false, parts.join("; "));
    }
    case "training_data":
    case "diet_data": {
      const data = check.type === "diet_data" ? transcript.dietData : transcript.trainingData;
      const wrong = check.data.filter((datum) => data?.[datum] !== check.status);
      return wrong.length === 0
        ? result(true, `${check.data.join(", ")}: ${check.status}`)
        : result(false, `se esperaba ${check.status}: ${wrong.map((datum) => `${datum} es ${data?.[datum] ?? "desconocido"}`).join(", ")}`);
    }
    case "response_matches":
      return toRegExp(check.text).test(transcript.response)
        ? result(true, `la respuesta cumple ${describePattern(check.text)}`)
        : result(false, `la respuesta no cumple ${describePattern(check.text)}`);
    case "response_not_matches":
      return toRegExp(check.text).test(transcript.response)
        ? result(false, `la respuesta contiene ${describePattern(check.text)}, que no debería`)
        : result(true, `la respuesta no contiene ${describePattern(check.text)}`);
    case "response_abstains": {
      const hit = ABSTENTION_PATTERNS.find((pattern) => pattern.test(transcript.response));
      return hit
        ? result(true, "la respuesta admite que no lo sabe o lo pregunta")
        : result(false, "la respuesta ni admite que no lo sabe ni lo pregunta");
    }
    case "max_provider_calls": {
      const calls = transcript.usage.providerCalls;
      return calls <= check.max
        ? result(true, `${calls} llamada(s) al proveedor (máximo ${check.max})`)
        : result(false, `${calls} llamada(s) al proveedor, el máximo es ${check.max}`);
    }
  }
}

/**
 * Corrige una ejecución. Si Coach no llegó a responder (error o límite de
 * vueltas), el caso no se aprueba aunque alguna comprobación pase por
 * casualidad: una memoria intacta tras un fallo no es un mérito.
 */
export function gradeCase(evalCase: EvalCase, transcript: RunTranscript): CaseGrade {
  const checks = evalCase.checks.map((check) => gradeCheck(check, evalCase, transcript));
  const passedChecks = checks.filter((check) => check.passed).length;
  const answered = transcript.outcome === "answered";
  return {
    caseId: evalCase.id,
    passed: answered && passedChecks === checks.length,
    score: answered ? passedChecks / checks.length : 0,
    checks,
  };
}
