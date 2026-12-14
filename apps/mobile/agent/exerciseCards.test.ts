import { describe, expect, it } from "vitest";

import { EXERCISE_CATALOG_IMAGE_BASE_URL, exerciseCatalogImageUri } from "../catalogs/imageUris";
import { normalizeChatMessage, type ChatMessage } from "./chatModel";
import {
  exerciseCardsFromToolOutput,
  mergeExerciseCards,
  normalizeExerciseCards,
  type ChatExerciseCard,
} from "./exerciseCards";
import { SHOW_EXERCISES_MAX } from "./toolDefinitions";
import { createAgentToolExecutor, type ToolExerciseRepoEntry } from "./toolExecutor";

function exercise(id: string, name: string): ToolExerciseRepoEntry {
  return {
    id,
    sourceId: "gymnasia_exercises",
    name,
    image_male: `images/${id}-male.webp`,
    image_female: `images/${id}-female.webp`,
    muscle_group: "glúteos",
    secondary_muscles: [],
    equipment: "peso corporal",
    difficulty: "beginner",
    instructions: "Instrucciones.",
  } as ToolExerciseRepoEntry;
}

const catalog = [
  exercise("gato-vaca", "Gato-vaca"),
  exercise("marcha-en-el-sitio", "Marcha en el sitio"),
];

const execute = createAgentToolExecutor({
  loadPersonalData: async () => [],
  savePersonalData: async () => {},
  loadMeasurements: async () => [],
  createId: (prefix) => `${prefix}_test`,
  getExerciseImageUrl: (entry, sex) => exerciseCatalogImageUri(entry, sex),
  submitFeedbackIssue: async () => ({ status: "canceled" as const }),
});

const ref = (item_id: string) => ({ source_id: "gymnasia_exercises", item_id });

async function show(exercises: unknown[], context: Parameters<typeof execute>[2] = { exercisesRepo: catalog }) {
  return execute("show_exercises", { exercises }, context);
}

describe("show_exercises", () => {
  it("devuelve las fichas en el orden pedido, con imagen del catálogo", async () => {
    const output = await show([ref("marcha-en-el-sitio"), ref("gato-vaca")]);
    const cards = exerciseCardsFromToolOutput(output);
    expect(cards.map((card) => card.item_id)).toEqual(["marcha-en-el-sitio", "gato-vaca"]);
    expect(cards[0]).toEqual({
      source_id: "gymnasia_exercises",
      item_id: "marcha-en-el-sitio",
      name: "Marcha en el sitio",
      muscle_group: "glúteos",
      equipment: "peso corporal",
      image_uri: `${EXERCISE_CATALOG_IMAGE_BASE_URL}/images/marcha-en-el-sitio-male.webp`,
    });
  });

  it("enseña los que existen y devuelve aparte los que no están en el catálogo", async () => {
    const parsed = JSON.parse(await show([ref("gato-vaca"), ref("inventado")]));
    expect(parsed.mostrados.map((entry: { item_id: string }) => entry.item_id)).toEqual(["gato-vaca"]);
    expect(parsed.no_encontrados).toEqual([ref("inventado")]);
  });

  it("falla y pide buscar si ninguno existe", async () => {
    const parsed = JSON.parse(await show([ref("inventado")]));
    expect(parsed.error).toBe("exercises_not_found");
    expect(exerciseCardsFromToolOutput(JSON.stringify(parsed))).toEqual([]);
  });

  it("no repite el mismo ejercicio", async () => {
    const cards = exerciseCardsFromToolOutput(await show([ref("gato-vaca"), ref("gato-vaca")]));
    expect(cards).toHaveLength(1);
  });

  it(`rechaza más de ${SHOW_EXERCISES_MAX} fichas`, async () => {
    const many = Array.from({ length: SHOW_EXERCISES_MAX + 1 }, (_, index) => ref(`e${index}`));
    expect(JSON.parse(await show(many)).error).toBe("too_many_exercises");
  });

  it("resuelve en el catálogo remoto los ejercicios que no están cargados", async () => {
    const requested: string[][] = [];
    const cards = exerciseCardsFromToolOutput(await show([ref("gato-vaca")], {
      exercisesRepo: [],
      resolveExerciseCatalogIds: async (ids) => {
        requested.push(ids);
        return catalog.filter((entry) => ids.includes(entry.id));
      },
    }));
    expect(requested).toEqual([["gato-vaca"]]);
    expect(cards.map((card) => card.item_id)).toEqual(["gato-vaca"]);
  });
});

describe("fichas guardadas en el chat", () => {
  const card: ChatExerciseCard = {
    source_id: "gymnasia_exercises",
    item_id: "gato-vaca",
    name: "Gato-vaca",
    muscle_group: "zona lumbar",
    equipment: "peso corporal",
    image_uri: `${EXERCISE_CATALOG_IMAGE_BASE_URL}/images/gato-vaca-male.webp`,
  };

  it("descarta fichas con imágenes ajenas al catálogo o rutas que salen de él", () => {
    expect(normalizeExerciseCards([
      card,
      { ...card, item_id: "x", image_uri: "https://example.com/tracker.png" },
      { ...card, item_id: "y", image_uri: `${EXERCISE_CATALOG_IMAGE_BASE_URL}/../../secret` },
      { ...card, item_id: "" },
      "basura",
    ])).toEqual([card]);
    expect(normalizeExerciseCards([])).toBeUndefined();
    expect(normalizeExerciseCards("no es una lista")).toBeUndefined();
  });

  it("sobreviven a la recarga solo en respuestas de Coach", () => {
    const base = { id: "m1", content: "Prueba esto", created_at: "2026-12-06T10:00:00.000Z" };
    const assistant = normalizeChatMessage({ ...base, role: "assistant", exercise_cards: [card] } as ChatMessage, 0);
    const user = normalizeChatMessage({ ...base, role: "user", exercise_cards: [card] } as ChatMessage, 0);
    expect(assistant.exercise_cards).toEqual([card]);
    expect(user.exercise_cards).toBeUndefined();
  });

  it("une las fichas de varias llamadas del mismo turno sin duplicarlas", () => {
    const other = { ...card, item_id: "marcha-en-el-sitio" };
    expect(mergeExerciseCards([card], [card, other]).map((entry) => entry.item_id)).toEqual(["gato-vaca", "marcha-en-el-sitio"]);
  });
});
