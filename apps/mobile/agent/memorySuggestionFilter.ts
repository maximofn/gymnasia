/**
 * Qué sugerencias se pueden guardar (GYM-299). Está en código y no en las
 * instrucciones del modelo: no depende de que obedezca.
 *
 * - Hecho puntual: añadir, corregir, juntar y marcar como pasado.
 * - Preferencia: añadir, corregir y juntar.
 * - Rasgo estable: juntar duplicados dejando uno de sus textos tal cual, o
 *   rebajarlo a hecho puntual con su fecha. Nunca crear ni reescribir uno.
 * - Instrucción del usuario: nada.
 */
import { sha256 } from "@noble/hashes/sha2.js";

import { recoverableMessages, type StoredConversations } from "./conversationSearch";
import type { ChatMessage } from "./chatModel";
import type {
  MemorySuggestion,
  MemorySuggestionCandidate,
  MemorySuggestionFingerprints,
} from "./memorySuggestions";
import {
  findPersonalDataField,
  isCivilDate,
  personalDataKind,
  type StoredPersonalDataField,
} from "./personalData";
import { isUserQuote } from "./personalDataClassification";

export type MemorySuggestionRejection =
  | "source_missing"
  | "quote_not_found"
  | "stale"
  | "kind_not_allowed"
  | "invalid_change"
  | "duplicate";

export type MemorySuggestionContext = {
  fields: readonly StoredPersonalDataField[];
  conversations: StoredConversations;
  suggestions: readonly MemorySuggestion[];
  /** Día civil de hoy (AAAA-MM-DD). */
  today: string;
  /** Al aceptar, la propia sugerencia no cuenta como repetida. */
  ignoreId?: string;
};

export type MemorySuggestionVerdict =
  | { ok: true; date: string; fingerprints: MemorySuggestionFingerprints }
  | { ok: false; reason: MemorySuggestionRejection };

export function civilDateOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function normalized(text: string | undefined): string {
  return (text ?? "").normalize("NFC").toLocaleLowerCase("es").replace(/\s+/g, " ").trim();
}

function digest(parts: unknown): string {
  return Array.from(
    sha256(new TextEncoder().encode(JSON.stringify(parts))),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

/**
 * Dos huellas. La de contenido reconoce la misma propuesta; la de origen, otra
 * del mismo tipo sobre los mismos datos y el mismo mensaje redactada distinta.
 * Van por nombre de dato porque el `id` puede cambiar al restaurar.
 */
function fingerprintsOf(
  candidate: MemorySuggestionCandidate,
  targets: readonly StoredPersonalDataField[],
): MemorySuggestionFingerprints {
  const { type, change, origin } = candidate;
  const names = targets.map((field) => normalized(field.key)).sort();
  return {
    content: digest([
      type, names, normalized(change.key), normalized(change.value),
      change.kind ?? "", change.occurredOn ?? "", change.endedOn ?? "",
    ]),
    // En `add` no hay datos previos y el modelo puede variar el nombre: manda la cita.
    origin: digest([
      type, type === "add" ? normalized(origin.quote) : names, origin.threadId, origin.messageId,
    ]),
  };
}

function quotedMessage(
  candidate: MemorySuggestionCandidate,
  conversations: StoredConversations,
): ChatMessage | undefined {
  const { threadId, messageId } = candidate.origin;
  if (!conversations.threads?.some((thread) => thread.id === threadId)) return undefined;
  return recoverableMessages(conversations.messagesByThread?.[threadId] ?? [])
    .find((message) => message.id === messageId && message.role === "user");
}

function onlyKeys(change: object, allowed: readonly string[]): boolean {
  return Object.keys(change).every((key) => allowed.includes(key));
}

function isPastOrToday(value: unknown, today: string): value is string {
  return isCivilDate(value) && value <= today;
}

function changeProblem(
  candidate: MemorySuggestionCandidate,
  targets: readonly StoredPersonalDataField[],
  context: MemorySuggestionContext,
): MemorySuggestionRejection | null {
  const { type, change } = candidate;
  const { today } = context;
  if (change.value !== undefined && !change.value.trim()) return "invalid_change";

  if (type === "add") {
    if (!onlyKeys(change, ["key", "description", "value", "kind", "occurredOn"])) return "invalid_change";
    if (!change.kind) return "kind_not_allowed";
    if (!change.key?.trim() || change.value === undefined) return "invalid_change";
    if (findPersonalDataField(context.fields, change.key)) return "invalid_change";
    const dated = change.occurredOn !== undefined;
    if (change.kind === "event" ? !isPastOrToday(change.occurredOn, today) : dated) return "invalid_change";
    return null;
  }

  const [first] = targets;
  const kind = personalDataKind(first);
  if (targets.some((field) => personalDataKind(field) === "instruction")) return "kind_not_allowed";

  if (type === "mark_past") {
    if (kind !== "event") return "kind_not_allowed";
    if (!onlyKeys(change, ["endedOn"]) || first.endedOn !== undefined) return "invalid_change";
    if (!isPastOrToday(change.endedOn, today)) return "invalid_change";
    return first.occurredOn !== undefined && change.endedOn < first.occurredOn ? "invalid_change" : null;
  }

  if (type === "merge") {
    if (!onlyKeys(change, ["value", "description"])) return "invalid_change";
    if (targets.some((field) => personalDataKind(field) !== kind)) return "kind_not_allowed";
    if (targets.some((field) => field.occurredOn !== first.occurredOn || field.endedOn !== first.endedOn)) {
      return "invalid_change";
    }
    if (kind === "stable") {
      if (change.description !== undefined) return "kind_not_allowed";
      if (change.value !== undefined && !targets.some((field) => field.value === change.value)) {
        return "kind_not_allowed";
      }
    }
    return null;
  }

  // correct
  if (!onlyKeys(change, ["value", "description", "kind", "occurredOn"])) return "invalid_change";
  const newValue = change.value !== undefined && change.value !== first.value;
  if (kind === "stable") {
    const demotion = change.kind === "event" && !newValue && change.description === undefined;
    if (!demotion) return "kind_not_allowed";
    return isPastOrToday(change.occurredOn, today) ? null : "invalid_change";
  }
  if (change.kind !== undefined && change.kind !== kind) return "kind_not_allowed";
  if (change.occurredOn !== undefined) {
    if (kind !== "event" || !isPastOrToday(change.occurredOn, today)) return "invalid_change";
    if (!newValue && first.endedOn !== undefined && first.endedOn < change.occurredOn) return "invalid_change";
  }
  const changes = newValue
    || (change.description !== undefined && change.description !== first.description)
    || (change.occurredOn !== undefined && change.occurredOn !== first.occurredOn);
  return changes ? null : "invalid_change";
}

const TARGET_COUNT: Record<MemorySuggestionCandidate["type"], (count: number) => boolean> = {
  add: (count) => count === 0,
  correct: (count) => count === 1,
  mark_past: (count) => count === 1,
  merge: (count) => count >= 2,
};

export function evaluateMemorySuggestion(
  candidate: MemorySuggestionCandidate,
  context: MemorySuggestionContext,
): MemorySuggestionVerdict {
  const reject = (reason: MemorySuggestionRejection): MemorySuggestionVerdict => ({ ok: false, reason });

  const message = quotedMessage(candidate, context.conversations);
  if (!message) return reject("source_missing");
  if (!isUserQuote(candidate.origin.quote, message.content)) return reject("quote_not_found");

  const ids = new Set(candidate.targets.map((target) => target.id));
  if (ids.size !== candidate.targets.length || !TARGET_COUNT[candidate.type](ids.size)) {
    return reject("invalid_change");
  }
  const targets: StoredPersonalDataField[] = [];
  for (const target of candidate.targets) {
    const field = context.fields.find((item) => item.id === target.id);
    if (!field || field.revision !== target.revision) return reject("stale");
    targets.push(field);
  }

  const problem = changeProblem(candidate, targets, context);
  if (problem) return reject(problem);

  const fingerprints = fingerprintsOf(candidate, targets);
  // Una caducada no bloquea: los datos cambiaron y puede volver a tener sentido.
  const repeated = context.suggestions.some((other) => (
    other.id !== context.ignoreId
    && other.status !== "expired"
    && (other.fingerprints.content === fingerprints.content || other.fingerprints.origin === fingerprints.origin)
  ));
  if (repeated) return reject("duplicate");

  return { ok: true, date: civilDateOf(new Date(message.created_at)), fingerprints };
}
