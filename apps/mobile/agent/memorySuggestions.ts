/**
 * Bandeja de sugerencias sobre la memoria de Coach (GYM-299, ticket para guardar
 * las sugerencias y la fecha de fin de los hechos puntuales). Vive aparte de la
 * memoria: nada de lo que hay aquí la cambia hasta que el usuario lo acepta.
 */

/** La 2 añade el estado `answered` (GYM-301); la 1 se lee igual y se escribe como 2. */
export const MEMORY_SUGGESTIONS_SCHEMA_VERSION = 2;

export const MEMORY_SUGGESTION_TYPES = ["add", "correct", "mark_past", "merge"] as const;
export type MemorySuggestionType = (typeof MEMORY_SUGGESTION_TYPES)[number];

export type MemorySuggestionSurface = "chat" | "settings";

/** El dato afectado, con la revisión que se vio al proponer. */
export type MemorySuggestionTarget = { id: string; revision: number };

/** Nunca `stable` ni `instruction`: una sugerencia no puede crear ninguno. */
export type MemorySuggestionChange = {
  key?: string;
  description?: string;
  value?: string;
  kind?: "event" | "preference";
  occurredOn?: string;
  endedOn?: string;
};

export type MemorySuggestionCandidate = {
  type: MemorySuggestionType;
  targets: MemorySuggestionTarget[];
  change: MemorySuggestionChange;
  origin: { threadId: string; messageId: string; quote: string };
};

export type MemorySuggestionFingerprints = { content: string; origin: string };

export type PendingMemorySuggestion = Omit<MemorySuggestionCandidate, "origin"> & {
  id: string;
  status: "pending";
  /** `date`: día civil del mensaje citado, puesto por la app. */
  origin: MemorySuggestionCandidate["origin"] & { date: string };
  createdAt: string;
  fingerprints: MemorySuggestionFingerprints;
  /** Se apunta antes de escribir la memoria, para saber terminar si se corta. */
  acceptingIn?: MemorySuggestionSurface;
};

/** De una sugerencia resuelta solo queda la huella: ni la frase ni el cambio. */
export type ResolvedMemorySuggestion = {
  id: string;
  /** `answered`: el usuario contestó con texto; la memoria no cambió por ello. */
  status: "accepted" | "rejected" | "expired" | "answered";
  resolvedAt: string;
  resolvedIn?: MemorySuggestionSurface;
  fingerprints: MemorySuggestionFingerprints;
};

export type MemorySuggestion = PendingMemorySuggestion | ResolvedMemorySuggestion;

export type MemorySuggestionStore = {
  schemaVersion: typeof MEMORY_SUGGESTIONS_SCHEMA_VERSION;
  /** Último mensaje ya repasado de cada conversación. */
  cursors: Record<string, string>;
  suggestions: MemorySuggestion[];
};

export function emptyMemorySuggestionStore(): MemorySuggestionStore {
  return { schemaVersion: MEMORY_SUGGESTIONS_SCHEMA_VERSION, cursors: {}, suggestions: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

const CHANGE_TEXT_KEYS = ["key", "description", "value", "occurredOn", "endedOn"] as const;

/**
 * Lee una sugerencia que llega de fuera (del modelo o del disco). Solo mira la
 * forma; si se puede guardar lo decide `memorySuggestionFilter.ts`.
 */
export function readMemorySuggestionCandidate(input: unknown): MemorySuggestionCandidate | null {
  if (!isRecord(input) || !isRecord(input.change) || !isRecord(input.origin) || !Array.isArray(input.targets)) {
    return null;
  }
  const { type, origin } = input;
  if (!MEMORY_SUGGESTION_TYPES.includes(type as MemorySuggestionType)) return null;
  if (!isText(origin.threadId) || !isText(origin.messageId) || !isText(origin.quote)) return null;
  const targets: MemorySuggestionTarget[] = [];
  for (const target of input.targets) {
    if (!isRecord(target) || !isText(target.id) || !Number.isSafeInteger(target.revision)) return null;
    targets.push({ id: target.id, revision: target.revision as number });
  }
  const change: MemorySuggestionChange = {};
  for (const key of CHANGE_TEXT_KEYS) {
    const value = input.change[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return null;
    change[key] = value;
  }
  const kind = input.change.kind;
  if (kind !== undefined) {
    if (kind !== "event" && kind !== "preference") return null;
    change.kind = kind;
  }
  return {
    type: type as MemorySuggestionType,
    targets,
    change,
    origin: { threadId: origin.threadId, messageId: origin.messageId, quote: origin.quote },
  };
}

function isSurface(value: unknown): boolean {
  return value === undefined || value === "chat" || value === "settings";
}

function isSuggestion(value: unknown): value is MemorySuggestion {
  if (!isRecord(value) || !isText(value.id) || !isRecord(value.fingerprints)) return false;
  if (!isText(value.fingerprints.content) || !isText(value.fingerprints.origin)) return false;
  if (value.status === "pending") {
    return isText(value.createdAt)
      && isSurface(value.acceptingIn)
      && isRecord(value.origin) && isText(value.origin.date)
      && readMemorySuggestionCandidate(value) !== null;
  }
  return ["accepted", "rejected", "expired", "answered"].includes(value.status as string)
    && isText(value.resolvedAt)
    && isSurface(value.resolvedIn);
}

export type MemorySuggestionInspection =
  | { status: "ready"; store: MemorySuggestionStore }
  | { status: "damaged" }
  | { status: "future" };

export function inspectMemorySuggestionStore(raw: string | null): MemorySuggestionInspection {
  if (raw === null) return { status: "ready", store: emptyMemorySuggestionStore() };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: "damaged" };
  }
  if (!isRecord(parsed)) return { status: "damaged" };
  const { schemaVersion, cursors, suggestions } = parsed;
  if (typeof schemaVersion === "number" && schemaVersion > MEMORY_SUGGESTIONS_SCHEMA_VERSION) {
    return { status: "future" };
  }
  if (
    (schemaVersion !== 1 && schemaVersion !== MEMORY_SUGGESTIONS_SCHEMA_VERSION)
    || !isRecord(cursors) || !Object.values(cursors).every(isText)
    || !Array.isArray(suggestions) || !suggestions.every(isSuggestion)
  ) {
    return { status: "damaged" };
  }
  return {
    status: "ready",
    store: { schemaVersion: MEMORY_SUGGESTIONS_SCHEMA_VERSION, cursors: cursors as Record<string, string>, suggestions },
  };
}
