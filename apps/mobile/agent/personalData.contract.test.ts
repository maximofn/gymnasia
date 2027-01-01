import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// App.tsx no es importable en Node, así que el contrato se asserta sobre su
// fuente. Es la prueba central de GYM-139 (ticket para impedir que la memoria
// persistente altere el system prompt): demuestra que la vía que anexaba un dato
// local al system prompt no existe, no solo que hoy no se dispare.
const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

function componentFunctionBody(source: string, header: string): string {
  const start = source.indexOf(header);
  expect(start, `no se encontró "${header}" en App.tsx`).toBeGreaterThan(-1);
  const rest = source.slice(start + header.length);
  const end = rest.search(/\n {2}(?:async )?function /);
  return end === -1 ? rest : rest.slice(0, end);
}

describe("GYM-139 (ticket para aislar la memoria del system prompt)", () => {
  it("no queda rastro del mecanismo de inyección", () => {
    for (const removed of [
      "Instrucciones de depuracion",
      "Instrucciones de depuración",
      "debugField",
      "fullSystemPrompt",
      'f.key === "debug"',
    ]) {
      expect(appSource).not.toContain(removed);
    }
  });

  // GYM-267 (ticket para dar a Coach el perfil desde el principio): la memoria
  // acompaña al mensaje, pero solo como bloque de datos aparte.
  it("sendMessage solo usa la memoria como bloque de datos, nunca en el system prompt", () => {
    const body = componentFunctionBody(appSource, "  async function sendMessage(");
    expect(body.match(/loadPersonalData/g)).toHaveLength(1);
    expect(body).toContain("loadCoachProfileContext(loadPersonalData, new Date())");
    // GYM-377: lo que falta por preguntar viaja por el mismo camino.
    expect(body.match(/loadProfileSources/g)).toHaveLength(1);
    expect(body).toContain("loadTrainingInterviewContext(() => profileSources, new Date())");
    expect(body).toContain("loadDietInterviewContext(() => profileSources, new Date())");
    expect(body).not.toContain("personalDataFields");
    expect(body).toContain("{ role: \"system\" as const, content: systemPromptSelection.content },\n        ...history,\n      ];");
    // Se declara y se pasa al envío; no se guarda en ningún mensaje.
    expect(body.match(/\bprofileContext\b/g)).toHaveLength(2);
    expect(body).toContain("localPromptOverrides: 0");
  });

  it("la traza del envío no vuelca el contenido del prompt", () => {
    const body = componentFunctionBody(appSource, "  async function sendMessage(");
    const trace = body.slice(body.indexOf('pushTrace("chatPrompt", "chat-request"'));
    expect(trace).toContain("basePromptChars: systemPromptSelection.content.length");
    expect(trace.slice(0, trace.indexOf("});"))).not.toContain("content:");
  });

  it("las fronteras del almacén pasan por la sanitización", () => {
    expect(appSource).toContain("return plainPersonalDataFields((await personalDataRepository.read()).fields);");
    // Nadie escribe la memoria por su cuenta: solo el repositorio y el borrado
    // de recibos, que usa su misma cola.
    expect(appSource.match(/AsyncStorage\.setItem\(PERSONAL_DATA_STORAGE_KEY/g)).toHaveLength(2);
    expect(appSource).toContain("return personalDataRepository.exclusive(");
    expect(appSource).toContain("buildPersonalDataStore(");
    expect(appSource).toContain(
      'await replacePersonalData(sanitizePersonalDataFields(data.personalData), data.profileResolutions, data.confirmedProfiles);',
    );
    // Solo la importación, ya confirmada, puede sustituir una memoria dañada.
    expect(appSource.match(/personalDataRepository\.replace\(/g)).toHaveLength(1);
    // La importación vacía además el historial de deshacer de la memoria.
    const replace = componentFunctionBody(appSource, "async function replacePersonalData(fields: unknown, profileResolutions: unknown, confirmedProfiles: unknown): Promise<void> {");
    expect(replace).toContain('update: { mode: "clear" }');
    expect(replace).toContain("sanitizeProfileResolutions(profileResolutions)");
    expect(replace).toContain("sanitizeConfirmedProfiles(confirmedProfiles)");
    expect(appSource).not.toContain("Array.isArray(data.personalData)");
  });

  it("una copia con la memoria dañada se rechaza antes de cambiar nada", () => {
    const body = componentFunctionBody(appSource, "  async function applyPendingImport() {");
    const check = body.indexOf("assertRestorableMemory(data);");
    expect(check).toBeGreaterThan(-1);
    for (const write of ["repository.commit(mergedKeys)", "localStoreRuntimeHandle.replace(", "replacePersonalData("]) {
      expect(body.indexOf(write)).toBeGreaterThan(check);
    }
    expect(appSource.match(/assertRestorableMemory\(/g)).toHaveLength(5);
  });

  it("la memoria dañada no se exporta como vacía", () => {
    const load = componentFunctionBody(appSource, "async function loadPersonalData(): Promise<PersonalDataField[]> {");
    expect(load.slice(0, load.indexOf("\n}"))).not.toContain("catch");
    expect(componentFunctionBody(appSource, "  async function runBackupExport(password: string): Promise<boolean> {"))
      .toContain("PersonalDataUnavailableError");
  });

  it("solo la importación sustituye la memoria entera; Coach guarda y borra dato a dato", () => {
    expect(appSource.match(/buildPersonalDataStore\(/g)).toHaveLength(1);
    expect(componentFunctionBody(appSource, "async function replacePersonalData(fields: unknown, profileResolutions: unknown, confirmedProfiles: unknown): Promise<void> {"))
      .toContain("buildPersonalDataStore(");
    expect(appSource).toContain("applyPersonalDataUpsert(");
    expect(appSource).toContain("applyPersonalDataDeletion(");
    // Un borrado interrumpido se concilia con el almacén de la memoria, no con el principal.
    expect(appSource).toContain('toolName === "save_personal_data" || toolName === "delete_personal_data" || toolName === "answer_profile_question"');
  });

  it("App.tsx no redeclara el tipo ni serializa datos personales por su cuenta", () => {
    expect(appSource).not.toContain("type PersonalDataField = {");
    expect(appSource).not.toContain("function personalDataToJson");
    expect(appSource).toContain('from "./agent/personalData"');
  });

  it("las copias exportan datos de dominio pero excluyen recibos técnicos", () => {
    const body = componentFunctionBody(
      appSource,
      "function buildBackupData(data: BackupExportData): BackupExportData {",
    );
    expect(body).toContain("toolOperationReceipts: _toolOperationReceipts");
    expect(body).toContain("toolUndoJournal: _toolUndoJournal");
    expect(body).toContain("store: backupStore as LocalStore");
    expect(body).toContain("personalData: data.personalData");
    expect(body).toContain("profileResolutions: data.profileResolutions");
    expect(body).toContain("confirmedProfiles: data.confirmedProfiles");
    expect(appSource).toContain(
      "toolOperationReceipts: storeRef.current.toolOperationReceipts",
    );
    // Las fotos del historial describen los datos de antes de importar.
    expect(appSource).toContain("toolUndoJournal: [],\n        keys: providerCommit.snapshot.keys,");
  });
});
