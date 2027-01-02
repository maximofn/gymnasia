import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import process from "node:process";
import { TextDecoder } from "node:util";
import { fileURLToPath } from "node:url";

const NORMALIZATION_VERSION = 1;
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = join(scriptDirectory, "..", "..", "..");
const sourcePath = join(repositoryRoot, "prompts", "AGENTS.md");
const memoryReviewSourcePath = join(repositoryRoot, "prompts", "MEMORY_REVIEW.md");
const generatedPath = join(
  repositoryRoot,
  "apps",
  "mobile",
  "agent",
  "generated",
  "chatSystemPrompt.generated.ts",
);
const generatedMetadataPath = join(
  repositoryRoot,
  "apps",
  "mobile",
  "agent",
  "generated",
  "policySnapshot.generated.json",
);

export function normalizeChatSystemPromptSource(value) {
  return value.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

export function renderChatSystemPromptSnapshot(source, memoryReviewSource = null) {
  const content = normalizeChatSystemPromptSource(source);
  if (content.trim().length === 0) {
    throw new Error(`${relative(repositoryRoot, sourcePath)} no puede estar vacío.`);
  }
  const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
  let reviewContent = null;
  let reviewSha256 = null;
  if (memoryReviewSource !== null) {
    reviewContent = normalizeChatSystemPromptSource(memoryReviewSource);
    if (reviewContent.trim().length === 0) {
      throw new Error(`${relative(repositoryRoot, memoryReviewSourcePath)} no puede estar vacío.`);
    }
    reviewSha256 = createHash("sha256").update(reviewContent, "utf8").digest("hex");
  }
  const reviewVersion = reviewSha256 ? `sha256:${reviewSha256}` : null;
  return `// Este archivo se genera desde prompts/AGENTS.md (y prompts/MEMORY_REVIEW.md si existe). No lo edites a mano.
// Ejecuta \`npm run sync:chat-prompt\` después de modificar la fuente.

export const CHAT_SYSTEM_PROMPT_NORMALIZATION_VERSION = ${NORMALIZATION_VERSION} as const;
export const BUNDLED_CHAT_SYSTEM_PROMPT_SHA256 = ${JSON.stringify(sha256)};
export const BUNDLED_CHAT_SYSTEM_PROMPT_VERSION = ${JSON.stringify(`sha256:${sha256}`)};
export const BUNDLED_CHAT_SYSTEM_PROMPT = ${JSON.stringify(content)};
export const BUNDLED_MEMORY_REVIEW_PROMPT_SHA256: string | null = ${JSON.stringify(reviewSha256)};
export const BUNDLED_MEMORY_REVIEW_PROMPT_VERSION: string | null = ${JSON.stringify(reviewVersion)};
export const BUNDLED_MEMORY_REVIEW_PROMPT: string | null = ${JSON.stringify(reviewContent)};
`;
}

export function renderLocalPolicySnapshotMetadata(source, memoryReviewSource = null) {
  const content = normalizeChatSystemPromptSource(source);
  const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
  const memoryReviewSha256 = memoryReviewSource !== null
    ? createHash("sha256").update(normalizeChatSystemPromptSource(memoryReviewSource), "utf8").digest("hex")
    : null;
  return `${JSON.stringify({
    schemaVersion: 1,
    environment: "development",
    channel: "Local",
    candidate: `sha256:${sha256}`,
    sha256,
    ...(memoryReviewSha256 ? { memoryReviewSha256 } : {}),
    deploymentId: null,
  }, null, 2)}\n`;
}

function readSourceAsUtf8(path = sourcePath) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
  } catch {
    throw new Error(`${relative(repositoryRoot, path)} debe ser UTF-8 válido.`);
  }
}

export function readOptionalMemoryReviewPromptSource() {
  return existsSync(memoryReviewSourcePath)
    ? readSourceAsUtf8(memoryReviewSourcePath)
    : null;
}

function usage() {
  console.error(
    "Uso: node apps/mobile/scripts/sync-chat-system-prompt.mjs --write|--check",
  );
}

function main() {
  const [mode, ...extraArguments] = process.argv.slice(2);
  if (!["--write", "--check"].includes(mode) || extraArguments.length > 0) {
    usage();
    process.exitCode = 2;
    return;
  }

  const source = readSourceAsUtf8(sourcePath);
  const memoryReviewSource = existsSync(memoryReviewSourcePath)
    ? readSourceAsUtf8(memoryReviewSourcePath)
    : null;
  const expected = renderChatSystemPromptSnapshot(source, memoryReviewSource);
  const expectedMetadata = renderLocalPolicySnapshotMetadata(source, memoryReviewSource);
  if (mode === "--write") {
    mkdirSync(dirname(generatedPath), { recursive: true });
    writeFileSync(generatedPath, expected, "utf8");
    writeFileSync(generatedMetadataPath, expectedMetadata, "utf8");
    console.log(
      `Snapshot actualizado: ${relative(repositoryRoot, generatedPath)}`,
    );
    return;
  }

  let actual = null;
  let actualMetadata = null;
  try {
    actual = readFileSync(generatedPath, "utf8");
    actualMetadata = readFileSync(generatedMetadataPath, "utf8");
  } catch {
    // El mensaje común de divergencia explica cómo crear el archivo.
  }
  if (actual !== expected || actualMetadata !== expectedMetadata) {
    console.error(
      [
        "El snapshot integrado no corresponde a prompts/AGENTS.md.",
        "Ejecuta: npm run sync:chat-prompt",
        "Revisa y confirma el archivo generado.",
      ].join("\n"),
    );
    process.exitCode = 1;
    return;
  }
  console.log("Prompt integrado sincronizado con prompts/AGENTS.md.");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
