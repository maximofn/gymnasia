/**
 * Única puerta de escritura de la memoria personal (GYM-151, ticket para evitar
 * pérdidas por escrituras concurrentes de la memoria personal).
 *
 * La pantalla Memoria y las tools de Coach escriben por aquí. Cada cambio se
 * aplica, de uno en uno, sobre lo último que hay guardado: nadie puede pisar el
 * trabajo de otro con una copia que cargó antes.
 */

import {
  applyPersonalDataMutation,
  parsePersonalDataStore,
  personalDataStoreReceiptsAreValid,
  type PersonalDataMutation,
  type PersonalDataMutationOutcome,
  type PersonalDataStore,
} from "./personalData";
import { ToolOperationIndeterminateError } from "./toolOperationLedger";

export type PersonalDataStorage = {
  read(): Promise<string | null>;
  write(raw: string): Promise<void>;
};

export type PersonalDataRepository = {
  read(): Promise<PersonalDataStore>;
  /** Aplica `change` al último estado. Si devuelve el mismo objeto no se escribe. */
  update(change: (current: PersonalDataStore) => PersonalDataStore): Promise<void>;
  mutate(mutation: PersonalDataMutation): Promise<PersonalDataMutationOutcome>;
  /** Ejecuta trabajo ajeno (un borrado) en la misma cola de escritura. */
  exclusive(work: () => Promise<void>): Promise<void>;
  /** Avisa tras cada escritura confirmada. Devuelve cómo dejar de escuchar. */
  subscribe(listener: () => void): () => void;
};

export function createPersonalDataRepository(storage: PersonalDataStorage): PersonalDataRepository {
  const listeners = new Set<() => void>();
  let queue: Promise<void> = Promise.resolve();

  function exclusive(work: () => Promise<void>): Promise<void> {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  }

  async function update(change: (current: PersonalDataStore) => PersonalDataStore): Promise<void> {
    let written = false;
    await exclusive(async () => {
      const currentRaw = await storage.read();
      if (currentRaw !== null && !personalDataStoreReceiptsAreValid(currentRaw)) {
        throw new ToolOperationIndeterminateError();
      }
      const current = parsePersonalDataStore(currentRaw);
      const next = change(current);
      if (next === current) return;
      const raw = JSON.stringify(next);
      await storage.write(raw);
      if (await storage.read() !== raw) throw new ToolOperationIndeterminateError();
      written = true;
    });
    if (written) for (const listener of [...listeners]) listener();
  }

  return {
    read: async () => parsePersonalDataStore(await storage.read()),
    update,
    mutate: async (mutation) => {
      let outcome: PersonalDataMutationOutcome = { status: "applied" };
      await update((current) => {
        const result = applyPersonalDataMutation(current, mutation);
        outcome = result.outcome;
        return result.store;
      });
      return outcome;
    },
    exclusive,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
