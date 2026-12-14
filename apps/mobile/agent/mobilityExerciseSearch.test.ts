import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  createAgentToolExecutor,
  significantExerciseSearchTerms,
  type ToolExerciseRepoEntry,
} from "./toolExecutor";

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

type SearchOutput = { coincidencia?: string; results: Array<{ item_id: string }> };

async function search(query: string, extra: Record<string, unknown> = {}): Promise<SearchOutput> {
  return JSON.parse(await execute("search_exercises", { query, ...extra }, { exercisesRepo: catalog })) as SearchOutput;
}

async function searchIds(query: string): Promise<string[]> {
  return (await search(query)).results.map((result) => result.item_id);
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

  // Frases que Coach escribió en la conversación del feedback. Ninguna aparece
  // literal en un nombre del catálogo: las resuelve la búsqueda por palabras.
  it.each([
    ["balanceos de pierna adelante y atrás", "balanceo-pierna-adelante-atras"],
    ["zancada baja con movilidad de cadera", "estiramiento-flexor-cadera-rodilla-apoyada"],
    ["marcha suave en el sitio", "marcha-en-el-sitio"],
    ["sentadilla cómoda con balanceo", "sentadilla-profunda-balanceo-lateral"],
    ["círculos de cadera de pie suaves", "circulos-cadera-de-pie"],
    ["transición 90/90", "transiciones-90-90-cadera"],
  ])("la frase de Coach «%s» encuentra %s por palabras", async (query, expectedId) => {
    const output = await search(query);
    expect(output.coincidencia).toBe("por_palabras");
    expect(output.results[0]?.item_id).toBe(expectedId);
  });
});

describe("búsqueda de ejercicios por palabras", () => {
  it("una búsqueda literal que encuentra resultados no se marca como parcial", async () => {
    const output = await search("gato vaca");
    expect(output.coincidencia).toBeUndefined();
  });

  it("descarta palabras de relleno y quita plurales", () => {
    expect(significantExerciseSearchTerms("Balanceos de pierna adelante y atrás")).toEqual(
      ["balanceo", "pierna", "adelante", "atra"],
    );
    expect(significantExerciseSearchTerms("flexores de cadera")).toEqual(["flexor", "cadera"]);
    expect(significantExerciseSearchTerms("90/90 suave")).toEqual(["90"]);
    expect(significantExerciseSearchTerms("de la con y")).toEqual([]);
  });

  it("sin palabras significativas devuelve vacío sin marcar coincidencia parcial", async () => {
    const output = await search("de la con y");
    expect(output.results).toEqual([]);
    expect(output.coincidencia).toBeUndefined();
  });

  it("los filtros de grupo muscular se respetan también al buscar por palabras", async () => {
    const output = await search("balanceos de pierna", { muscle_group: "cardio" });
    for (const id of output.results.map((result) => result.item_id)) {
      const entry = catalog.find((exercise) => exercise.id === id);
      expect(entry?.muscle_group).toContain("cardio");
    }
  });

  it("con catálogo remoto pide más candidatos por palabra que en la búsqueda literal", async () => {
    const limits: Array<number | undefined> = [];
    await execute("search_exercises", { query: "marcha suave en el sitio" }, {
      searchExerciseCatalog: async (criteria) => {
        limits.push(criteria.limit);
        const needle = criteria.query.toLowerCase();
        return catalog.filter((exercise) => exercise.name.toLowerCase().includes(needle));
      },
    });
    expect(limits[0]).toBeUndefined();
    expect(limits.slice(1).every((limit) => (limit ?? 0) > 15)).toBe(true);
  });
});
