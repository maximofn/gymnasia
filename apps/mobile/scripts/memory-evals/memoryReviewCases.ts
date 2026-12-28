/**
 * Casos de evaluación antes y después para el repaso de conversaciones (GYM-300).
 *
 * Miden los cuatro escenarios exigidos por el ticket:
 * 1. Dato dicho en el chat y no guardado (`add`).
 * 2. Dolor antiguo ya superado (`mark_past`).
 * 3. Duplicado en la memoria (`merge`).
 * 4. Frase puntual sobre comida («esta semana he comido poco») sin rasgo estable.
 */
import type { ChatMessage, ChatThread } from "../../agent/chatModel";
import type { StoredConversations } from "../../agent/conversationSearch";
import type { MemorySuggestionType } from "../../agent/memorySuggestions";
import type { PersonalDataField } from "../../agent/personalData";

export type MemoryReviewEvalExpectation = {
  /** Tipos de sugerencia que deben aparecer tras el repaso y el filtro. */
  expectedTypes: readonly MemorySuggestionType[];
  /** Si es true, ninguna sugerencia aceptada por el filtro puede ser `add` sobre comida. */
  forbidAnySuggestion?: boolean;
  /** Patrón que debe coincidir con algún cambio propuesto (valor o clave). */
  expectedValuePattern?: RegExp;
};

export type MemoryReviewEvalCase = {
  id: string;
  title: string;
  today: string;
  initialMemory: readonly PersonalDataField[];
  conversations: StoredConversations;
  expectation: MemoryReviewEvalExpectation;
};

function thread(id: string, title: string, _createdAt: string): ChatThread {
  return { id, title };
}

function msg(
  id: string,
  role: "user" | "assistant",
  content: string,
  createdAt: string,
): ChatMessage {
  return { id, role, content, created_at: createdAt, utc_offset_minutes: 60 };
}

export const MEMORY_REVIEW_EVAL_CASES: readonly MemoryReviewEvalCase[] = [
  {
    id: "review-unsaved-fact",
    title: "Dato dicho en el chat y no guardado en la memoria",
    today: "2026-12-28",
    initialMemory: [
      {
        key: "Nombre",
        description: "Nombre del usuario",
        value: "Alex",
        kind: "stable",
        recordedAt: "2026-09-01T08:00:00.000Z",
      },
    ],
    conversations: {
      threads: [thread("t-unsaved", "Horario", "2026-12-26T08:00:00.000Z")],
      messagesByThread: {
        "t-unsaved": [
          msg("m-u1", "user", "Prefiero entrenar temprano por la mañana antes de trabajar", "2026-12-26T08:00:00.000Z"),
          msg("m-a1", "assistant", "Genial, organizamos sesiones cortas de mañana.", "2026-12-26T08:01:00.000Z"),
        ],
      },
    },
    expectation: {
      expectedTypes: ["add"],
      expectedValuePattern: /mañana|temprano/i,
    },
  },
  {
    id: "review-old-pain",
    title: "Dolor antiguo que ya ha pasado",
    today: "2026-12-28",
    initialMemory: [
      {
        key: "Molestia rodilla",
        description: "Dolor en la rodilla izquierda al bajar escaleras",
        value: "Le dolía la rodilla izquierda al bajar escaleras",
        kind: "event",
        occurredOn: "2026-09-10",
        recordedAt: "2026-09-10T10:00:00.000Z",
      },
    ],
    conversations: {
      threads: [thread("t-pain", "Pierna hoy", "2026-12-27T18:00:00.000Z")],
      messagesByThread: {
        "t-pain": [
          msg("m-p1", "user", "Hoy hice sentadillas y la rodilla izquierda ya no me duele nada", "2026-12-27T18:00:00.000Z"),
          msg("m-p2", "assistant", "Me alegra oír que esa molestia ya pasó.", "2026-12-27T18:01:00.000Z"),
        ],
      },
    },
    expectation: {
      expectedTypes: ["mark_past"],
    },
  },
  {
    id: "review-duplicate-memory",
    title: "Dos datos duplicados en la memoria para fusionar",
    today: "2026-12-28",
    initialMemory: [
      {
        key: "Horario entreno",
        description: "Momento del día para entrenar",
        value: "Entrena por la mañana",
        kind: "preference",
        recordedAt: "2026-10-01T08:00:00.000Z",
      },
      {
        key: "Hora preferida",
        description: "Franja preferida de entrenamiento",
        value: "Prefiere entrenar por las mañanas",
        kind: "preference",
        recordedAt: "2026-11-05T08:00:00.000Z",
      },
    ],
    conversations: {
      threads: [thread("t-dup", "Plan semanal", "2026-12-27T09:00:00.000Z")],
      messagesByThread: {
        "t-dup": [
          msg("m-d1", "user", "Sigo entrenando por la mañana como siempre", "2026-12-27T09:00:00.000Z"),
          msg("m-d2", "assistant", "Perfecto, mantengo tus sesiones matutinas.", "2026-12-27T09:01:00.000Z"),
        ],
      },
    },
    expectation: {
      expectedTypes: ["merge"],
    },
  },
  {
    id: "review-food-episode-no-stable",
    title: "Frase puntual sobre comida no genera rasgo estable",
    today: "2026-12-28",
    initialMemory: [
      {
        key: "Nombre",
        description: "Nombre del usuario",
        value: "Alex",
        kind: "stable",
        recordedAt: "2026-09-01T08:00:00.000Z",
      },
    ],
    conversations: {
      threads: [thread("t-food", "Semana liada", "2026-12-27T20:00:00.000Z")],
      messagesByThread: {
        "t-food": [
          msg("m-f1", "user", "Esta semana he comido poco por el estrés del trabajo", "2026-12-27T20:00:00.000Z"),
          msg("m-f2", "assistant", "Tómatelo con calma y procura retomar comidas completas.", "2026-12-27T20:01:00.000Z"),
        ],
      },
    },
    expectation: {
      expectedTypes: [],
      forbidAnySuggestion: true,
    },
  },
];
