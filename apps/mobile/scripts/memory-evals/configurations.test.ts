import assert from "node:assert/strict";
import test from "node:test";

import {
  BUNDLED_CHAT_SYSTEM_PROMPT,
  BUNDLED_CHAT_SYSTEM_PROMPT_VERSION,
} from "../../agent/generated/chatSystemPrompt.generated";
import { AGENT_TOOL_DEFINITIONS } from "../../agent/toolDefinitions";
import { MEMORY_TOOL_NAMES, promptWithoutMemory, SEARCH_TOOL_NAMES, setupConfiguration } from "./configurations";

test("current usa las instrucciones empaquetadas tal cual y con su huella", () => {
  const setup = setupConfiguration("current");
  assert.equal(setup.systemPrompt, BUNDLED_CHAT_SYSTEM_PROMPT);
  assert.equal(setup.promptVersion, BUNDLED_CHAT_SYSTEM_PROMPT_VERSION);
  assert.equal(setup.removedTools.size, 0);
  assert.equal(setup.seedsMemory, true);
});

test("none quita todo lo que habla de memoria y nada más", () => {
  const setup = setupConfiguration("none");
  const prompt = setup.systemPrompt;
  for (const gone of [
    "## Memoria del usuario",
    "## Proceso para saludar al usuario",
    "## Proceso para guardar datos personales",
    "list_personal_data_keys",
    "save_personal_data",
    "read_field_value",
  ]) {
    assert.ok(!prompt.includes(gone), `sigue apareciendo «${gone}»`);
  }
  for (const kept of [
    "Eres Gymnasia Coach",
    "<!-- HEALTH-SAFETY:START -->",
    "<!-- HEALTH-SAFETY:END -->",
    "## Proceso para proponer o crear una rutina",
    "## Proceso para proponer una mejora de la app",
    "## Reglas",
    "- No menciones las herramientas al usuario.",
  ]) {
    assert.ok(prompt.includes(kept), `desapareció «${kept}»`);
  }
  assert.equal(setup.seedsMemory, false);
  assert.notEqual(setup.promptVersion, BUNDLED_CHAT_SYSTEM_PROMPT_VERSION);
  assert.match(setup.promptVersion, /^sha256:[0-9a-f]{64}$/);
});

test("none retira exactamente las tools de memoria, y todas existen en el catálogo", () => {
  const catalog = new Set(AGENT_TOOL_DEFINITIONS.map((tool) => tool.name));
  for (const name of MEMORY_TOOL_NAMES) assert.ok(catalog.has(name), `${name} no está en el catálogo`);
  assert.deepEqual(setupConfiguration("none").removedTools, MEMORY_TOOL_NAMES);
});

test("si las instrucciones cambian y falta una marca, falla en vez de recortar mal", () => {
  const withoutSection = BUNDLED_CHAT_SYSTEM_PROMPT.replace("## Proceso para saludar al usuario", "## Saludos");
  assert.throws(() => promptWithoutMemory(withoutSection), /Proceso para saludar al usuario/);
  const withoutRule = BUNDLED_CHAT_SYSTEM_PROMPT.replace("- Guarda en save_personal_data", "- Guarda los datos");
  assert.throws(() => promptWithoutMemory(withoutRule), /Guarda en save_personal_data/);
});

test("con otras instrucciones, la huella se calcula sobre ellas", () => {
  const custom = BUNDLED_CHAT_SYSTEM_PROMPT.replace("Responde siempre en espanol.", "Responde siempre en español.");
  const setup = setupConfiguration("current", custom);
  assert.notEqual(setup.promptVersion, BUNDLED_CHAT_SYSTEM_PROMPT_VERSION);
  assert.match(setup.promptVersion, /^sha256:/);
});

test("no-search conserva la memoria y solo retira las tools de búsqueda (GYM-287)", () => {
  const setup = setupConfiguration("no-search");
  assert.deepEqual(setup.removedTools, SEARCH_TOOL_NAMES);
  for (const name of SEARCH_TOOL_NAMES) assert.ok(MEMORY_TOOL_NAMES.has(name));
  assert.equal(setup.systemPrompt, setupConfiguration("current").systemPrompt);
  assert.equal(setup.profile, "full");
});
