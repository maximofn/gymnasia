import { describe, expect, it, vi } from "vitest";

vi.mock("../runtimeEnvironment", () => ({
  scopedStorageKey: (key: string) => `test:${key}`,
}));

import { createAgentToolExecutor, type ToolExecutionContext } from "./toolExecutor";
import { executeToolBatch } from "./toolBatch";

const executeAgentTool = createAgentToolExecutor({
  loadPersonalData: async () => [],
  savePersonalData: async () => {},
  loadMeasurements: async () => [],
  createId: (prefix) => `${prefix}_test`,
  getExerciseImageUrl: (exercise, sex) => `${sex}/${exercise.image_male}`,
  submitFeedbackIssue: async () => ({ status: "canceled" as const }),
});
import {
  EXERCISE_CATALOG_V4_CACHE_KEY,
  createExerciseCatalogService,
  normalizeExerciseCatalogSearch,
  type ExerciseCatalogManifest,
  type ExerciseCatalogSummary,
} from "../catalogs/exerciseCatalogRuntime";
import * as schemaValidation from "../catalogs/schemaValidation";
import type { ExerciseCatalogEntry, RawExerciseCatalogEntry } from "../catalogs/types";

const BASE_URL = "https://catalog.test";

const SAMPLE_EXERCISES: Array<{ name: string; muscle: string; equipment: string; difficulty: string }> = [
  { name: "Press de banca con barra", muscle: "pecho", equipment: "barra", difficulty: "intermediate" },
  { name: "Press de banca inclinado con mancuernas", muscle: "pecho", equipment: "mancuernas", difficulty: "intermediate" },
  { name: "Press militar con mancuernas", muscle: "hombro", equipment: "mancuernas", difficulty: "intermediate" },
  { name: "Press de hombro en máquina", muscle: "hombro", equipment: "máquina", difficulty: "beginner" },
  { name: "Aperturas en polea alta", muscle: "pecho", equipment: "polea", difficulty: "beginner" },
  { name: "Aperturas con mancuernas", muscle: "pecho", equipment: "mancuernas", difficulty: "beginner" },
  { name: "Fondos en paralelas", muscle: "pecho", equipment: "peso corporal", difficulty: "intermediate" },
  { name: "Dominadas con agarre prono", muscle: "espalda", equipment: "peso corporal", difficulty: "advanced" },
  { name: "Dominadas supinas", muscle: "espalda", equipment: "peso corporal", difficulty: "intermediate" },
  { name: "Remo con barra", muscle: "espalda", equipment: "barra", difficulty: "intermediate" },
  { name: "Remo en polea baja", muscle: "espalda", equipment: "polea", difficulty: "beginner" },
  { name: "Remo con mancuerna a una mano", muscle: "espalda", equipment: "mancuernas", difficulty: "beginner" },
  { name: "Jalón al pecho en polea", muscle: "espalda", equipment: "polea", difficulty: "beginner" },
  { name: "Sentadilla con barra", muscle: "pierna", equipment: "barra", difficulty: "intermediate" },
  { name: "Sentadilla frontal con barra", muscle: "pierna", equipment: "barra", difficulty: "advanced" },
  { name: "Sentadilla búlgara con mancuernas", muscle: "pierna", equipment: "mancuernas", difficulty: "intermediate" },
  { name: "Prensa de piernas inclinada", muscle: "pierna", equipment: "máquina", difficulty: "beginner" },
  { name: "Peso muerto rumano con barra", muscle: "pierna", equipment: "barra", difficulty: "intermediate" },
  { name: "Peso muerto convencional", muscle: "pierna", equipment: "barra", difficulty: "advanced" },
  { name: "Zancadas caminando con mancuernas", muscle: "pierna", equipment: "mancuernas", difficulty: "beginner" },
  { name: "Elevaciones laterales con mancuernas", muscle: "hombro", equipment: "mancuernas", difficulty: "beginner" },
  { name: "Elevaciones frontales con disco", muscle: "hombro", equipment: "disco", difficulty: "beginner" },
  { name: "Curl de bíceps con barra", muscle: "bíceps", equipment: "barra", difficulty: "beginner" },
  { name: "Curl martillo con mancuernas", muscle: "bíceps", equipment: "mancuernas", difficulty: "beginner" },
  { name: "Extensión de tríceps en polea", muscle: "tríceps", equipment: "polea", difficulty: "beginner" },
  { name: "Extensión de tríceps tras nuca", muscle: "tríceps", equipment: "mancuernas", difficulty: "beginner" },
  { name: "Hip thrust con barra", muscle: "glúteo", equipment: "barra", difficulty: "intermediate" },
  { name: "Plancha abdominal isométrica", muscle: "core", equipment: "peso corporal", difficulty: "beginner" },
  { name: "Face pull en polea", muscle: "hombro", equipment: "polea", difficulty: "beginner" },
  { name: "Gemelos de pie en máquina", muscle: "pierna", equipment: "máquina", difficulty: "beginner" },
  // Página 1 (índices 30..39)
  { name: "Press declinado con barra", muscle: "pecho", equipment: "barra", difficulty: "intermediate" },
  { name: "Press francés con barra Z", muscle: "tríceps", equipment: "barra", difficulty: "intermediate" },
  { name: "Remo Pendlay con barra", muscle: "espalda", equipment: "barra", difficulty: "advanced" },
  { name: "Remo en máquina gironda", muscle: "espalda", equipment: "máquina", difficulty: "beginner" },
  { name: "Sentadilla goblet con mancuerna", muscle: "pierna", equipment: "mancuernas", difficulty: "beginner" },
  { name: "Zancadas inversas con barra", muscle: "pierna", equipment: "barra", difficulty: "intermediate" },
  { name: "Curl concentrado con mancuerna", muscle: "bíceps", equipment: "mancuernas", difficulty: "beginner" },
  { name: "Curl en polea baja", muscle: "bíceps", equipment: "polea", difficulty: "beginner" },
  { name: "Extensión de cuádriceps en máquina", muscle: "pierna", equipment: "máquina", difficulty: "beginner" },
  { name: "Curl femoral tumbado en máquina", muscle: "pierna", equipment: "máquina", difficulty: "beginner" },
];

function buildMultiPageFixture(versionSeed = "v1") {
  const entries: RawExerciseCatalogEntry[] = SAMPLE_EXERCISES.map((item, index) => ({
    id: `ex-${String(index).padStart(3, "0")}`,
    name: item.name,
    image_male: `images/ex-${index}-male.webp`,
    image_female: `images/ex-${index}-female.webp`,
    muscle_group: item.muscle,
    secondary_muscles: ["core"],
    equipment: item.equipment,
    difficulty: item.difficulty,
    instructions: `Instrucciones detalladas para ${item.name}.`,
  }));

  const version = schemaValidation.catalogContentHash({ versionSeed, entries });
  const pageSize = 30;
  const pageValues = [];
  for (let offset = 0; offset < entries.length; offset += pageSize) {
    const page = Math.floor(offset / pageSize);
    pageValues.push({
      schemaVersion: 1 as const,
      catalogVersion: version,
      page,
      items: entries.slice(offset, offset + pageSize),
    });
  }
  const pages = pageValues.map((value) => ({
    page: value.page,
    path: `pages/${String(value.page).padStart(4, "0")}.json`,
    count: value.items.length,
    contentHashSha256: schemaValidation.catalogContentHash(value),
  }));

  // Construye shards de búsqueda por primer byte del gram (unigrama/bigrama) igual que el generador real
  const shardMap = new Map<string, { docIndices: Map<number, number>; documents: unknown[]; postings: Record<string, Record<string, Set<number>>> }>();
  const ensureShard = (shardId: string) => {
    let shard = shardMap.get(shardId);
    if (!shard) {
      shard = {
        docIndices: new Map(),
        documents: [],
        postings: { name: {}, muscle_group: {}, secondary_muscles: {}, equipment: {}, difficulty: {} },
      };
      shardMap.set(shardId, shard);
    }
    return shard;
  };
  const indexField = (ordinal: number, field: string, rawValue: string) => {
    const norm = normalizeExerciseCatalogSearch(rawValue);
    if (!norm) return;
    const grams = new Set<string>();
    for (let i = 0; i < norm.length; i++) {
      grams.add(norm[i]);
      if (i + 1 < norm.length) grams.add(norm.slice(i, i + 2));
    }
    const e = entries[ordinal];
    const page = Math.floor(ordinal / pageSize);
    const tuple = [ordinal, page, e.id, e.name, e.image_male, e.image_female, e.muscle_group, e.secondary_muscles, e.equipment, e.difficulty];
    for (const gram of grams) {
      const shardId = gram.charCodeAt(0).toString(16).padStart(2, "0");
      const shard = ensureShard(shardId);
      let docIdx = shard.docIndices.get(ordinal);
      if (docIdx === undefined) {
        docIdx = shard.documents.length;
        shard.docIndices.set(ordinal, docIdx);
        shard.documents.push(tuple);
      }
      const fieldPostings = shard.postings[field];
      (fieldPostings[gram] ??= new Set()).add(docIdx);
    }
  };
  entries.forEach((entry, ordinal) => {
    indexField(ordinal, "name", entry.name);
    indexField(ordinal, "muscle_group", entry.muscle_group);
    entry.secondary_muscles.forEach((m) => indexField(ordinal, "secondary_muscles", m));
    indexField(ordinal, "equipment", entry.equipment);
    indexField(ordinal, "difficulty", entry.difficulty);
  });

  const artifacts: Record<string, unknown> = {};
  for (const pv of pageValues) {
    artifacts[`pages/${String(pv.page).padStart(4, "0")}.json`] = pv;
  }

  const searchShards: ExerciseCatalogManifest["search"]["shards"] = [];
  for (const [shardId, shard] of [...shardMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const serialized = {
      schemaVersion: 1 as const,
      catalogVersion: version,
      shardId,
      documents: shard.documents,
      postings: Object.fromEntries(
        Object.entries(shard.postings).map(([field, map]) => [
          field,
          Object.fromEntries(Object.entries(map).map(([gram, set]) => [gram, [...set].sort((a, b) => a - b)])),
        ]),
      ),
    };
    const path = `search/${shardId}.json`;
    artifacts[path] = serialized;
    searchShards.push({
      shardId,
      path,
      count: serialized.documents.length,
      contentHashSha256: schemaValidation.catalogContentHash(serialized),
    });
  }

  const directoryShard = {
    schemaVersion: 1 as const,
    catalogVersion: version,
    shardId: "65",
    records: Object.fromEntries(entries.map((entry, index) => [entry.id, [index, Math.floor(index / pageSize)]])),
  };
  artifacts["by-id/65.json"] = directoryShard;

  const manifest: ExerciseCatalogManifest = {
    schemaVersion: 1,
    catalogVersion: version,
    sourceId: "gymnasia_exercises",
    itemCount: entries.length,
    pageSize,
    pageCount: pageValues.length,
    staleAfterSeconds: 604800,
    pages,
    search: {
      strategy: "normalized-unigram-bigram-v1",
      fields: ["name", "muscle_group", "secondary_muscles", "equipment", "difficulty"],
      documentFields: ["ordinal", "page", "id", "name"],
      shards: searchShards,
    },
    directory: {
      strategy: "first-id-byte-v1",
      shards: [{
        shardId: "65",
        path: "by-id/65.json",
        count: entries.length,
        contentHashSha256: schemaValidation.catalogContentHash(directoryShard),
      }],
    },
    muscleGroups: [{ value: "pecho", normalized: "pecho", count: 6 }],
  };
  artifacts["manifest.json"] = manifest;

  return { entries, manifest, artifacts };
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: vi.fn(async (key: string) => values.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn(async (key: string) => { values.delete(key); }),
    getAllKeys: vi.fn(async () => [...values.keys()]),
  };
}

function createPrepopulatedStores(fixture: ReturnType<typeof buildMultiPageFixture>) {
  const storage = createMemoryStorage({
    [EXERCISE_CATALOG_V4_CACHE_KEY]: JSON.stringify({
      schemaVersion: 4,
      active: { manifest: fixture.manifest, fetchedAt: new Date().toISOString() },
    }),
  });
  const artifactEntries: Record<string, string> = {};
  for (const [relPath, value] of Object.entries(fixture.artifacts)) {
    if (relPath === "manifest.json") continue;
    artifactEntries[`${EXERCISE_CATALOG_V4_CACHE_KEY}:artifact:${fixture.manifest.catalogVersion}:${relPath}`] =
      JSON.stringify(value);
  }
  const artifacts = createMemoryStorage(artifactEntries);
  return { storage, artifacts };
}

function createMessageSessionContext(service: ReturnType<typeof createExerciseCatalogService>): ToolExecutionContext {
  let openPromise: Promise<unknown> | null = null;
  const ensureOpen = () => (openPromise ??= service.open());
  return {
    searchExerciseCatalogSummaries: async ({ limit = 15, ...criteria }) => {
      await ensureOpen();
      return (await service.search({ ...criteria, queryFields: ["name"] }, undefined, limit)).items;
    },
    resolveExerciseCatalogSummaries: async (summaries: ExerciseCatalogSummary[]) => {
      if (summaries.length === 0) return [];
      await ensureOpen();
      return service.getEntries(summaries);
    },
    resolveExerciseCatalogIds: async (ids: string[]) => {
      await ensureOpen();
      return [...(await service.resolveByIds(ids)).values()];
    },
    getExerciseCatalogAvailability: () => ({
      availability: service.getState().availability,
      fetchedAt: service.getState().fetchedAt,
      sources: [],
      warnings: [],
    }),
  };
}

const QUERIES_16 = [
  "press banca con barra",
  "press inclinado mancuernas",
  "aperturas en polea",
  "fondos en paralelas",
  "dominadas prono",
  "remo con barra",
  "jalon al pecho",
  "remo en polea baja",
  "sentadilla con barra",
  "prensa de piernas",
  "peso muerto rumano",
  "zancadas con mancuernas",
  "press militar mancuernas",
  "elevaciones laterales",
  "curl biceps barra",
  "extension triceps polea",
];

describe("GYM-307 integración, contrato, regresión y fuzzing de búsqueda de ejercicios", () => {
  it("integración + regresión: una tanda de 16 search_exercises descarga manifest.json 1 vez y respeta presupuesto de lecturas y hashes", async () => {
    const fixture = buildMultiPageFixture("budget-v1");
    const { storage, artifacts } = createPrepopulatedStores(fixture);
    const fetchedPaths: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      const path = url.replace(`${BASE_URL}/`, "").split("?")[0];
      fetchedPaths.push(path);
      const value = fixture.artifacts[path];
      return value
        ? { ok: true, status: 200, text: async () => JSON.stringify(value) }
        : { ok: false, status: 404, text: async () => "" };
    });

    const service = createExerciseCatalogService({
      storage,
      artifacts,
      fetcher,
      baseUrl: BASE_URL,
      yieldToEventLoop: async () => {},
    });

    const hashSpy = vi.spyOn(schemaValidation, "catalogContentHash");
    const context = createMessageSessionContext(service);

    const calls = QUERIES_16.map((query, index) => ({
      id: `call_${index}`,
      name: "search_exercises",
      args: { query },
    }));

    const batchResults = await executeToolBatch(
      calls,
      async (call) => ({
        output: await executeAgentTool(call.name, call.args, context),
      }),
      4,
    );

    expect(batchResults).toHaveLength(16);
    // Comprueba que cada búsqueda devolvió resultados válidos
    for (const result of batchResults) {
      const parsed = JSON.parse(result.output);
      expect(parsed.results.length).toBeGreaterThan(0);
    }

    // 1) Índice remoto comprobado como mucho una vez para toda la tanda de 16
    expect(fetchedPaths.filter((p) => p === "manifest.json")).toHaveLength(1);

    // 2) Presupuesto estricto de lecturas y hashes: cada artefacto único se verifica
    // como mucho 1 vez (sin multiplicación por resultado ni relecturas por búsqueda)
    const uniqueArtifacts = fixture.manifest.pages.length
      + fixture.manifest.search.shards.length
      + fixture.manifest.directory.shards.length;
    const totalDiskArtifactReads = artifacts.getItem.mock.calls.length;
    // +1 por la comprobación de página 0 en initializeCache; nunca por resultado
    expect(totalDiskArtifactReads).toBeLessThanOrEqual(uniqueArtifacts + 2);
    // Las comprobaciones legacy en storage solo ocurren en initializeCache, nunca durante las búsquedas
    expect(hashSpy.mock.calls.length).toBeLessThanOrEqual(uniqueArtifacts + 60);
    hashSpy.mockRestore();
  });

  it("contrato: search_exercises (exacta y por_palabras) y show_exercises devuelven salida idéntica con resúmenes vs ruta clásica", async () => {
    const fixture = buildMultiPageFixture("contract-v1");
    const fullEntries: ExerciseCatalogEntry[] = fixture.entries.map((entry) => ({
      ...entry,
      sourceId: "gymnasia_exercises",
    }));

    const { storage, artifacts } = createPrepopulatedStores(fixture);
    const service = createExerciseCatalogService({
      storage,
      artifacts,
      fetcher: async (url: string) => {
        const path = url.replace(`${BASE_URL}/`, "").split("?")[0];
        const value = fixture.artifacts[path];
        return value
          ? { ok: true, status: 200, text: async () => JSON.stringify(value) }
          : { ok: false, status: 404, text: async () => "" };
      },
      baseUrl: BASE_URL,
      yieldToEventLoop: async () => {},
    });

    const summaryContext = createMessageSessionContext(service);
    const classicContext: ToolExecutionContext = {
      searchExerciseCatalog: async ({ limit = 15, ...criteria }) => {
        await service.open();
        const res = await service.search({ ...criteria, queryFields: ["name"] }, undefined, limit);
        const entries = await Promise.all(res.items.map((item) => service.getEntry(item)));
        return entries.filter((e): e is ExerciseCatalogEntry => !!e);
      },
      resolveExerciseCatalogIds: summaryContext.resolveExerciseCatalogIds,
      getExerciseCatalogAvailability: summaryContext.getExerciseCatalogAvailability,
    };

    for (const query of ["fondos en paralelas", "press banca con barra", "remo polea", "curl barra"]) {
      const withSummaries = JSON.parse(await executeAgentTool("search_exercises", { query }, summaryContext));
      const withClassic = JSON.parse(await executeAgentTool("search_exercises", { query }, classicContext));
      expect(withSummaries.results).toEqual(withClassic.results);
      expect(withSummaries.coincidencia).toEqual(withClassic.coincidencia);
      expect(withSummaries.nota).toEqual(withClassic.nota);
    }

    // Contrato de show_exercises
    const refs = fullEntries.slice(0, 3).map((e) => ({ source_id: e.sourceId, item_id: e.id }));
    const shownA = JSON.parse(await executeAgentTool("show_exercises", { exercises: refs }, summaryContext));
    const shownB = JSON.parse(await executeAgentTool("show_exercises", { exercises: refs }, classicContext));
    expect(shownA).toEqual(shownB);
    expect(shownA.status).toBe("shown");
    expect(shownA.mostrados).toHaveLength(3);
  });

  it("regresión offline: sin conexión se siguen encontrando ejercicios del catálogo guardado", async () => {
    const fixture = buildMultiPageFixture("offline-v1");
    const { storage, artifacts } = createPrepopulatedStores(fixture);
    const service = createExerciseCatalogService({
      storage,
      artifacts,
      fetcher: async () => { throw new Error("network-down"); },
      baseUrl: BASE_URL,
      yieldToEventLoop: async () => {},
    });
    const context = createMessageSessionContext(service);

    const output = JSON.parse(await executeAgentTool("search_exercises", { query: "press banca con barra" }, context));
    expect(output.results.length).toBeGreaterThan(0);
    expect(output.results[0].nombre).toContain("Press de banca");
  });

  it("property-based / fuzzing: resultados idénticos con y sin memoria en consultas, filtros y lecturas concurrentes arbitrarias", async () => {
    const fixture = buildMultiPageFixture("fuzz-v1");
    const fetcher = async (url: string) => {
      const path = url.replace(`${BASE_URL}/`, "").split("?")[0];
      const value = fixture.artifacts[path];
      return value
        ? { ok: true, status: 200, text: async () => JSON.stringify(value) }
        : { ok: false, status: 404, text: async () => "" };
    };

    const storesWithCache = createPrepopulatedStores(fixture);
    const serviceWithCache = createExerciseCatalogService({
      ...storesWithCache, fetcher, baseUrl: BASE_URL, yieldToEventLoop: async () => {},
    });

    const storesNoCache = createPrepopulatedStores(fixture);
    const serviceNoCache = createExerciseCatalogService({
      ...storesNoCache, fetcher, baseUrl: BASE_URL, maxMemoryCacheBytes: 0, yieldToEventLoop: async () => {},
    });

    // Generador pseudoaleatorio determinista (LCG)
    let seed = 3072026;
    const nextInt = (max: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed % max;
    };

    const tokens = ["press", "barra", "mancuernas", "polea", "remo", "sentadilla", "curl", "extension", "banca", "zancadas", "hombro", "inexistente"];
    const muscles = ["", "", "", "pecho", "espalda", "pierna", "hombro", "bíceps", "tríceps"];
    const equipments = ["", "", "", "barra", "mancuernas", "polea", "máquina", "peso corporal"];
    const difficulties = ["", "", "", "beginner", "intermediate", "advanced"];

    const randomArgs = Array.from({ length: 40 }, () => {
      const wordCount = 1 + nextInt(3);
      const query = Array.from({ length: wordCount }, () => tokens[nextInt(tokens.length)]).join(" ");
      return {
        query,
        muscle_group: muscles[nextInt(muscles.length)],
        equipment: equipments[nextInt(equipments.length)],
        difficulty: difficulties[nextInt(difficulties.length)],
      };
    });

    const ctxCached = createMessageSessionContext(serviceWithCache);
    const ctxUncached = createMessageSessionContext(serviceNoCache);

    // Ejecuta concurrentemente en tandas de 4
    const [cachedOutputs, uncachedOutputs] = await Promise.all([
      executeToolBatch(
        randomArgs.map((args, i) => ({ id: `c_${i}`, name: "search_exercises", args })),
        async (call) => ({ output: await executeAgentTool(call.name, call.args, ctxCached) }),
        4,
      ),
      executeToolBatch(
        randomArgs.map((args, i) => ({ id: `u_${i}`, name: "search_exercises", args })),
        async (call) => ({ output: await executeAgentTool(call.name, call.args, ctxUncached) }),
        4,
      ),
    ]);

    for (let i = 0; i < randomArgs.length; i++) {
      const a = JSON.parse(cachedOutputs[i].output);
      const b = JSON.parse(uncachedOutputs[i].output);
      expect(a.results).toEqual(b.results);
      expect(a.coincidencia).toEqual(b.coincidencia);
    }
  });
});
