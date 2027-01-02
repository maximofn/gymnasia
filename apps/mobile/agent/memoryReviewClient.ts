/**
 * Cliente del repaso de conversaciones contra el proveedor elegido (GYM-300).
 *
 * Envía una única petición sin herramientas de escritura ni de lectura y
 * devuelve una lista cruda de propuestas para que el filtro en código de
 * GYM-299 (`memorySuggestionService.propose`) decida qué se guarda.
 */
import { requestCustomOpenAIChat } from "./customOpenAIChat";
import { buildGoogleHistory } from "./googleInteractions";
import type { MemoryReviewErrorCode, MemoryReviewProvider } from "./memoryReviewMetrics";
import {
  requestGoogleProviderInteraction,
  type ProviderChatRuntime,
} from "./providerChatClient";
import {
  DEFAULT_MODELS,
  normalizeProviderModel,
  type ProviderConfiguration,
} from "./providerConfiguration";
import {
  parseAnthropicContent,
  parseOpenAIResponseResult,
} from "./providerResponseModel";
import { extractProviderErrorMessage } from "./providerStreamTransport";
import {
  anthropicApiHeaders,
  anthropicProxyCredentials,
  explainAnthropicError,
} from "./providerTransport";
import type { TokenUsage } from "./toolLoopMetrics";

const ANTHROPIC_API_VERSION = "2023-06-01";
const MEMORY_REVIEW_MAX_OUTPUT_TOKENS = 2048;

export const MEMORY_REVIEW_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["add", "correct", "mark_past", "merge"] },
          targets: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                revision: { type: "integer" },
              },
              required: ["id", "revision"],
            },
          },
          change: {
            type: "object",
            properties: {
              key: { type: "string" },
              description: { type: "string" },
              value: { type: "string" },
              kind: { type: "string", enum: ["event", "preference"] },
              occurredOn: { type: "string" },
              endedOn: { type: "string" },
            },
          },
          origin: {
            type: "object",
            properties: {
              threadId: { type: "string" },
              messageId: { type: "string" },
              quote: { type: "string" },
            },
            required: ["threadId", "messageId", "quote"],
          },
        },
        required: ["type", "targets", "change", "origin"],
      },
    },
  },
  required: ["suggestions"],
};

export type MemoryReviewParseResult =
  | { ok: true; suggestions: unknown[] }
  | { ok: false; errorCode: Extract<MemoryReviewErrorCode, "empty_response" | "invalid_json" | "invalid_envelope"> };

function unwrapCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

/**
 * Extrae el array crudo `suggestions` de la respuesta textual del modelo.
 * Nunca lanza excepciones: cualquier salida inesperada se señala como inválida
 * para que el cursor no avance y la memoria permanezca intacta.
 */
export function parseMemoryReviewResponse(rawText: string): MemoryReviewParseResult {
  const cleaned = unwrapCodeFence(rawText);
  if (!cleaned) return { ok: false, errorCode: "empty_response" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned) as unknown;
  } catch {
    return { ok: false, errorCode: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, errorCode: "invalid_envelope" };
  }
  const suggestions = (parsed as { suggestions?: unknown }).suggestions;
  if (!Array.isArray(suggestions)) {
    return { ok: false, errorCode: "invalid_envelope" };
  }
  return { ok: true, suggestions };
}

function finiteNonNegative(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function readOpenAIUsage(payload: unknown): TokenUsage {
  const usage = (payload as { usage?: Record<string, unknown> } | null)?.usage;
  return {
    inputTokens: finiteNonNegative(usage?.input_tokens),
    outputTokens: finiteNonNegative(usage?.output_tokens),
  };
}

function readAnthropicUsage(payload: unknown): TokenUsage {
  const usage = (payload as { usage?: Record<string, unknown> } | null)?.usage;
  return {
    inputTokens: finiteNonNegative(usage?.input_tokens),
    outputTokens: finiteNonNegative(usage?.output_tokens),
  };
}

function readGoogleUsage(usage: Record<string, unknown>): TokenUsage {
  return {
    inputTokens: finiteNonNegative(usage.total_input_tokens ?? usage.input_tokens),
    outputTokens: finiteNonNegative(usage.total_output_tokens ?? usage.output_tokens),
  };
}

export type MemoryReviewProviderResult = {
  provider: MemoryReviewProvider;
  rawText: string;
  usage: TokenUsage;
};

export type MemoryReviewClientRuntime = Pick<
  ProviderChatRuntime,
  "platform" | "environment" | "googleFixturePort" | "anthropicWebProxyUrl" | "onGoogleContextReport"
> & {
  fetchImpl?: typeof fetch;
};

async function callAnthropicViaProxy(
  provider: ProviderConfiguration,
  systemPrompt: string,
  payload: string,
  proxyUrl: string,
  fetchImpl: typeof fetch,
): Promise<MemoryReviewProviderResult> {
  const response = await fetchImpl(proxyUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...anthropicProxyCredentials(provider.api_key, provider.workspace_id),
      model: provider.model || DEFAULT_MODELS.anthropic,
      max_tokens: MEMORY_REVIEW_MAX_OUTPUT_TOKENS,
      system: systemPrompt,
      messages: [{ role: "user", content: payload }],
    }),
  });
  let body: unknown = null;
  try { body = await response.json(); } catch { /* manejado abajo */ }
  if (!response.ok) {
    throw new Error(explainAnthropicError(
      extractProviderErrorMessage(body, `Proxy Anthropic error (${response.status})`),
    ));
  }
  const parsed = parseAnthropicContent(body);
  if (!parsed) throw new Error("Anthropic no devolvió contenido.");
  return {
    provider: "anthropic",
    rawText: parsed.content,
    usage: readAnthropicUsage(body),
  };
}

/**
 * Envía el lote de repaso al proveedor configurado. Nunca incluye herramientas
 * (`tools`) ni guarda conversación remota (`store: false` en OpenAI y Google).
 */
export async function requestMemoryReview(
  provider: ProviderConfiguration,
  systemPrompt: string,
  payload: string,
  runtime: MemoryReviewClientRuntime,
): Promise<MemoryReviewProviderResult> {
  const fetchImpl = runtime.fetchImpl ?? fetch;

  if (provider.provider === "openai") {
    const response = await fetchImpl("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.api_key}`,
      },
      body: JSON.stringify({
        model: normalizeProviderModel("openai", provider.model),
        store: false,
        instructions: systemPrompt,
        input: [{ role: "user", content: payload }],
        text: { format: { type: "json_object" } },
      }),
    });
    let body: unknown = null;
    try { body = await response.json(); } catch { /* manejado abajo */ }
    if (!response.ok) {
      throw new Error(extractProviderErrorMessage(body, `OpenAI error (${response.status})`));
    }
    const parsed = parseOpenAIResponseResult(body);
    if (!parsed?.content) throw new Error("OpenAI no devolvió contenido.");
    return {
      provider: "openai",
      rawText: parsed.content,
      usage: readOpenAIUsage(body),
    };
  }

  if (provider.provider === "custom_openai") {
    const result = await requestCustomOpenAIChat(
      provider,
      [
        { role: "system", content: systemPrompt },
        { role: "user", content: payload },
      ],
      { platform: runtime.platform, stream: false, fetchImpl },
    );
    return {
      provider: "custom_openai",
      rawText: result.content,
      usage: result.usage ?? { inputTokens: null, outputTokens: null },
    };
  }

  if (provider.provider === "anthropic") {
    if (runtime.anthropicWebProxyUrl) {
      return callAnthropicViaProxy(
        provider,
        systemPrompt,
        payload,
        runtime.anthropicWebProxyUrl,
        fetchImpl,
      );
    }
    const response = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: anthropicApiHeaders(
        provider.api_key,
        ANTHROPIC_API_VERSION,
        provider.workspace_id,
        { "Content-Type": "application/json" },
        { directBrowserAccess: runtime.platform === "web" },
      ),
      body: JSON.stringify({
        model: provider.model || DEFAULT_MODELS.anthropic,
        max_tokens: MEMORY_REVIEW_MAX_OUTPUT_TOKENS,
        system: systemPrompt,
        messages: [{ role: "user", content: payload }],
      }),
    });
    let body: unknown = null;
    try { body = await response.json(); } catch { /* manejado abajo */ }
    if (!response.ok) {
      throw new Error(explainAnthropicError(
        extractProviderErrorMessage(body, `Anthropic error (${response.status})`),
      ));
    }
    const parsed = parseAnthropicContent(body);
    if (!parsed) throw new Error("Anthropic no devolvió contenido.");
    return {
      provider: "anthropic",
      rawText: parsed.content,
      usage: readAnthropicUsage(body),
    };
  }

  const turn = await requestGoogleProviderInteraction(
    provider,
    {
      history: buildGoogleHistory([{ role: "user", content: payload }]),
      systemInstruction: systemPrompt,
      thinking: false,
      responseSchema: MEMORY_REVIEW_RESPONSE_SCHEMA,
    },
    {
      platform: runtime.platform,
      environment: runtime.environment,
      googleFixturePort: runtime.googleFixturePort,
      onGoogleContextReport: runtime.onGoogleContextReport,
    },
  );
  if (turn.status !== "completed" || !turn.content) {
    throw new Error("Google AI no devolvió contenido completo.");
  }
  return {
    provider: "google",
    rawText: turn.content,
    usage: readGoogleUsage(turn.usage),
  };
}
