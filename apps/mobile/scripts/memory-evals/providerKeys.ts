/** Claves de los proveedores para las evals que llaman a modelos reales. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { EvalProvider } from "./coachRunner";

const REPO_ROOT = new URL("../../../../", import.meta.url).pathname;

const KEY_VARIABLES: Record<EvalProvider, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_API_KEY",
};

/** Lee el `.env` sin imprimirlo: solo devuelve las variables pedidas. */
export async function readProviderKeys(providers: EvalProvider[], root = REPO_ROOT): Promise<Record<EvalProvider, string>> {
  const text = await readFile(join(root, ".env"), "utf8").catch(() => "");
  const values = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    values.set(match[1], match[2].replace(/^(['"])(.*)\1$/, "$2"));
  }
  const keys = {} as Record<EvalProvider, string>;
  for (const provider of providers) {
    const variable = KEY_VARIABLES[provider];
    const value = process.env[variable] ?? values.get(variable);
    if (!value) throw new Error(`Falta ${variable} en el entorno o en el .env de la raíz.`);
    keys[provider] = value;
  }
  return keys;
}
