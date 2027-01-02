/**
 * Cómo se le cuenta al usuario una sugerencia de memoria (GYM-301, ticket para
 * mostrar y resolver las sugerencias de memoria): el antes y el después, la
 * pregunta y qué hace cada botón. Sin React, para poder probarlo.
 */
import { QUESTION_PROMPT_MAX_CHARS } from "./chatQuestions";
import type { StoredConversations } from "./conversationSearch";
import { memorySuggestionOperationId } from "./memorySuggestionService";
import type { MemorySuggestionType, PendingMemorySuggestion } from "./memorySuggestions";
import {
  applyMemorySuggestion,
  MEMORY_SUGGESTION_TOOL_NAME,
  personalDataKind,
  type PersonalDataField,
  type PersonalDataKind,
  type PersonalDataStore,
} from "./personalData";
import { canonicalJson, listUndoEntries } from "./toolUndoJournal";

export const MEMORY_KIND_LABELS: Record<PersonalDataKind, string> = {
  stable: "Rasgo",
  event: "Hecho puntual",
  preference: "Preferencia",
  instruction: "Instrucción",
};

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

/** «2026-12-12» → «12 dic 2026». Si no es una fecha, la devuelve tal cual. */
export function formatMemoryCivilDate(civilDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(civilDate);
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  if (!match || !month) return civilDate;
  return `${Number(match[3])} ${month} ${match[1]}`;
}

/** `stable`: el usuario dice que el hecho puntual es algo crónico. */
export type MemorySuggestionAction = "accept" | "reject" | "stable";

export type MemorySuggestionOption = { label: string; action: MemorySuggestionAction };

export type MemoryFieldView = {
  key: string;
  value: string;
  /** Tipo y fechas: «Hecho puntual · 10 sept 2026 · Ya pasó (20 dic 2026)». */
  detail: string;
  description: string | null;
};

export type MemorySuggestionView = {
  id: string;
  type: MemorySuggestionType;
  question: string;
  before: MemoryFieldView[];
  after: MemoryFieldView[];
  quote: string;
  /** «Entreno · 27 dic 2026». */
  source: string;
  options: MemorySuggestionOption[];
};

export type AppliedMemorySuggestionView = {
  /** Identificador de la entrada en el historial de deshacer. */
  entryId: string;
  committedAt: number;
  before: MemoryFieldView[];
  after: MemoryFieldView[];
};

function fieldView(field: PersonalDataField, withDescription: boolean): MemoryFieldView {
  return {
    key: field.key,
    value: field.value,
    detail: [
      MEMORY_KIND_LABELS[personalDataKind(field)],
      ...(field.occurredOn ? [formatMemoryCivilDate(field.occurredOn)] : []),
      ...(field.endedOn ? [`Ya pasó (${formatMemoryCivilDate(field.endedOn)})`] : []),
    ].join(" · "),
    description: withDescription && field.description ? field.description : null,
  };
}

/** La descripción solo se enseña si es parte del cambio. */
function views(before: readonly PersonalDataField[], after: readonly PersonalDataField[]) {
  const withDescription = before.length !== 1 || after.length !== 1 || before[0].description !== after[0].description;
  return {
    before: before.map((field) => fieldView(field, withDescription)),
    after: after.map((field) => fieldView(field, withDescription)),
  };
}

/**
 * Comida, peso e imagen corporal. «Me salté la cena» no debe acabar siendo un
 * rasgo, así que en estos datos no se ofrece «Es algo crónico». Puede fallar: el
 * usuario siempre puede cambiar el tipo a mano en Ajustes.
 */
const FOOD_AND_BODY = new RegExp(
  "\\b(?:"
  + "como (?:poco|mucho|mal|bien|fatal|menos|mas|demasiado)|com(?:er|e|i|io|ido|iendo|ia|idas?|ilon|ilona)|cen(?:a|as|ar|e|o|ado|ando|aba)|desayun\\w*|almuerz\\w*|almorz\\w*"
  + "|meriend\\w*|merend\\w*|diet\\w*|hambr\\w*|apetit\\w*|ayun\\w*|atrac(?:on|ones)|calori\\w*|picote\\w*|antoj\\w*"
  + "|aliment\\w*|nutric\\w*|ingest\\w*|raciones|vomit\\w*|purg\\w*|laxant\\w*|sacia\\w*"
  + "|pes(?:o|a|ar|e|aba|ado)|kilos?|kg|adelgaz\\w*|engord\\w*|gord\\w*|flac\\w*|delgad\\w*|obes\\w*|sobrepeso"
  + "|barriga|tripa|grasa|hinchad\\w*|cuerpo|corporal\\w*|figura|silueta|cintura|talla|michelin\\w*|espejo"
  + ")\\b",
);

export function mentionsFoodOrBody(...texts: readonly string[]): boolean {
  return FOOD_AND_BODY.test(
    texts.join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es"),
  );
}

function questionAndOptions(
  suggestion: PendingMemorySuggestion,
  targets: readonly PersonalDataField[],
): Pick<MemorySuggestionView, "question" | "options"> {
  switch (suggestion.type) {
    case "add":
      return {
        question: "¿Quieres que recuerde esto?",
        options: [{ label: "Sí, recuérdalo", action: "accept" }, { label: "No", action: "reject" }],
      };
    case "mark_past": {
      const sensitive = mentionsFoodOrBody(
        suggestion.origin.quote, ...targets.flatMap((field) => [field.key, field.description, field.value]),
      );
      return {
        question: "¿Sigue siendo así?",
        options: [
          { label: "Ya no", action: "accept" },
          { label: "Sigue igual", action: "reject" },
          ...(sensitive ? [] : [{ label: "Es algo crónico", action: "stable" as const }]),
        ],
      };
    }
    case "merge":
      return {
        question: "Esto está apuntado varias veces. ¿Lo junto?",
        options: [{ label: "Sí, júntalo", action: "accept" }, { label: "Déjalo como está", action: "reject" }],
      };
    case "correct": {
      const { kind, occurredOn } = suggestion.change;
      const demotion = kind === "event" && personalDataKind(targets[0]) !== "event";
      return {
        question: demotion && occurredOn
          ? `¿Fue algo puntual del ${formatMemoryCivilDate(occurredOn)}?`
          : "¿Lo cambio?",
        options: [{ label: "Sí, cámbialo", action: "accept" }, { label: "Déjalo como está", action: "reject" }],
      };
    }
  }
}

/** El dato tal como está y como quedaría; `null` si ya no están los afectados. */
function beforeAndAfter(suggestion: PendingMemorySuggestion, memory: PersonalDataStore) {
  const targets = suggestion.targets.map((target) => memory.fields.find((field) => field.id === target.id));
  if (targets.some((field) => !field)) return null;
  const found = targets as PersonalDataField[];
  // El «después» sale de aplicar el cambio de verdad, sin guardarlo: así lo que
  // se enseña no puede ser distinto de lo que se escribe al aceptar.
  const applied = applyMemorySuggestion(memory, {
    operationId: memorySuggestionOperationId(suggestion.id),
    type: suggestion.type,
    targetIds: suggestion.targets.map((target) => target.id),
    change: suggestion.change,
    source: { threadId: suggestion.origin.threadId, messageId: suggestion.origin.messageId },
  }).fields;
  const after = suggestion.type === "add"
    ? applied[applied.length - 1]
    : applied.find((field) => field.id === suggestion.targets[0].id);
  return after ? { found, after } : null;
}

function clip(text: string, max: number): string {
  const characters = Array.from(text.replace(/\s+/gu, " ").trim());
  return characters.length <= max ? characters.join("") : `${characters.slice(0, Math.max(0, max - 1)).join("")}…`;
}

/** Recorta los datos, no la pregunta, para que quepa en una tarjeta del chat. */
function fitPrompt(build: (...parts: string[]) => string, ...parts: string[]): string {
  let room = QUESTION_PROMPT_MAX_CHARS - Array.from(build(...parts.map(() => ""))).length;
  const fitted: string[] = [];
  // Los cortos primero: lo que no usan queda para los largos.
  const order = parts.map((_, index) => index).sort((a, b) => parts[a].length - parts[b].length);
  order.forEach((index, position) => {
    fitted[index] = clip(parts[index], Math.floor(room / (order.length - position)));
    room -= Array.from(fitted[index]).length;
  });
  return build(...fitted);
}

/** Pregunta de una corrección cuando solo cambia una cosa; si no, `null`. */
function correctionPrompt(before: PersonalDataField, after: PersonalDataField): string | null {
  const name = (field: PersonalDataField) => `${field.key}: ${field.value}`;
  const changes = {
    text: before.key !== after.key || before.value !== after.value,
    description: before.description !== after.description,
    kind: personalDataKind(before) !== personalDataKind(after),
    date: before.occurredOn !== after.occurredOn,
  };
  const kind = personalDataKind(after);
  const date = after.occurredOn ? formatMemoryCivilDate(after.occurredOn) : null;
  if (changes.text) {
    if (changes.description || changes.kind || changes.date) return null;
    return fitPrompt(
      (old, next) => `Tengo apuntado «${old}». ¿Lo cambio por «${next}»?`,
      name(before), before.key === after.key ? after.value : name(after),
    );
  }
  if (changes.description) {
    if (changes.kind || changes.date || !after.description) return null;
    return fitPrompt((old, next) => `Tengo apuntado «${old}». ¿Cambio su explicación por «${next}»?`, name(before), after.description);
  }
  if (changes.kind && kind === "event" && date) {
    return fitPrompt((old) => `Tengo apuntado «${old}». ¿Fue algo puntual del ${date}?`, name(before));
  }
  if (changes.kind && kind === "preference" && !changes.date) {
    return fitPrompt((old) => `Tengo apuntado «${old}». ¿Lo guardo como una preferencia tuya?`, name(before));
  }
  if (!changes.kind && changes.date && date) {
    return fitPrompt((old) => `Tengo apuntado «${old}». ¿Cambio su fecha al ${date}?`, name(before));
  }
  return null;
}

/**
 * La pregunta para el chat, donde no se ven el antes y el después: tiene que
 * decir ella sola qué va a cambiar. Si no puede, `null` y se responde en Ajustes.
 */
export function chatMemorySuggestionQuestion(
  suggestion: PendingMemorySuggestion,
  memory: PersonalDataStore,
): { prompt: string; options: MemorySuggestionOption[] } | null {
  const change = beforeAndAfter(suggestion, memory);
  if (!change) return null;
  const { found, after } = change;
  const subject = found[0] ?? after;
  const text = `${subject.key}: ${subject.value}`;
  const date = subject.occurredOn ? ` (${formatMemoryCivilDate(subject.occurredOn)})` : "";
  let prompt: string | null;
  switch (suggestion.type) {
    case "add":
      prompt = fitPrompt((value) => `¿Quieres que recuerde esto? «${value}»${date}`, text);
      break;
    case "mark_past":
      prompt = fitPrompt((value) => `Tengo apuntado: «${value}»${date}. ¿Sigue siendo así?`, text);
      break;
    case "merge":
      prompt = fitPrompt((value) => `Tengo apuntado lo mismo varias veces. ¿Lo junto en «${value}»?`, `${after.key}: ${after.value}`);
      break;
    case "correct":
      prompt = correctionPrompt(found[0], after);
      break;
  }
  return prompt ? { prompt, options: questionAndOptions(suggestion, found).options } : null;
}

/** `null` si ya no están los datos de los que habla. */
export function presentMemorySuggestion(
  suggestion: PendingMemorySuggestion,
  memory: PersonalDataStore,
  conversations: Pick<StoredConversations, "threads">,
): MemorySuggestionView | null {
  const change = beforeAndAfter(suggestion, memory);
  if (!change) return null;
  const { found, after } = change;
  const title = conversations.threads?.find((thread) => thread.id === suggestion.origin.threadId)?.title?.trim();
  return {
    id: suggestion.id,
    type: suggestion.type,
    ...questionAndOptions(suggestion, found),
    ...views(found, [after]),
    quote: suggestion.origin.quote,
    source: `${title || "Conversación"} · ${formatMemoryCivilDate(suggestion.origin.date)}`,
  };
}

/** Sugerencias aceptadas que aún se pueden deshacer, de la más reciente a la más antigua. */
export function presentAppliedMemorySuggestions(
  memory: Pick<PersonalDataStore, "toolUndoJournal">,
  now: number,
): AppliedMemorySuggestionView[] {
  return listUndoEntries(memory.toolUndoJournal, now)
    .filter((entry) => entry.toolName === MEMORY_SUGGESTION_TOOL_NAME)
    .map((entry) => {
      const slices = entry.slices.flatMap((slice) => (slice.kind === "personal_data" ? [slice] : []));
      const missingFrom = (others: readonly unknown[]) => {
        const known = new Set(others.map(canonicalJson));
        return (field: unknown) => !known.has(canonicalJson(field));
      };
      const before = slices.flatMap((slice) => slice.before.filter(missingFrom(slice.after)));
      const after = slices.flatMap((slice) => slice.after.filter(missingFrom(slice.before)));
      return {
        entryId: entry.id,
        committedAt: entry.committedAt,
        ...views(before as PersonalDataField[], after as PersonalDataField[]),
      };
    });
}
