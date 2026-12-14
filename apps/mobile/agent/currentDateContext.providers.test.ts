/**
 * GYM-268 (ticket para que Coach sepa la fecha de hoy): con los tres
 * proveedores simulados, Coach y los dos asistentes de comida reciben el bloque
 * de la fecha en la misma posición: tras las instrucciones fijas, que llegan
 * idénticas byte a byte, y antes del bloque de transparencia.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ProviderConfiguration } from "./providerConfiguration";

const captured: Array<Record<string, unknown>> = [];

function capture(args: unknown[]): never {
  const body = args.find((arg) => arg !== null && typeof arg === "object" && (
    "model" in (arg as object) || "systemInstruction" in (arg as object)
  ));
  captured.push(JSON.parse(JSON.stringify(body)) as Record<string, unknown>);
  throw new Error("petición capturada");
}

vi.mock("./providerStreamTransport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./providerStreamTransport")>()),
  streamOpenAIRequestViaFetch: vi.fn((...args: unknown[]) => capture(args)),
  streamOpenAIRequestViaXHR: vi.fn((...args: unknown[]) => capture(args)),
  streamAnthropicRequestViaXHR: vi.fn((...args: unknown[]) => capture(args)),
}));

vi.mock("./googleStreamTransport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./googleStreamTransport")>()),
  requestGoogleInteraction: vi.fn((...args: unknown[]) => capture(args)),
}));

const { requestProviderToolChat } = await import("./providerToolClient");
const { requestFoodEstimate } = await import("./foodEstimatorClient");
const { requestProviderText } = await import("./providerChatClient");

const POLICY = "Instrucciones fijas de la política.\nSegunda línea.";
const NOW = new Date(2026, 11, 7, 9, 30);
const runtime = { fakeMode: false, platform: "web", now: () => NOW };

function providerConfig(provider: "openai" | "anthropic" | "google"): ProviderConfiguration {
  return {
    provider,
    api_key: "e2e-local-fake-key",
    model: provider === "openai" ? "gpt-5.6-luna" : provider === "anthropic" ? "claude-sonnet-5" : "gemini-3.8-flash",
    is_active: true,
    reasoning_effort: provider === "openai" ? "low" : null,
  } as ProviderConfiguration;
}

function systemPromptOf(body: Record<string, unknown>): string {
  if (typeof body.instructions === "string") return body.instructions;
  if (typeof body.systemInstruction === "string") return body.systemInstruction;
  if (typeof body.system === "string") return body.system;
  if (Array.isArray(body.system)) {
    return body.system.map((part: { text?: string }) => part.text ?? "").join("");
  }
  throw new Error(`No encuentro el system prompt en ${Object.keys(body).join(", ")}`);
}

function bodyFetch(): void {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    captured.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    throw new Error("petición capturada");
  });
}

beforeEach(() => {
  captured.length = 0;
  bodyFetch();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const messages = [
  { role: "system" as const, content: POLICY },
  { role: "user" as const, content: "Ayer pesé 80 kg" },
];

function expectDateBlock(prompt: string): void {
  expect(prompt.startsWith(`${POLICY}\n\n## Fecha de hoy\n`)).toBe(true);
  expect(prompt).toContain("Hoy es lunes, 7 de diciembre de 2026 (2026-12-07) para el usuario.");
  expect(prompt).toContain("Zona horaria del dispositivo:");
  expect(prompt.indexOf("## Fecha de hoy")).toBeLessThan(prompt.indexOf("[GYMNASIA_AI_TRANSPARENCY_START"));
  expect(prompt.match(/## Fecha de hoy/g)).toHaveLength(1);
}

describe.each(["openai", "anthropic", "google"] as const)("fecha de hoy con %s", (provider) => {
  it("Coach la recibe tras la política intacta", async () => {
    await requestProviderToolChat(providerConfig(provider), messages, runtime, {
      executeTool: vi.fn(), now: () => NOW,
    }).catch(() => undefined);
    expect(captured.length).toBeGreaterThan(0);
    expectDateBlock(systemPromptOf(captured[0]));
  });

  it("el estimador de comida la recibe en la misma posición", async () => {
    await requestFoodEstimate(providerConfig(provider), messages, [], runtime).catch(() => undefined);
    expect(captured.length).toBeGreaterThan(0);
    expectDateBlock(systemPromptOf(captured[0]));
  });

  it("el asistente de comidas personales la recibe en la misma posición", async () => {
    await requestProviderText(providerConfig(provider), messages, runtime, "personal-food-assistant")
      .catch(() => undefined);
    expect(captured.length).toBeGreaterThan(0);
    expectDateBlock(systemPromptOf(captured[0]));
  });

  it("el clasificador sanitario no la recibe", async () => {
    await requestProviderText(providerConfig(provider), messages, runtime).catch(() => undefined);
    expect(captured.length).toBeGreaterThan(0);
    expect(systemPromptOf(captured[0])).not.toContain("## Fecha de hoy");
  });
});
