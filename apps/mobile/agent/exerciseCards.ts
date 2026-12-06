import { EXERCISE_CATALOG_IMAGE_BASE_URL } from "../catalogs/imageUris";

/**
 * Ficha de un ejercicio del catálogo que Coach enseña debajo de su respuesta
 * con la tool `show_exercises`. Solo se muestra: no es una rutina ni se guarda
 * en ningún otro sitio que el propio mensaje del chat.
 */
export type ChatExerciseCard = {
  source_id: string;
  item_id: string;
  name: string;
  muscle_group: string;
  equipment: string;
  image_uri: string;
};

export const SHOW_EXERCISES_TOOL_NAME = "show_exercises";

/** Tope defensivo al leer mensajes guardados o backups manipulados. */
const MAX_STORED_CARDS = 24;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Las imágenes solo pueden venir del catálogo publicado: un backup o un
 * almacenamiento manipulado no debe poder hacer que el chat cargue una URL
 * arbitraria.
 */
function isCatalogImageUri(value: unknown): value is string {
  return typeof value === "string"
    && value.startsWith(`${EXERCISE_CATALOG_IMAGE_BASE_URL}/`)
    && !value.includes("..");
}

export function normalizeExerciseCard(raw: unknown): ChatExerciseCard | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (!isNonEmptyString(record.source_id) || !isNonEmptyString(record.item_id) || !isNonEmptyString(record.name)) {
    return null;
  }
  if (!isCatalogImageUri(record.image_uri)) return null;
  return {
    source_id: record.source_id,
    item_id: record.item_id,
    name: record.name,
    muscle_group: typeof record.muscle_group === "string" ? record.muscle_group : "",
    equipment: typeof record.equipment === "string" ? record.equipment : "",
    image_uri: record.image_uri,
  };
}

export function normalizeExerciseCards(raw: unknown): ChatExerciseCard[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cards = raw
    .map(normalizeExerciseCard)
    .filter((card): card is ChatExerciseCard => card !== null)
    .slice(0, MAX_STORED_CARDS);
  return cards.length > 0 ? cards : undefined;
}

/**
 * Extrae las fichas de la salida de `show_exercises`. Se lee de la salida, y
 * no de un efecto lateral del handler, para que una respuesta repetida por el
 * coordinador de operaciones produzca las mismas fichas.
 */
export function exerciseCardsFromToolOutput(output: string): ChatExerciseCard[] {
  try {
    const parsed = JSON.parse(output) as { mostrados?: unknown };
    if (!Array.isArray(parsed.mostrados)) return [];
    return parsed.mostrados
      .map((entry) => {
        if (!entry || typeof entry !== "object") return null;
        const record = entry as Record<string, unknown>;
        return normalizeExerciseCard({
          source_id: record.source_id,
          item_id: record.item_id,
          name: record.nombre,
          muscle_group: record.musculo_principal,
          equipment: record.equipamiento,
          image_uri: record.imagen,
        });
      })
      .filter((card): card is ChatExerciseCard => card !== null);
  } catch {
    return [];
  }
}

/** Une las fichas de varias llamadas del mismo turno sin repetir ejercicios. */
export function mergeExerciseCards(current: ChatExerciseCard[], next: ChatExerciseCard[]): ChatExerciseCard[] {
  const seen = new Set(current.map((card) => `${card.source_id}:${card.item_id}`));
  const merged = [...current];
  for (const card of next) {
    const key = `${card.source_id}:${card.item_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(card);
  }
  return merged;
}
