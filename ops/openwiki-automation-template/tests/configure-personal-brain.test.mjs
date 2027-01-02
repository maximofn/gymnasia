import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { buildPersonalBrainConfig } from "../scripts/configure-personal-brain.mjs";

test("Personal Brain config selects Linear, maximofn.com, and focused web search", () => {
  const config = buildPersonalBrainConfig({
    connectedAt: "2026-08-08T12:00:00.000Z",
    linearExportPath: "/private/linear",
    maximofnRepoPath: "/private/maximofn",
    webSearchEnabled: true,
  });

  assert.deepEqual(
    config.sourceInstances.map((source) => source.connectorId),
    ["git-repo", "web-search"],
  );
  assert.deepEqual(
    config.sourceInstances[0].connectorConfig.repos.map((repo) => repo.id),
    ["linear-readonly-export", "maximofn-com"],
  );
  assert.equal(config.sourceInstances[1].connectorConfig.queries.length, 4);
  assert.equal(config.ingestionSchedule.warning.includes("macOS-only"), true);
});

test("Personal Brain omits unavailable connectors instead of inventing config", () => {
  const config = buildPersonalBrainConfig({
    connectedAt: "2026-08-08T12:00:00.000Z",
    linearExportPath: "",
    maximofnRepoPath: "",
    webSearchEnabled: false,
  });

  assert.deepEqual(config.sourceInstances, []);
  assert.deepEqual(config.sources, {});
});

test("writes the git-repo connector config that OpenWiki actually reads", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "personal-brain-test-"));
  await promisify(execFile)(process.execPath, ["scripts/configure-personal-brain.mjs"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, OPENWIKI_HOME: home, MAXIMOFN_REPO_PATH: "/private/maximofn", LINEAR_EXPORT_PATH: "", TAVILY_API_KEY: "" },
  });

  const config = JSON.parse(await readFile(path.join(home, "connectors/git-repo/config.json"), "utf8"));
  assert.deepEqual(config.repos, [{ id: "maximofn-com", path: "/private/maximofn" }]);
});
