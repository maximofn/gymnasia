/**
 * Única puerta de escritura de la memoria personal (GYM-151, ticket para evitar
 * pérdidas por escrituras concurrentes de la memoria personal).
 *
 * La pantalla Memoria y las tools de Coach escriben por aquí. Cada cambio se
 * aplica, de uno en uno, sobre lo último que hay guardado: nadie puede pisar el
 * trabajo de otro con una copia que cargó antes.
 */

import { sha256 } from "@noble/hashes/sha2.js";

import {
  applyPersonalDataMutation,
  buildPersonalDataStore,
  inspectPersonalDataStore,
  personalDataStoreAfterDamage,
  PersonalDataUnavailableError,
  type PersonalDataField,
  type PersonalDataInspection,
  type PersonalDataIssue,
  type PersonalDataMutation,
  type PersonalDataMutationOutcome,
  type PersonalDataStore,
} from "./personalData";
import { dropForgottenMemory } from "./profileSummary";
import { ToolOperationIndeterminateError } from "./toolOperationLedger";

export type PersonalDataStorage = {
  read(): Promise<string | null>;
  write(raw: string): Promise<void>;
  /** Sitio aparte para la copia del original dañado. */
  original: {
    read(): Promise<string | null>;
    write(raw: string): Promise<void>;
    remove(): Promise<void>;
  };
};

export type PersonalDataDamage = {
  /** `unreadable`: el dispositivo no deja leerla; puede bastar con reintentar. */
  kind: "damaged" | "future" | "unreadable";
  /** Identifica el original que vio el usuario al decidir; falta si no se pudo leer. */
  checksum: string | null;
  fields: PersonalDataField[];
  issues: PersonalDataIssue[];
};

export type PersonalDataState = {
  /** `null` si hay daño. */
  store: PersonalDataStore | null;
  damage: PersonalDataDamage | null;
  /** Hay guardada la copia de un original dañado que ya se resolvió. */
  hasOriginal: boolean;
};

export type PersonalDataOriginal = {
  version: 1;
  capturedAt: string;
  detectedVersion: number | null;
  sha256: string;
  issues: PersonalDataIssue[];
  rawPayload: string;
};

type Unusable = Exclude<PersonalDataInspection, { store: PersonalDataStore }>;

function checksumOf(raw: string): string {
  return Array.from(sha256(new TextEncoder().encode(raw)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function originalRecord(raw: string, inspection: Unusable): PersonalDataOriginal {
  return {
    version: 1,
    capturedAt: new Date().toISOString(),
    detectedVersion: inspection.version,
    sha256: checksumOf(raw),
    issues: inspection.status === "damaged" ? inspection.issues : [],
    rawPayload: raw,
  };
}

export type PersonalDataRepository = {
  /** Lanza `PersonalDataUnavailableError` si no se puede leer: nunca finge que está vacía. */
  read(): Promise<PersonalDataStore>;
  /** Para la pantalla: lo mismo, pero describe el daño en vez de lanzar. */
  inspect(): Promise<PersonalDataState>;
  /**
   * Como `update`, pero también sobre una memoria dañada, tras guardar el
   * original. Solo para cuando el usuario ya ha decidido sustituirla.
   */
  replace(change: (current: PersonalDataStore) => PersonalDataStore): Promise<void>;
  /** Resuelve el daño que vio el usuario, tras guardar el original. */
  resolveDamage(action: "recover" | "discard", checksum: string): Promise<void>;
  /** El original dañado: el actual o, si ya se resolvió, su copia. */
  exportOriginal(): Promise<unknown>;
  deleteOriginal(): Promise<void>;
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

  function notify(): void {
    for (const listener of [...listeners]) listener();
  }

  async function readRaw(): Promise<string | null> {
    try {
      return await storage.read();
    } catch {
      throw new PersonalDataUnavailableError();
    }
  }

  async function writeVerified(store: PersonalDataStore): Promise<void> {
    const raw = JSON.stringify(store);
    await storage.write(raw);
    if (await storage.read() !== raw) throw new ToolOperationIndeterminateError();
  }

  async function preserve(raw: string, inspection: Unusable): Promise<void> {
    const record = JSON.stringify(originalRecord(raw, inspection));
    await storage.original.write(record);
    if (await storage.original.read() !== record) {
      throw new Error("No se pudo guardar una copia del original. No se ha cambiado nada.");
    }
  }

  async function write(
    change: (current: PersonalDataStore) => PersonalDataStore,
    overDamage: boolean,
  ): Promise<void> {
    let written = false;
    await exclusive(async () => {
      const raw = await readRaw();
      const inspection = inspectPersonalDataStore(raw);
      let current: PersonalDataStore;
      if ("store" in inspection) {
        current = inspection.store;
      } else {
        if (!overDamage || raw === null) throw new PersonalDataUnavailableError();
        await preserve(raw, inspection);
        current = personalDataStoreAfterDamage(raw);
      }
      const next = change(current);
      if (next === current) return;
      // Lo que se borra de la memoria tampoco queda en el perfil confirmado.
      await writeVerified(dropForgottenMemory(next));
      written = true;
    });
    if (written) notify();
  }

  const update: PersonalDataRepository["update"] = (change) => write(change, false);

  async function inspect(): Promise<PersonalDataState> {
    const hasOriginal = await storage.original.read().then((value) => value !== null, () => false);
    let raw: string | null;
    try {
      raw = await storage.read();
    } catch {
      return { store: null, hasOriginal, damage: { kind: "unreadable", checksum: null, fields: [], issues: [] } };
    }
    const inspection = inspectPersonalDataStore(raw);
    if ("store" in inspection) return { store: inspection.store, damage: null, hasOriginal };
    return {
      store: null,
      hasOriginal,
      damage: {
        kind: inspection.status,
        checksum: checksumOf(raw ?? ""),
        fields: inspection.status === "damaged" ? inspection.fields : [],
        issues: inspection.status === "damaged" ? inspection.issues : [],
      },
    };
  }

  return {
    read: async () => {
      const inspection = inspectPersonalDataStore(await readRaw());
      if (!("store" in inspection)) throw new PersonalDataUnavailableError();
      return inspection.store;
    },
    inspect,
    update,
    replace: (change) => write(change, true),
    resolveDamage: async (action, checksum) => {
      await exclusive(async () => {
        const raw = await readRaw();
        const inspection = inspectPersonalDataStore(raw);
        if (raw === null || "store" in inspection || checksumOf(raw) !== checksum) {
          throw new Error("La memoria ha cambiado mientras decidías. Revísala de nuevo.");
        }
        if (action === "recover" && (inspection.status !== "damaged" || inspection.fields.length === 0)) {
          throw new Error("No hay datos que recuperar.");
        }
        await preserve(raw, inspection);
        const base = personalDataStoreAfterDamage(raw);
        await writeVerified(action === "recover" && inspection.status === "damaged"
          ? buildPersonalDataStore(inspection.fields, base.toolOperationReceipts)
          : base);
      });
      notify();
    },
    exportOriginal: async () => {
      const raw = await readRaw();
      const inspection = inspectPersonalDataStore(raw);
      if (raw !== null && !("store" in inspection)) return originalRecord(raw, inspection);
      const saved = await storage.original.read();
      if (saved === null) throw new Error("Ya no hay ningún original que exportar.");
      return JSON.parse(saved) as unknown;
    },
    deleteOriginal: async () => {
      await exclusive(() => storage.original.remove());
      notify();
    },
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
