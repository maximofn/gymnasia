import { describe, expect, it, vi } from "vitest";

import { buildPersonalDataStore, plainPersonalDataFields, type PersonalDataField } from "../agent/personalData";
import { createPersonalDataRepository } from "../agent/personalDataRepository";
import { createMemoryEditor } from "./memorySettingsEditor";

const field = (key: string, value = "v"): PersonalDataField => ({ key, description: "", value });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function setup() {
  let raw = JSON.stringify([field("nombre", "Ana"), field("objetivo", "fuerza")]);
  const write = vi.fn(async (next: string) => { raw = next; });
  let original: string | null = null;
  const repository = createPersonalDataRepository({
    read: async () => raw,
    write,
    original: {
      read: async () => original,
      write: async (next) => { original = next; },
      remove: async () => { original = null; },
    },
  });
  const editor = createMemoryEditor(repository);
  repository.subscribe(() => { void editor.refresh(); });
  await editor.refresh();
  return {
    editor,
    write,
    setRaw: async (next: string) => { raw = next; await editor.refresh(); },
    row: (key: string) => editor.getState().fields.find((item) => item.key === key)!,
    /** Solo lo que se edita a mano; el tipo y el origen se comprueban aparte. */
    saved: async () => plainPersonalDataFields((await repository.read()).fields)
      .map(({ key, description, value }) => ({ key, description, value })),
    savedWithMetadata: async () => plainPersonalDataFields((await repository.read()).fields),
    /** Coach reescribe la memoria, como hace save_personal_data. */
    coach: async (change: (fields: PersonalDataField[]) => PersonalDataField[]) => {
      await repository.update((current) => buildPersonalDataStore(
        change(plainPersonalDataFields(current.fields)), [], undefined, { current, update: { mode: "keep" } },
      ));
      await flush();
    },
  };
}

describe("pantalla Memoria del coach", () => {
  it("refleja lo que guarda Coach y editar otro dato no lo borra", async () => {
    const { editor, coach, row, saved } = await setup();
    await coach((fields) => [...fields, field("lesión", "rodilla")]);
    expect(editor.getState().fields.map((item) => item.key)).toEqual(["nombre", "objetivo", "lesión"]);
    editor.editField(row("objetivo").id, "value", "resistencia");
    await editor.commitField(row("objetivo").id);
    expect(await saved()).toEqual([field("nombre", "Ana"), field("objetivo", "resistencia"), field("lesión", "rodilla")]);
    expect(row("objetivo").status).toBe("saved");
  });

  it("salir de un campo sin cambios no escribe", async () => {
    const { editor, row, write } = await setup();
    await editor.commitField(row("nombre").id);
    editor.editField(row("nombre").id, "value", "Eva");
    editor.editField(row("nombre").id, "value", "Ana");
    await editor.commitField(row("nombre").id);
    expect(write).not.toHaveBeenCalled();
    expect(row("nombre").status).toBe("idle");
  });

  it("un cambio de Coach en otro dato no molesta al borrador", async () => {
    const { editor, coach, row } = await setup();
    editor.editField(row("nombre").id, "value", "Eva");
    await coach(([nombre]) => [nombre, field("objetivo", "x")]);
    expect(row("nombre")).toMatchObject({ value: "Eva", status: "editing" });
    expect(row("objetivo").value).toBe("x");
  });

  it.each([["keep", "Eva"], ["discard", "Ada"]])("conflicto en el mismo dato, %s", async (choice, expected) => {
    const { editor, coach, row, saved } = await setup();
    const { id } = row("nombre");
    editor.editField(id, "value", "Eva");
    await coach(([, objetivo]) => [field("nombre", "Ada"), objetivo]);
    expect(row("nombre")).toMatchObject({ value: "Eva", status: "conflict", saved: { value: "Ada" } });
    await editor.commitField(id);
    expect((await saved())[0].value).toBe("Ada");
    if (choice === "keep") await editor.keepDraft(id);
    else editor.discardDraft(id);
    expect(row("nombre").value).toBe(expected);
    expect(await saved()).toEqual([field("nombre", expected), field("objetivo", "fuerza")]);
  });

  it.each([["keep", true], ["discard", false]])("Coach borra el dato que estoy editando, %s", async (choice, kept) => {
    const { editor, coach, row, saved } = await setup();
    const { id } = row("nombre");
    editor.editField(id, "value", "Eva");
    await coach(([, objetivo]) => [objetivo]);
    expect(row("nombre")).toMatchObject({ status: "conflict", saved: null });
    if (choice === "keep") await editor.keepDraft(id);
    else editor.discardDraft(id);
    expect((await saved()).some((item) => item.key === "nombre")).toBe(kept);
    expect(editor.getState().fields.some((item) => item.key === "nombre")).toBe(kept);
  });

  it("si falla el guardado conserva lo escrito y se puede reintentar", async () => {
    const { editor, row, write, saved } = await setup();
    const { id } = row("nombre");
    write.mockRejectedValueOnce(new Error("disco lleno"));
    editor.editField(id, "value", "Eva");
    await editor.commitField(id);
    expect(row("nombre")).toMatchObject({ value: "Eva", status: "failed" });
    await editor.commitField(id);
    expect(row("nombre").status).toBe("saved");
    expect((await saved())[0].value).toBe("Eva");
  });

  it("escribir mientras se guarda no pierde texto ni choca consigo mismo", async () => {
    const { editor, row, write, saved } = await setup();
    const { id } = row("nombre");
    const original = write.getMockImplementation()!;
    write.mockImplementationOnce(async (next) => {
      editor.editField(id, "value", "Eva María");
      await original(next);
    });
    editor.editField(id, "value", "Eva");
    const first = editor.commitField(id);
    const second = editor.commitField(id);
    await Promise.all([first, second]);
    expect(row("nombre")).toMatchObject({ value: "Eva María", status: "saved" });
    expect((await saved())[0].value).toBe("Eva María");
  });

  it("nombre vacío o repetido: avisa y no pierde el dato", async () => {
    const { editor, row, saved } = await setup();
    const { id } = row("nombre");
    const status = () => editor.getState().fields[0].status;
    editor.editField(id, "key", " ");
    await editor.commitField(id);
    expect(status()).toBe("invalid_key");
    editor.editField(id, "key", "objetivo");
    await editor.commitField(id);
    expect(status()).toBe("duplicate_key");
    expect((await saved())[0]).toEqual(field("nombre", "Ana"));
    editor.changeNewField("key", "objetivo");
    await editor.addField();
    expect(editor.getState()).toMatchObject({ addIssue: "duplicate_key", newField: { key: "objetivo" } });
  });

  it("añade, borra y vacía", async () => {
    const { editor, row, saved } = await setup();
    editor.changeNewField("key", " peso ");
    editor.changeNewField("value", "70");
    await editor.addField();
    expect(editor.getState().newField.key).toBe("");
    await editor.deleteField(row("nombre").id);
    expect(await saved()).toEqual([field("objetivo", "fuerza"), field("peso", "70")]);
    await editor.clearAll();
    expect(await saved()).toEqual([]);
    expect(editor.getState().fields).toEqual([]);
  });

  it("al reiniciar descarta borradores y no los guarda después", async () => {
    const { editor, row, write } = await setup();
    const { id } = row("nombre");
    editor.editField(id, "value", "Eva");
    const pending = editor.commitField(id);
    editor.reset();
    await pending;
    await editor.commitField(id);
    expect(write).not.toHaveBeenCalled();
    await editor.refresh();
    expect(row("nombre")).toMatchObject({ value: "Ana", status: "idle" });
  });
});

describe("memoria dañada en la pantalla", () => {
  const damaged = JSON.stringify([field("nombre", "Ana"), null]);

  it("avisa y, al recuperar, vuelve al formulario con los datos sanos", async () => {
    const { editor, setRaw, saved } = await setup();
    await setRaw(damaged);
    expect(editor.getState().damage).toMatchObject({ kind: "damaged", fields: [field("nombre", "Ana")] });
    await editor.resolveDamage("recover");
    expect(await saved()).toEqual([field("nombre", "Ana")]);
    expect(editor.getState()).toMatchObject({ damage: null, hasOriginal: true, recoveryBusy: false, recoveryError: null });
    await editor.deleteOriginal();
    expect(editor.getState().hasOriginal).toBe(false);
  });

  it("si falla, lo dice y el daño sigue a la vista", async () => {
    const { editor, setRaw, write } = await setup();
    await setRaw(damaged);
    write.mockRejectedValueOnce(new Error("sin espacio"));
    await editor.resolveDamage("discard");
    expect(editor.getState()).toMatchObject({ damage: { kind: "damaged" }, recoveryError: "sin espacio", recoveryBusy: false });
  });

  it("reintentar recupera el formulario si ya se puede leer, y conserva el borrador", async () => {
    const { editor, setRaw, row } = await setup();
    editor.editField(row("nombre").id, "value", "Eva");
    await setRaw("{");
    expect(editor.getState().damage).not.toBeNull();
    await setRaw(JSON.stringify([field("nombre", "Ana"), field("objetivo", "fuerza")]));
    await editor.retry();
    expect(editor.getState().damage).toBeNull();
    expect(row("nombre").value).toBe("Eva");
  });
});

describe("tipo, fecha y valores anteriores en la pantalla Memoria (GYM-269)", () => {
  it("cambia el tipo y la fecha al momento y avisa de una fecha imposible", async () => {
    const { editor, row, savedWithMetadata: saved } = await setup();
    const { id } = row("objetivo");
    await editor.setKind(id, "event");
    expect(row("objetivo")).toMatchObject({ kind: "event", detailIssue: null });
    await editor.setOccurredOn(id, "2026-02-30");
    expect(row("objetivo").detailIssue).toBe("invalid_date");
    await editor.setOccurredOn(id, "2026-12-11");
    expect(row("objetivo")).toMatchObject({ occurredOn: "2026-12-11", detailIssue: null });
    expect((await saved())[1]).toMatchObject({ kind: "event", occurredOn: "2026-12-11", value: "fuerza" });
  });

  it("cambiar el tipo mientras se edita el valor no crea un conflicto", async () => {
    const { editor, row, savedWithMetadata: saved } = await setup();
    const { id } = row("nombre");
    editor.editField(id, "value", "Eva");
    await editor.setKind(id, "preference");
    expect(row("nombre")).toMatchObject({ value: "Eva", status: "editing", kind: "preference" });
    await editor.commitField(id);
    expect((await saved())[0]).toMatchObject({ value: "Eva", kind: "preference" });
  });

  it("muestra y borra los valores anteriores", async () => {
    const { editor, row, coach, saved } = await setup();
    await coach((fields) => fields.map((item) => (item.key === "objetivo"
      ? { ...item, value: "resistencia", history: [{ value: "fuerza", supersededAt: "2026-12-01T10:00:00.000Z" }] }
      : item)));
    expect(row("objetivo").history).toEqual([{ value: "fuerza", supersededAt: "2026-12-01T10:00:00.000Z" }]);
    await editor.forgetPastValue(row("objetivo").id, 0);
    expect(row("objetivo").history).toBeUndefined();
    expect((await saved())[1]).toMatchObject({ value: "resistencia" });
  });
});
