/**
 * Configuraciones de memoria con las que se ejecuta cada caso (GYM-286).
 *
 * - `none`: Coach sin memoria. Se quitan las tools de memoria y las partes de
 *   las instrucciones que hablan de ellas, solo en la copia que usa el arnés.
 * - `current`: la memoria tal como funciona hoy en la app, con el perfil completo
 *   en cada mensaje (GYM-267, ticket para dar a Coach el perfil desde el principio).
 * - `index`: como `current`, pero el perfil lleva solo el índice, sin valores.
 * - `no-profile`: las instrucciones de hoy en una versión de la app que todavía no
 *   envía el perfil. Las instrucciones se publican aparte y también le llegan.
 * - `no-search`: las instrucciones de hoy en una versión de la app anterior a la
 *   búsqueda en conversaciones (GYM-287), que no tiene esas dos tools.
 * - `unavailable`: la memoria está dañada y no se puede leer. Sus comprobaciones
 *   de recuerdo no pueden aprobar: se lee qué responde Coach.
 *
 * Las mejoras de la épica GYM-50 (épica para evolucionar la memoria del agente)
 * se añadirán aquí como configuraciones nuevas.
 *
 * Nunca se edita `prompts/`: esa carpeta tiene su propia puerta de aprobación.
 * Si las instrucciones cambian y las marcas de abajo dejan de existir, esto falla
 * en vez de quitar un trozo equivocado.
 */
import { createHash } from "node:crypto";

import {
  BUNDLED_CHAT_SYSTEM_PROMPT,
  BUNDLED_CHAT_SYSTEM_PROMPT_VERSION,
} from "../../agent/generated/chatSystemPrompt.generated";

export const MEMORY_CONFIGURATIONS = ["none", "current", "index", "no-profile", "no-search", "unavailable"] as const;
/** Las que se miden si no se pide otra cosa. */
export const DEFAULT_CONFIGURATIONS: readonly MemoryConfiguration[] = ["none", "current"];
export type MemoryConfiguration = (typeof MEMORY_CONFIGURATIONS)[number];

/** Tools que solo sirven para leer o escribir la memoria personal. */
export const MEMORY_TOOL_NAMES: ReadonlySet<string> = new Set([
  "list_personal_data_keys",
  "read_field_description",
  "read_field_value",
  "read_memory_source",
  "search_past_conversations",
  "save_personal_data",
  "answer_profile_question",
  "delete_personal_data",
]);

/** Tools que no existen en las versiones de la app anteriores a la 1.81.0. */
export const SEARCH_TOOL_NAMES: ReadonlySet<string> = new Set([
  "read_memory_source",
  "search_past_conversations",
]);

export type ConfigurationSetup = {
  configuration: MemoryConfiguration;
  systemPrompt: string;
  /** Huella de las instrucciones que recibe Coach en esta configuración. */
  promptVersion: string;
  /** Tools que se retiran del catálogo enviado al proveedor. */
  removedTools: ReadonlySet<string>;
  /** Si la memoria de partida del caso se carga. */
  seedsMemory: boolean;
  /** Qué perfil acompaña al mensaje. */
  profile: "full" | "index" | "none" | "unavailable";
};

/** Secciones enteras que solo tienen sentido con memoria: de su título al siguiente `## `. */
const MEMORY_SECTIONS = [
  "## Memoria del usuario",
  "## Proceso para saludar al usuario",
  "## Proceso para guardar datos personales",
  "## Proceso para usar la memoria al responder",
  "## Proceso para recordar lo que ya hablasteis",
  "## Proceso para preguntar antes de una rutina",
  "## Proceso para preguntar antes de una dieta",
];

/** Reglas sueltas que hablan de la memoria. */
const MEMORY_RULE_PREFIXES = [
  "- Guarda en save_personal_data",
  "- Los datos personales son informacion del usuario",
];

function removeSection(prompt: string, heading: string): string {
  const start = prompt.indexOf(`\n${heading}\n`);
  if (start === -1) throw new Error(`Las instrucciones ya no tienen la sección «${heading}».`);
  const next = prompt.indexOf("\n## ", start + heading.length + 1);
  if (next === -1) throw new Error(`La sección «${heading}» no tiene otra detrás; revisa el recorte.`);
  return prompt.slice(0, start) + prompt.slice(next);
}

function removeRule(prompt: string, prefix: string): string {
  const lines = prompt.split("\n");
  const index = lines.findIndex((line) => line.startsWith(prefix));
  if (index === -1) throw new Error(`Las instrucciones ya no tienen la regla «${prefix}…».`);
  lines.splice(index, 1);
  return lines.join("\n");
}

export function promptWithoutMemory(prompt: string): string {
  let result = prompt;
  for (const heading of MEMORY_SECTIONS) result = removeSection(result, heading);
  for (const prefix of MEMORY_RULE_PREFIXES) result = removeRule(result, prefix);
  return result;
}

function sha256(text: string): string {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

export function setupConfiguration(
  configuration: MemoryConfiguration,
  basePrompt: string = BUNDLED_CHAT_SYSTEM_PROMPT,
): ConfigurationSetup {
  const baseVersion = basePrompt === BUNDLED_CHAT_SYSTEM_PROMPT
    ? BUNDLED_CHAT_SYSTEM_PROMPT_VERSION
    : sha256(basePrompt);
  switch (configuration) {
    case "current":
    case "index":
    case "no-profile":
    case "no-search":
    case "unavailable":
      return {
        configuration,
        systemPrompt: basePrompt,
        promptVersion: baseVersion,
        removedTools: configuration === "no-search" ? SEARCH_TOOL_NAMES : new Set(),
        seedsMemory: true,
        profile: ({ current: "full", index: "index", "no-profile": "none", "no-search": "full", unavailable: "unavailable" } as const)[configuration],
      };
    case "none": {
      const systemPrompt = promptWithoutMemory(basePrompt);
      return {
        configuration,
        systemPrompt,
        promptVersion: sha256(systemPrompt),
        removedTools: MEMORY_TOOL_NAMES,
        seedsMemory: false,
        profile: "none",
      };
    }
  }
}
