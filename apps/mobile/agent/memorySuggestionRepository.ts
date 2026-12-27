/**
 * Única puerta de escritura de la bandeja de sugerencias: en cola, sobre lo
 * último guardado y comprobando lo escrito. Una bandeja que no se puede leer no
 * se sobrescribe.
 */
import {
  inspectMemorySuggestionStore,
  type MemorySuggestionStore,
} from "./memorySuggestions";

export type MemorySuggestionStorage = {
  read(): Promise<string | null>;
  write(raw: string): Promise<void>;
};

export class MemorySuggestionsUnavailableError extends Error {
  constructor() {
    super("Las sugerencias de memoria no se pueden leer. No se ha cambiado nada.");
    this.name = "MemorySuggestionsUnavailableError";
  }
}

export type MemorySuggestionRepository = {
  read(): Promise<MemorySuggestionStore>;
  /** Si `change` devuelve el mismo objeto no se escribe. */
  update(change: (current: MemorySuggestionStore) => MemorySuggestionStore): Promise<void>;
  /** Sustituye todo sin leer lo anterior: solo al importar una copia. */
  replace(next: MemorySuggestionStore): Promise<void>;
  /** Ejecuta trabajo ajeno (un borrado) en la misma cola de escritura. */
  exclusive(work: () => Promise<void>): Promise<void>;
};

export function createMemorySuggestionRepository(storage: MemorySuggestionStorage): MemorySuggestionRepository {
  let queue: Promise<void> = Promise.resolve();

  function exclusive(work: () => Promise<void>): Promise<void> {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  }

  async function read(): Promise<MemorySuggestionStore> {
    const inspection = inspectMemorySuggestionStore(await storage.read());
    if (inspection.status !== "ready") throw new MemorySuggestionsUnavailableError();
    return inspection.store;
  }

  async function writeVerified(store: MemorySuggestionStore): Promise<void> {
    const raw = JSON.stringify(store);
    await storage.write(raw);
    if (await storage.read() !== raw) throw new Error("No se pudieron guardar las sugerencias de memoria.");
  }

  return {
    read,
    update: (change) => exclusive(async () => {
      const current = await read();
      const next = change(current);
      if (next !== current) await writeVerified(next);
    }),
    replace: (next) => exclusive(() => writeVerified(next)),
    exclusive,
  };
}
