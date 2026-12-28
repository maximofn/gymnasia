/**
 * Cómo se le cuenta al usuario una sugerencia de memoria (GYM-301, ticket para
 * mostrar y resolver las sugerencias de memoria): el antes y el después, la
 * pregunta y qué hace cada botón. Sin React, para poder probarlo.
 */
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

/** `null` si ya no están los datos de los que habla. */
export function presentMemorySuggestion(
  suggestion: PendingMemorySuggestion,
  memory: PersonalDataStore,
  conversations: Pick<StoredConversations, "threads">,
): MemorySuggestionView | null {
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
  if (!after) return null;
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
