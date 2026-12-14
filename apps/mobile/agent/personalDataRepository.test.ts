import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import {
  applyPersonalDataUpsert,
  PersonalDataUnavailableError,
  buildPersonalDataStore,
  parsePersonalDataStore,
  plainPersonalDataFields,
  type PersonalDataField,
} from "./personalData";
import { createPersonalDataRepository } from "./personalDataRepository";

const field = (key: string, value = "v"): PersonalDataField => ({ key, description: "", value });

function setup(initial: unknown = [field("nombre", "Ana"), field("objetivo", "fuerza")]) {
  let raw: string | null = initial === null ? null : JSON.stringify(initial);
  const state = { failing: false };
  let saved: string | null = null;
  const storage = {
    read: vi.fn(async () => raw),
    write: vi.fn(async (next: string) => {
      if (state.failing) throw new Error("fallo");
      raw = next;
    }),
    original: {
      read: vi.fn(async () => saved),
      write: vi.fn(async (next: string) => { saved = next; }),
      remove: vi.fn(async () => { saved = null; }),
    },
  };
  return {
    state,
    storage,
    repository: createPersonalDataRepository(storage),
    // El contenido; el tipo, las fechas y el origen se prueban en personalData.test.ts.
    plain: () => plainPersonalDataFields(parsePersonalDataStore(raw).fields)
      .map(({ key, description, value }) => ({ key, description, value })),
    raw: () => raw,
    setRaw: (next: string) => { raw = next; },
    original: () => (saved === null ? null : JSON.parse(saved) as { rawPayload: string; issues: unknown[] }),
  };
}

describe("identidad de los campos", () => {
  it("un array antiguo recibe los mismos ids en cada lectura, sin escribir", async () => {
    const { repository, storage } = setup();
    const first = await repository.read();
    expect(first.fields.map((item) => item.id)).toEqual(["field_1", "field_2"]);
    expect(await repository.read()).toEqual(first);
    expect(storage.write).not.toHaveBeenCalled();
  });

  it("repara ids repetidos o ausentes sin chocar con los existentes", () => {
    const store = parsePersonalDataStore(JSON.stringify({
      schemaVersion: 2,
      revision: 1,
      fields: [
        { ...field("a"), id: "field_7", revision: 3 },
        { ...field("b"), id: "field_7", revision: 3 },
        field("c"),
      ],
      toolOperationReceipts: [],
    }));
    expect(store.fields.map((item) => item.id)).toEqual(["field_7", "field_8", "field_9"]);
    expect(store.revision).toBe(9);
  });

  it("un id borrado no se reutiliza, ni tras importar otra memoria", async () => {
    const { repository } = setup();
    await repository.mutate({ type: "delete", id: "field_2" });
    await repository.mutate({ type: "create", field: field("peso") });
    expect((await repository.read()).fields.map((item) => item.id)).toEqual(["field_1", "field_3"]);
    await repository.update((current) => buildPersonalDataStore([field("importado")], [], undefined, {
      current, update: { mode: "clear" },
    }));
    expect((await repository.read()).fields[0].id).toBe("field_4");
  });

  it("cuando Coach reescribe la lista, lo que no cambia conserva id y revisión", async () => {
    const { repository } = setup();
    const before = await repository.read();
    await repository.update((current) => buildPersonalDataStore(
      [field("nombre", "Ana"), field("objetivo", "resistencia"), field("lesión")], [], undefined,
      { current, update: { mode: "keep" } },
    ));
    const after = await repository.read();
    expect(after.fields[0]).toEqual(before.fields[0]);
    expect(after.fields[1]).toMatchObject({ id: before.fields[1].id, revision: 3 });
    expect(after.fields[2].id).toBe("field_4");
  });
});

describe("cambios dato a dato", () => {
  it("la pantalla edita B después de que Coach añada C: sobreviven los tres", async () => {
    const { repository, plain } = setup();
    const [, objetivo] = (await repository.read()).fields;
    await repository.update((current) => buildPersonalDataStore(
      [...current.fields, field("lesión", "rodilla")], [], undefined, { current, update: { mode: "keep" } },
    ));
    expect(await repository.mutate({
      type: "update", id: objetivo.id, expectedRevision: objetivo.revision, field: field("objetivo", "resistencia"),
    })).toMatchObject({ status: "applied" });
    expect(plain()).toEqual([field("nombre", "Ana"), field("objetivo", "resistencia"), field("lesión", "rodilla")]);
  });

  it("dos ediciones simultáneas de campos distintos se combinan", async () => {
    const { repository, plain } = setup();
    const [a, b] = (await repository.read()).fields;
    await Promise.all([
      repository.mutate({ type: "update", id: b.id, expectedRevision: b.revision, field: field("objetivo", "2") }),
      repository.mutate({ type: "update", id: a.id, expectedRevision: a.revision, field: field("nombre", "1") }),
    ]);
    expect(plain()).toEqual([field("nombre", "1"), field("objetivo", "2")]);
  });

  it("Coach y la pantalla escriben a la vez y no se pierde ningún dato", async () => {
    const { repository, plain } = setup();
    const [a] = (await repository.read()).fields;
    await Promise.all([
      repository.update((current) => applyPersonalDataUpsert(current, [field("lesión", "rodilla")], { update: { mode: "keep" } })),
      repository.mutate({ type: "update", id: a.id, expectedRevision: a.revision, field: field("nombre", "Eva") }),
      repository.mutate({ type: "create", field: field("edad", "30") }),
    ]);
    expect(plain()).toEqual([
      field("nombre", "Eva"), field("objetivo", "fuerza"), field("lesión", "rodilla"), field("edad", "30"),
    ]);
  });

  it("la segunda edición del mismo campo es un conflicto y no escribe nada", async () => {
    const { repository, raw } = setup();
    const [a] = (await repository.read()).fields;
    await repository.mutate({ type: "update", id: a.id, expectedRevision: a.revision, field: field("nombre", "1") });
    const saved = raw();
    expect(await repository.mutate({
      type: "update", id: a.id, expectedRevision: a.revision, field: field("nombre", "2"),
    })).toMatchObject({ status: "conflict", current: { value: "1" } });
    expect(await repository.mutate({
      type: "update", id: "field_99", expectedRevision: 1, field: field("nombre", "2"),
    })).toEqual({ status: "conflict", current: null });
    expect(raw()).toBe(saved);
  });

  it("renombrar conserva el id; un nombre vacío o repetido se rechaza", async () => {
    const { repository, plain } = setup([field("Peso"), field("Día")]);
    const [peso] = (await repository.read()).fields;
    const rename = (key: string, expectedRevision = peso.revision) => repository.mutate({
      type: "update", id: peso.id, expectedRevision, field: field(key),
    });
    expect(await rename("  ")).toEqual({ status: "invalid_key" });
    // "Día" en forma descompuesta es el mismo nombre; "peso" no es "Peso".
    expect(await rename("Día")).toEqual({ status: "duplicate_key" });
    expect(await repository.mutate({ type: "create", field: field(" Día ") })).toEqual({ status: "duplicate_key" });
    expect(await rename("Peso actual")).toMatchObject({ status: "applied", field: { id: peso.id } });
    expect(await repository.mutate({ type: "create", field: field("día") })).toMatchObject({ status: "applied" });
    expect(plain().map((item) => item.key)).toEqual(["Peso actual", "Día", "día"]);
  });

  it("los nombres repetidos heredados se pueden seguir editando", async () => {
    const { repository, plain } = setup([field("K", "1"), field("K", "2")]);
    const [, second] = (await repository.read()).fields;
    await repository.mutate({ type: "update", id: second.id, expectedRevision: second.revision, field: field("K", "3") });
    expect(plain()).toEqual([field("K", "1"), field("K", "3")]);
  });

  it("vaciar la memoria borra también las copias del historial", async () => {
    const { repository, raw } = setup();
    await repository.update((current) => buildPersonalDataStore([field("secreto")], [], undefined, {
      current, update: { mode: "record", id: "x", toolName: "save_personal_data", threadId: "t", committedAt: Date.now() },
    }));
    await repository.mutate({ type: "clear" });
    expect(raw()).not.toContain("secreto");
    expect(raw()).not.toContain("Ana");
  });
});

describe("repositorio", () => {
  it("avisa tras escribir, y no si no hubo cambio", async () => {
    const { repository } = setup();
    const listener = vi.fn();
    const stop = repository.subscribe(listener);
    const [a] = (await repository.read()).fields;
    await repository.mutate({ type: "update", id: a.id, expectedRevision: a.revision, field: a });
    expect(listener).not.toHaveBeenCalled();
    await repository.mutate({ type: "delete", id: a.id });
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    await repository.mutate({ type: "clear" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("un fallo de escritura se propaga y no bloquea la siguiente", async () => {
    const { repository, storage, plain } = setup();
    storage.write.mockRejectedValueOnce(new Error("disco lleno"));
    await expect(repository.mutate({ type: "create", field: field("x") })).rejects.toThrow("disco lleno");
    await repository.mutate({ type: "create", field: field("y") });
    expect(plain().map((item) => item.key)).toEqual(["nombre", "objetivo", "y"]);
  });

  it("no escribe sobre un almacén que no entiende", async () => {
    const { repository, raw } = setup({ schemaVersion: 9 });
    await expect(repository.mutate({ type: "create", field: field("x") })).rejects.toThrow();
    expect(raw()).toBe(JSON.stringify({ schemaVersion: 9 }));
  });

  it("propiedad: lo que un cambio no toca nunca desaparece y las revisiones solo crecen", async () => {
    const key = fc.constantFrom("a", "b", "c", "d", "");
    const step = fc.record({
      type: fc.constantFrom("create" as const, "update" as const, "delete" as const),
      target: fc.nat(5),
      stale: fc.boolean(),
      fails: fc.boolean(),
      key,
      value: fc.string({ maxLength: 4 }),
    });
    await fc.assert(fc.asyncProperty(fc.array(step, { maxLength: 25 }), async (steps) => {
      const { repository, state } = setup();
      const base = await repository.read();
      for (const { type, target, stale, fails, key: nextKey, value } of steps) {
        const before = await repository.read();
        const pool = stale ? base.fields : before.fields;
        const chosen = pool[target % Math.max(pool.length, 1)];
        if (type !== "create" && !chosen) continue;
        const next = { key: nextKey, description: "", value };
        state.failing = fails;
        const outcome = await repository.mutate(
          type === "create" ? { type, field: next }
            : type === "delete" ? { type, id: chosen.id }
              : { type, id: chosen.id, expectedRevision: chosen.revision, field: next },
        ).catch(() => null);
        state.failing = false;
        const after = await repository.read();
        expect(after.revision).toBeGreaterThanOrEqual(before.revision);
        expect(new Set(after.fields.map((item) => item.id)).size).toBe(after.fields.length);
        if (outcome?.status !== "applied") expect(after).toEqual(before);
        for (const item of before.fields) {
          if (type !== "create" && item.id === chosen.id) continue;
          expect(after.fields).toContainEqual(item);
        }
      }
    }), { numRuns: 60 });
  });
});

describe("memoria dañada", () => {
  const damaged = JSON.stringify([field("nombre", "Ana"), null, field("objetivo", "fuerza")]);
  const broken = () => {
    const context = setup();
    context.setRaw(damaged);
    return context;
  };
  const checksum = async (repository: ReturnType<typeof setup>["repository"]) => (await repository.inspect()).damage!.checksum!;

  it("ni se lee como vacía ni se escribe encima", async () => {
    const { repository, storage, raw } = broken();
    await expect(repository.read()).rejects.toBeInstanceOf(PersonalDataUnavailableError);
    await expect(repository.mutate({ type: "create", field: field("x") })).rejects.toBeInstanceOf(PersonalDataUnavailableError);
    await expect(repository.mutate({ type: "clear" })).rejects.toBeInstanceOf(PersonalDataUnavailableError);
    await expect(repository.update((current) => applyPersonalDataUpsert(current, [field("x")], { update: { mode: "keep" } })))
      .rejects.toBeInstanceOf(PersonalDataUnavailableError);
    expect(raw()).toBe(damaged);
    expect(storage.write).not.toHaveBeenCalled();
    expect(await repository.inspect()).toMatchObject({
      store: null, hasOriginal: false,
      damage: { kind: "damaged", fields: [field("nombre", "Ana"), field("objetivo", "fuerza")], issues: [{ path: "fields[1]" }] },
    });
  });

  it("un fallo al leer tampoco parece una memoria vacía", async () => {
    const { repository, storage } = setup();
    storage.read.mockRejectedValueOnce(new Error("disco"));
    await expect(repository.read()).rejects.toBeInstanceOf(PersonalDataUnavailableError);
    storage.read.mockRejectedValueOnce(new Error("disco"));
    expect((await repository.inspect()).damage).toMatchObject({ kind: "unreadable", checksum: null });
    storage.read.mockRejectedValueOnce(new Error("disco"));
    await expect(repository.replace((current) => ({ ...current }))).rejects.toBeInstanceOf(PersonalDataUnavailableError);
    expect(storage.write).not.toHaveBeenCalled();
  });

  it("recuperar conserva los datos sanos y guarda antes el original idéntico", async () => {
    const { repository, plain, original } = broken();
    const listener = vi.fn();
    repository.subscribe(listener);
    await repository.resolveDamage("recover", await checksum(repository));
    expect(plain()).toEqual([field("nombre", "Ana"), field("objetivo", "fuerza")]);
    expect(original()?.rawPayload).toBe(damaged);
    expect(JSON.stringify(original()?.issues)).not.toContain("Ana");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(await repository.inspect()).toMatchObject({ damage: null, hasOriginal: true });
    expect(await repository.exportOriginal()).toMatchObject({ rawPayload: damaged });
    await repository.deleteOriginal();
    expect((await repository.inspect()).hasOriginal).toBe(false);
    await expect(repository.exportOriginal()).rejects.toThrow();
  });

  it("empezar de cero también guarda el original", async () => {
    const { repository, plain, original } = broken();
    await repository.resolveDamage("discard", await checksum(repository));
    expect(plain()).toEqual([]);
    expect(original()?.rawPayload).toBe(damaged);
  });

  it("si no se puede guardar el original, no cambia nada", async () => {
    const { repository, storage, raw } = broken();
    const seen = await checksum(repository);
    storage.original.write.mockRejectedValueOnce(new Error("sin espacio"));
    await expect(repository.resolveDamage("discard", seen)).rejects.toThrow();
    storage.original.write.mockResolvedValueOnce(undefined); // Dice que sí, pero no lo guarda.
    await expect(repository.resolveDamage("recover", seen)).rejects.toThrow("No se pudo guardar una copia");
    expect(raw()).toBe(damaged);
  });

  it("no resuelve algo distinto de lo que vio el usuario", async () => {
    const { repository, setRaw, raw } = broken();
    const seen = await checksum(repository);
    setRaw("{otro daño");
    await expect(repository.resolveDamage("discard", seen)).rejects.toThrow("ha cambiado");
    setRaw(JSON.stringify([field("sana")]));
    await expect(repository.resolveDamage("discard", seen)).rejects.toThrow("ha cambiado");
    expect(raw()).toContain("sana");
  });

  it("una versión posterior se conserva y no ofrece recuperación parcial", async () => {
    const { repository, setRaw, raw } = broken();
    const future = JSON.stringify({ schemaVersion: 4, fields: [field("nombre")] });
    setRaw(future);
    const { damage } = await repository.inspect();
    expect(damage).toMatchObject({ kind: "future", fields: [] });
    await expect(repository.resolveDamage("recover", damage!.checksum!)).rejects.toThrow();
    expect(raw()).toBe(future);
  });

  it("importar una copia la sustituye, pero guarda el original", async () => {
    const { repository, plain, original } = broken();
    await repository.replace((current) => buildPersonalDataStore([field("nuevo")], current.toolOperationReceipts));
    expect(plain()).toEqual([field("nuevo")]);
    expect(original()?.rawPayload).toBe(damaged);
  });

  it("propiedad: ningún cambio normal toca un original ilegible, sea cual sea", async () => {
    await fc.assert(fc.asyncProperty(fc.oneof(fc.string(), fc.json()), async (content) => {
      const { repository, setRaw, raw, original } = setup();
      setRaw(content);
      const { damage } = await repository.inspect();
      if (!damage) return;
      await repository.mutate({ type: "create", field: field("x") }).catch(() => undefined);
      await repository.mutate({ type: "clear" }).catch(() => undefined);
      expect(raw()).toBe(content);
      await repository.resolveDamage("discard", damage.checksum!);
      expect(original()?.rawPayload).toBe(content);
      expect((await repository.inspect()).damage).toBeNull();
    }), { numRuns: 150 });
  });
});
