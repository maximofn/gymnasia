import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { streamGoogleRequestViaFetch } from "./googleStreamTransport";
import { streamOpenAIRequestViaFetch } from "./providerStreamTransport";

// Desde Expo SDK 56 el fetch global nativo rechaza una cancelación con un Error
// corriente («fetch failed: ...»), no con uno llamado AbortError.
describe("tiempo agotado con el fetch nativo de Expo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("fetch failed: canceled")));
    }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    ["OpenAI", streamOpenAIRequestViaFetch],
    ["Google AI", streamGoogleRequestViaFetch],
  ] as const)("%s informa de la espera agotada", async (name, stream) => {
    const result = expect(stream("https://provider.test", {}, {}))
      .rejects.toThrow(`Tiempo de espera agotado al conectar con ${name}.`);
    await vi.runAllTimersAsync();
    await result;
  });
});
