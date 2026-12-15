/**
 * Estado de la pantalla Memoria del coach, sin React.
 *
 * Distingue lo guardado (`stored`) de lo que el usuario está escribiendo
 * (`drafts`). Lo guardado se refresca siempre que Coach escribe; un borrador
 * nunca se pisa: si el dato cambió por debajo, se marca el conflicto y decide el
 * usuario.
 */

import {
  sameEditableContent,
  type EditablePersonalDataProperty,
  type PersonalDataField,
  type PersonalDataKind,
  type PersonalDataMutation,
  type PersonalDataMutationOutcome,
  type StoredPersonalDataField,
} from "../agent/personalData";
import type { PersonalDataDamage, PersonalDataState } from "../agent/personalDataRepository";

export type MemoryFieldStatus =
  | "idle"
  | "editing"
  | "saving"
  | "saved"
  | "failed"
  | "conflict"
  | "duplicate_key"
  | "invalid_key";

/**
 * Lo que falló al cambiar el tipo, la fecha o los valores anteriores de un dato.
 * `changed`: el dato cambió por debajo; se muestra el nuevo y se puede repetir.
 */
export type MemoryDetailIssue = "failed" | "invalid_date" | "changed";

export type MemoryFieldRow = PersonalDataField & {
  id: string;
  status: MemoryFieldStatus;
  detailIssue: MemoryDetailIssue | null;
  /** En un conflicto, lo que hay guardado ahora; `null` si se borró. */
  saved: PersonalDataField | null;
};

export type MemoryAddIssue = "duplicate_key" | "failed" | null;

export type MemoryEditorState = {
  fields: ReadonlyArray<MemoryFieldRow>;
  newField: PersonalDataField;
  addIssue: MemoryAddIssue;
  /** Falló borrar un campo o vaciar la memoria. */
  deleteFailed: boolean;
  /** La memoria no se puede leer: la pantalla ofrece recuperarla. */
  damage: PersonalDataDamage | null;
  /** Queda guardada la copia de un original dañado ya resuelto. */
  hasOriginal: boolean;
  recoveryBusy: boolean;
  recoveryError: string | null;
};

export type MemoryEditorStorage = {
  inspect(): Promise<PersonalDataState>;
  mutate(mutation: PersonalDataMutation): Promise<PersonalDataMutationOutcome>;
  resolveDamage(action: "recover" | "discard", checksum: string): Promise<void>;
  deleteOriginal(): Promise<void>;
};

type Draft = {
  /** El campo tal como estaba cuando el usuario empezó a editarlo. */
  base: StoredPersonalDataField;
  field: PersonalDataField;
  status: Exclude<MemoryFieldStatus, "idle" | "saved">;
};

export type MemoryEditor = ReturnType<typeof createMemoryEditor>;

const EMPTY_FIELD: PersonalDataField = { key: "", description: "", value: "" };

export function createMemoryEditor(storage: MemoryEditorStorage) {
  const listeners = new Set<() => void>();
  let stored: readonly StoredPersonalDataField[] = [];
  const drafts = new Map<string, Draft>();
  const savedIds = new Set<string>();
  const detailIssues = new Map<string, MemoryDetailIssue>();
  let newField = EMPTY_FIELD;
  let addIssue: MemoryAddIssue = null;
  let deleteFailed = false;
  let damage: PersonalDataDamage | null = null;
  let hasOriginal = false;
  let recoveryBusy = false;
  let recoveryError: string | null = null;
  // Cambia al reiniciar: una lectura o un guardado anteriores ya no cuentan.
  let generation = 0;
  let loadSequence = 0;
  let queue: Promise<void> = Promise.resolve();
  let state = snapshot();

  function snapshot(): MemoryEditorState {
    const row = (id: string, current: StoredPersonalDataField | null): MemoryFieldRow => {
      const draft = drafts.get(id);
      const shown = draft?.field ?? current ?? EMPTY_FIELD;
      // El tipo, las fechas y la historia no se editan como borrador: siempre lo guardado.
      const { id: _id, revision: _revision, key: _key, description: _description, value: _value, ...metadata } = current ?? { id, revision: 0, ...EMPTY_FIELD };
      return {
        ...metadata,
        id,
        key: shown.key,
        description: shown.description,
        value: shown.value,
        status: draft?.status ?? (savedIds.has(id) ? "saved" : "idle"),
        detailIssue: detailIssues.get(id) ?? null,
        saved: current && { key: current.key, description: current.description, value: current.value },
      };
    };
    const storedIds = new Set(stored.map((field) => field.id));
    return {
      fields: [
        ...stored.map((field) => row(field.id, field)),
        // Borradores de un campo que ya no existe: se conservan a la vista.
        ...[...drafts.keys()].filter((id) => !storedIds.has(id)).map((id) => row(id, null)),
      ],
      newField,
      addIssue,
      deleteFailed,
      damage,
      hasOriginal,
      recoveryBusy,
      recoveryError,
    };
  }

  function emit(): void {
    state = snapshot();
    for (const listener of [...listeners]) listener();
  }

  function receive(fields: readonly StoredPersonalDataField[]): void {
    stored = fields;
    for (const [id, draft] of drafts) {
      if (draft.status === "saving") continue;
      const current = fields.find((field) => field.id === id);
      if (
        sameEditableContent(draft.base, draft.field)
        || (current && sameEditableContent(current, draft.field))
      ) {
        drafts.delete(id);
      } else if (!current || current.revision !== draft.base.revision) {
        draft.status = "conflict";
      }
    }
    for (const id of savedIds) {
      if (!fields.some((field) => field.id === id)) savedIds.delete(id);
    }
    for (const id of detailIssues.keys()) {
      if (!fields.some((field) => field.id === id)) detailIssues.delete(id);
    }
    emit();
  }

  async function refresh(): Promise<void> {
    const startedIn = generation;
    const sequence = ++loadSequence;
    const loaded = await storage.inspect();
    // Una lectura lenta no debe pisar a otra más reciente.
    if (startedIn !== generation || sequence !== loadSequence) return;
    damage = loaded.damage;
    hasOriginal = loaded.hasOriginal;
    if (loaded.store) receive(loaded.store.fields);
    else emit(); // Los borradores se conservan por si vuelve a poder leerse.
  }

  // De uno en uno: dos guardados del mismo campo seguidos no chocan entre sí.
  function enqueue(work: (startedIn: number) => Promise<void>): Promise<void> {
    const startedIn = generation;
    const run = queue.then(() => (startedIn === generation ? work(startedIn) : undefined));
    queue = run.catch(() => undefined);
    return queue;
  }

  function commit(id: string): Promise<void> {
    return enqueue(async (startedIn) => {
      const draft = drafts.get(id);
      if (!draft || draft.status === "conflict") return;
      if (sameEditableContent(draft.base, draft.field)) {
        drafts.delete(id);
        emit();
        return;
      }
      const sent = draft.field;
      draft.status = "saving";
      emit();
      let outcome: PersonalDataMutationOutcome | null = null;
      try {
        outcome = await storage.mutate({
          type: "update", id, expectedRevision: draft.base.revision, field: sent,
        });
      } catch {
        // Queda como "failed": el borrador se conserva y se puede reintentar.
      }
      if (startedIn !== generation || drafts.get(id) !== draft) return;
      if (outcome?.status === "applied" && outcome.field) {
        if (sameEditableContent(draft.field, sent)) {
          drafts.delete(id);
          savedIds.add(id);
        } else {
          // Siguió escribiendo mientras se guardaba.
          draft.base = outcome.field;
          draft.status = "editing";
        }
      } else if (!outcome || outcome.status === "applied") {
        draft.status = "failed";
      } else {
        draft.status = outcome.status === "invalid_date" ? "failed" : outcome.status;
      }
      emit();
      await refresh();
    });
  }

  /** Tipo, fecha o valores anteriores: se guardan al momento, sin borrador. */
  function changeDetails(
    id: string,
    build: (field: StoredPersonalDataField) => PersonalDataMutation,
  ): Promise<void> {
    return enqueue(async (startedIn) => {
      const field = stored.find((item) => item.id === id);
      if (!field) return;
      let outcome: PersonalDataMutationOutcome | null = null;
      try {
        outcome = await storage.mutate(build(field));
      } catch {
        // Se avisa en el dato; lo guardado no cambia.
      }
      if (startedIn !== generation) return;
      if (outcome?.status === "applied") {
        detailIssues.delete(id);
        // Un borrador de ese dato no debe verlo como un conflicto: el cambio es suyo.
        const draft = drafts.get(id);
        if (draft && outcome.field && draft.base.revision === field.revision) draft.base = outcome.field;
      } else {
        detailIssues.set(
          id,
          outcome?.status === "invalid_date" ? "invalid_date" : outcome?.status === "conflict" ? "changed" : "failed",
        );
      }
      emit();
      await refresh();
    });
  }

  async function mutateOrReport(mutation: PersonalDataMutation): Promise<void> {
    try {
      await storage.mutate(mutation);
      deleteFailed = false;
    } catch {
      deleteFailed = true;
    }
    emit();
    await refresh();
  }

  function recovering(work: (startedIn: number) => Promise<void>): Promise<void> {
    if (recoveryBusy) return Promise.resolve();
    return enqueue(async (startedIn) => {
      recoveryBusy = true;
      recoveryError = null;
      emit();
      try {
        await work(startedIn);
      } catch (error) {
        if (startedIn === generation) {
          recoveryError = error instanceof Error ? error.message : "No se pudo completar. Vuelve a intentarlo.";
        }
      }
      recoveryBusy = false;
      emit();
      await refresh();
    });
  }

  return {
    retry: () => recovering(refresh),
    resolveDamage: (action: "recover" | "discard") => recovering(async () => {
      if (!damage?.checksum) return;
      await storage.resolveDamage(action, damage.checksum);
      drafts.clear();
    }),
    deleteOriginal: () => recovering(() => storage.deleteOriginal()),
    getState: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    refresh,
    /** Olvida lo que había en pantalla (importación o borrado de datos). */
    reset: () => {
      generation += 1;
      stored = [];
      drafts.clear();
      savedIds.clear();
      detailIssues.clear();
      newField = EMPTY_FIELD;
      addIssue = null;
      deleteFailed = false;
      damage = null;
      hasOriginal = false;
      recoveryBusy = false;
      recoveryError = null;
      emit();
    },
    editField: (id: string, property: EditablePersonalDataProperty, value: string) => {
      const draft = drafts.get(id);
      if (draft) {
        draft.field = { ...draft.field, [property]: value };
        if (draft.status !== "conflict" && draft.status !== "saving") draft.status = "editing";
      } else {
        const base = stored.find((field) => field.id === id);
        if (!base) return;
        const { key, description, value: currentValue } = base;
        drafts.set(id, {
          base,
          field: { key, description, value: currentValue, [property]: value },
          status: "editing",
        });
      }
      savedIds.delete(id);
      emit();
    },
    commitField: commit,
    /** Guarda lo pendiente al salir de la pestaña. */
    commitAll: async () => {
      await Promise.all([...drafts.keys()].map(commit));
    },
    /** Conflicto: me quedo con lo mío. */
    keepDraft: (id: string): Promise<void> => {
      const draft = drafts.get(id);
      if (!draft || draft.status !== "conflict") return Promise.resolve();
      const current = stored.find((field) => field.id === id);
      if (current) {
        draft.base = current;
        draft.status = "editing";
        return commit(id);
      }
      // Se borró por debajo: conservarlo es volver a crearlo.
      return enqueue(async (startedIn) => {
        let outcome: PersonalDataMutationOutcome | null = null;
        try {
          outcome = await storage.mutate({ type: "create", field: draft.field });
        } catch {
          // Sigue en conflicto: el usuario puede volver a intentarlo.
        }
        if (startedIn !== generation || drafts.get(id) !== draft) return;
        if (outcome?.status === "applied") drafts.delete(id);
        else if (outcome) draft.status = outcome.status === "invalid_date" ? "failed" : outcome.status;
        emit();
        await refresh();
      });
    },
    /** Conflicto: me quedo con lo guardado. */
    discardDraft: (id: string) => {
      drafts.delete(id);
      emit();
    },
    /** Cambia el tipo. Al pasar a hecho puntual conserva la fecha que tuviera. */
    setKind: (id: string, kind: PersonalDataKind): Promise<void> => changeDetails(id, (field) => ({
      type: "classify", id, expectedRevision: field.revision, kind,
    })),
    /** Fecha de un hecho puntual (AAAA-MM-DD); vacía la quita. */
    setOccurredOn: (id: string, occurredOn: string): Promise<void> => changeDetails(id, (field) => ({
      type: "classify",
      id,
      expectedRevision: field.revision,
      kind: "event",
      occurredOn: occurredOn.trim() || null,
    })),
    forgetPastValue: (id: string, index: number): Promise<void> => changeDetails(id, (field) => ({
      type: "forget_past_value", id, expectedRevision: field.revision, index,
    })),
    deleteField: (id: string): Promise<void> => enqueue(async () => {
      drafts.delete(id);
      await mutateOrReport({ type: "delete", id });
    }),
    clearAll: (): Promise<void> => enqueue(async () => {
      drafts.clear();
      await mutateOrReport({ type: "clear" });
    }),
    changeNewField: (property: EditablePersonalDataProperty, value: string) => {
      newField = { ...newField, [property]: value };
      addIssue = null;
      emit();
    },
    addField: (): Promise<void> => enqueue(async (startedIn) => {
      const sent = newField;
      if (!sent.key.trim()) return;
      let outcome: PersonalDataMutationOutcome | null = null;
      try {
        outcome = await storage.mutate({
          type: "create",
          field: {
            key: sent.key.trim(),
            description: sent.description.trim(),
            value: sent.value.trim(),
          },
        });
      } catch {
        // Se avisa abajo y lo escrito se conserva.
      }
      if (startedIn !== generation) return;
      if (outcome?.status === "applied") {
        if (newField === sent) newField = EMPTY_FIELD;
        addIssue = null;
      } else {
        addIssue = outcome?.status === "duplicate_key" ? "duplicate_key" : "failed";
      }
      emit();
      await refresh();
    }),
  };
}
