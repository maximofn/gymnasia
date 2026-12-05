import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createAgentToolExecutor, type ToolExerciseRepoEntry } from "./toolExecutor";

/**
 * Regresión del feedback de un usuario: Coach le propuso una rutina de
 * movilidad de piernas y cadera con ejercicios que no estaban en el catálogo,
 * así que se guardaron sin imagen ni instrucciones. Se comprueba contra los
 * JSON reales de `ejercicios/` que las consultas que usó Coach (y sus
 * variantes de grafía) encuentran ahora el ejercicio correcto.
 */
const EXERCISES_DIR = join(new URL(".", import.meta.url).pathname, "..", "..", "..", "ejercicios");

function loadCatalog(): ToolExerciseRepoEntry[] {
  return readdirSync(EXERCISES_DIR)
    .filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(readFileSync(join(EXERCISES_DIR, file), "utf8")) as Record<string, unknown>)
    .filter((entry) => typeof entry.id === "string" && typeof entry.name === "string")
    .map((entry) => ({ ...entry, sourceId: "gymnasia_exercises" }) as ToolExerciseRepoEntry);
}

const catalog = loadCatalog();
const execute = createAgentToolExecutor({
  loadPersonalData: async () => [],
  savePersonalData: async () => {},
  loadMeasurements: async () => [],
  createId: (prefix) => `${prefix}_test`,
  getExerciseImageUrl: (exercise, sex) => `${sex}/${exercise.image_male}`,
  submitFeedbackIssue: async () => ({ status: "canceled" as const }),
});

async function searchIds(query: string): Promise<string[]> {
  const output = JSON.parse(await execute("search_exercises", { query }, { exercisesRepo: catalog })) as {
    results: Array<{ item_id: string }>;
  };
  return output.results.map((result) => result.item_id);
}

describe("ejercicios de movilidad de piernas y cadera", () => {
  it.each([
    ["gato-vaca", "gato-vaca"],
    ["gato vaca", "gato-vaca"],
    ["Gato-Vaca", "gato-vaca"],
    ["90/90", "transiciones-90-90-cadera"],
    ["90 90", "transiciones-90-90-cadera"],
    ["transiciones 90/90 de cadera", "transiciones-90-90-cadera"],
    ["balanceo de pierna", "balanceo-pierna-adelante-atras"],
    ["balanceo de pierna adelante y atrás", "balanceo-pierna-adelante-atras"],
    ["círculos de cadera", "circulos-cadera-de-pie"],
    ["circulos de cadera", "circulos-cadera-de-pie"],
    ["flexor de cadera con rodilla apoyada", "estiramiento-flexor-cadera-rodilla-apoyada"],
    ["zancada baja", "estiramiento-flexor-cadera-rodilla-apoyada"],
    ["marcha en el sitio", "marcha-en-el-sitio"],
    ["sentadilla profunda con balanceo", "sentadilla-profunda-balanceo-lateral"],
  ])("«%s» devuelve %s como primer resultado", async (query, expectedId) => {
    const ids = await searchIds(query);
    expect(ids[0]).toBe(expectedId);
  });

  it.each([
    ["marcha", "marcha-en-el-sitio"],
    ["flexor de cadera", "estiramiento-flexor-cadera-rodilla-apoyada"],
  ])("la consulta genérica «%s» incluye %s entre los resultados", async (query, expectedId) => {
    expect(await searchIds(query)).toContain(expectedId);
  });

  it("cada ejercicio nuevo tiene ficha completa de peso corporal para principiantes", () => {
    const ids = [
      "gato-vaca",
      "transiciones-90-90-cadera",
      "balanceo-pierna-adelante-atras",
      "circulos-cadera-de-pie",
      "estiramiento-flexor-cadera-rodilla-apoyada",
      "marcha-en-el-sitio",
      "sentadilla-profunda-balanceo-lateral",
    ];
    for (const id of ids) {
      const entry = catalog.find((exercise) => exercise.id === id);
      expect(entry, id).toBeDefined();
      expect(entry).toMatchObject({
        image_male: `images/${id}-male.webp`,
        image_female: `images/${id}-female.webp`,
        equipment: "peso corporal",
        difficulty: "beginner",
      });
      expect(entry?.instructions.length).toBeGreaterThan(80);
    }
  });
});
