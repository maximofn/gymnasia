/**
 * Grabar y reproducir las respuestas de un proveedor (GYM-286).
 *
 * Al grabar, cada petición real se apunta con su respuesta. Al reproducir, se
 * devuelven esas mismas respuestas en el mismo orden, sin red. Así el arnés
 * completo se prueba en `npm test` con lo que de verdad contestó un modelo.
 *
 * No se guardan las cabeceras, que llevan la clave, ni el cuerpo de la petición,
 * que repetiría las instrucciones enteras en cada vuelta: solo su huella. Las
 * URLs de los tres proveedores no llevan la clave; aun así, se descarta la query.
 */
import { createHash } from "node:crypto";

export const CASSETTE_FORMAT_VERSION = 1;

export type CassetteInteraction = {
  method: string;
  url: string;
  requestSha256: string;
  status: number;
  contentType: string | null;
  body: string;
};

export type Cassette = {
  formatVersion: typeof CASSETTE_FORMAT_VERSION;
  interactions: CassetteInteraction[];
};

export type ObservedRequest = { url: string; method: string; body: unknown };

function requestUrl(input: RequestInfo | URL): string {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const url = new URL(raw);
  return `${url.origin}${url.pathname}`;
}

function bodyText(init?: RequestInit): string {
  return typeof init?.body === "string" ? init.body : "";
}

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Campos que OpenAI repite en los eventos `response.*` y que nadie lee al
 * procesar el stream: las instrucciones y el catálogo de tools enteros. Sin
 * quitarlos, cada grabación ocupa cientos de KB por vuelta.
 */
const ECHOED_RESPONSE_FIELDS = ["instructions", "tools"];

/** Quita de un cuerpo SSE los campos repetidos; el resto queda byte a byte igual. */
export function compactSseBody(body: string): string {
  return body.split("\n").map((line) => {
    if (!line.startsWith("data: ")) return line;
    let event: unknown;
    try {
      event = JSON.parse(line.slice(6));
    } catch {
      return line;
    }
    const response = (event as { response?: Record<string, unknown> } | null)?.response;
    if (!response || typeof response !== "object") return line;
    if (!ECHOED_RESPONSE_FIELDS.some((field) => field in response)) return line;
    for (const field of ECHOED_RESPONSE_FIELDS) delete response[field];
    return `data: ${JSON.stringify(event)}`;
  }).join("\n");
}

/** Envuelve un `fetch` real y apunta cada intercambio en `cassette`. */
export function recordingFetch(realFetch: typeof fetch, cassette: Cassette): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await realFetch(input, init);
    const body = await response.text();
    cassette.interactions.push({
      method: init?.method ?? "GET",
      url: requestUrl(input),
      requestSha256: sha256(bodyText(init)),
      status: response.status,
      contentType: response.headers.get("content-type"),
      body: compactSseBody(body),
    });
    return new Response(body, {
      status: response.status,
      headers: response.headers.get("content-type")
        ? { "content-type": response.headers.get("content-type") as string }
        : {},
    });
  }) as typeof fetch;
}

export class CassetteMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CassetteMismatchError";
  }
}

/**
 * Devuelve las respuestas grabadas en orden. Falla si se pide algo que no está,
 * o si la URL no coincide: reproducir la respuesta de otra petición daría una
 * nota falsa. `onRequest` deja a los tests inspeccionar lo que se habría enviado.
 */
export function replayingFetch(
  cassette: Cassette,
  onRequest?: (request: ObservedRequest) => void,
): typeof fetch & { remaining: () => number } {
  let index = 0;
  const replay = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    onRequest?.({ url, method: init?.method ?? "GET", body: parseBody(bodyText(init)) });
    const interaction = cassette.interactions[index];
    if (!interaction) {
      throw new CassetteMismatchError(`Petición ${index + 1} a ${url} sin respuesta grabada.`);
    }
    if (interaction.url !== url) {
      throw new CassetteMismatchError(
        `Petición ${index + 1}: se grabó ${interaction.url} y ahora se pide ${url}.`,
      );
    }
    index += 1;
    return new Response(interaction.body, {
      status: interaction.status,
      headers: interaction.contentType ? { "content-type": interaction.contentType } : {},
    });
  }) as typeof fetch & { remaining: () => number };
  replay.remaining = () => cassette.interactions.length - index;
  return replay;
}

export function emptyCassette(): Cassette {
  return { formatVersion: CASSETTE_FORMAT_VERSION, interactions: [] };
}

/** Espera que pide el proveedor, en milisegundos: cabecera `Retry-After` o «retry in Ns» en el cuerpo. */
export function retryDelayMs(response: Response, body: string, fallbackMs: number): number {
  const header = Number(response.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) return header * 1000;
  const match = /retry in ([0-9.]+)\s*s/i.exec(body);
  if (match) return Math.ceil(Number(match[1]) * 1000);
  return fallbackMs;
}

/**
 * Reintenta una petición cuando el proveedor responde 429 (límite de ritmo),
 * esperando lo que pida, salvo que pida más de `maxWaitMs`. Va por debajo del bucle de Coach: para él es una sola
 * petición, así que no cambia lo que se mide. Tras `maxRetries` devuelve el 429.
 */
export function rateLimitRetryingFetch(
  inner: typeof fetch,
  options: {
    maxRetries?: number;
    fallbackMs?: number;
    /**
     * Espera máxima aceptable. Si el proveedor pide más (por ejemplo, horas
     * porque se agotó el cupo del día), se devuelve el 429 en vez de bloquear
     * la ronda entera.
     */
    maxWaitMs?: number;
    sleep?: (ms: number) => Promise<void>;
    onWait?: (ms: number, attempt: number) => void;
  } = {},
): typeof fetch {
  const maxRetries = options.maxRetries ?? 6;
  const fallbackMs = options.fallbackMs ?? 30_000;
  const maxWaitMs = options.maxWaitMs ?? 5 * 60_000;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    for (let attempt = 0; ; attempt += 1) {
      const response = await inner(input, init);
      if (response.status !== 429 || attempt >= maxRetries) return response;
      const body = await response.text();
      const wait = retryDelayMs(response, body, fallbackMs) + 1000;
      if (wait > maxWaitMs) {
        return new Response(body, { status: response.status, headers: response.headers });
      }
      options.onWait?.(wait, attempt + 1);
      await sleep(wait);
    }
  }) as typeof fetch;
}
