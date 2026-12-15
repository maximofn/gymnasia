import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const workflowUrl = new URL(
  "../.github/workflows/openwiki-update.yml",
  import.meta.url,
);
const reportWorkflowUrl = new URL(
  "../.github/workflows/openwiki-report.yml",
  import.meta.url,
);

test("initializes runner-only paths after the runner starts", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.doesNotMatch(
    workflow,
    /^\s{6}OPENWIKI_(?:CODE|PERSONAL)_USER_HOME:\s*\$\{\{\s*runner\.temp/mu,
  );
  assert.match(
    workflow,
    /OPENWIKI_CODE_USER_HOME=\$RUNNER_TEMP\/openwiki-code-home/u,
  );
  assert.match(
    workflow,
    /OPENWIKI_PERSONAL_USER_HOME=\$RUNNER_TEMP\/openwiki-personal-home/u,
  );
});

test("classifies OpenWiki logs without printing their contents", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.match(
    workflow,
    /node \.\.\/scripts\/classify-openwiki-error\.mjs/u,
  );
  assert.match(workflow, /if ! failure_category="\$\(/u);
  assert.match(workflow, /failure_category="unknown"/u);
  assert.match(workflow, /failure_category=\$failure_category/u);
  assert.match(workflow, /\[ "\$failure_category" = "oauth" \]/u);
  assert.match(workflow, /steps\.openwiki\.outcome == 'failure'/u);
  assert.doesNotMatch(workflow, /grep[^\n]+openwiki\.log/u);
  assert.doesNotMatch(workflow, /cat[^\n]+openwiki\.log/u);
});

test("keeps LangSmith tracing enabled except for an explicit manual diagnostic", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.match(
    workflow,
    /disable_langsmith_tracing:\n\s+description: "Disable LangSmith tracing for one diagnostic run"\n\s+required: false\n\s+default: false\n\s+type: boolean/u,
  );
  assert.match(
    workflow,
    /LANGCHAIN_TRACING_V2: \$\{\{ inputs\.disable_langsmith_tracing == true && 'false' \|\| 'true' \}\}/u,
  );
  assert.match(
    workflow,
    /LANGSMITH_ENDPOINT: "https:\/\/eu\.api\.smith\.langchain\.com"/u,
  );
});

test("publishes source presence as metadata-only job steps", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.match(workflow, /linear_enabled=true/u);
  assert.match(workflow, /repository_enabled=true/u);
  assert.match(workflow, /tavily_enabled=true/u);
  assert.match(workflow, /name: Confirm Personal Brain Linear source/u);
  assert.match(workflow, /name: Confirm Personal Brain repository source/u);
  assert.match(workflow, /name: Confirm Personal Brain Tavily source/u);
});

test("preserves reviewed repository instructions when publishing docs", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.match(
    workflow,
    /name: Validate linked agent instructions for OpenWiki/u,
  );
  assert.match(
    workflow,
    /\[ ! -L AGENTS\.md \].*readlink AGENTS\.md.*CLAUDE\.md/su,
  );
  assert.doesNotMatch(workflow, /unlink AGENTS\.md/u);
  assert.doesNotMatch(workflow, /cp --preserve=mode CLAUDE\.md AGENTS\.md/u);
  assert.match(
    workflow,
    /git restore --source=origin\/main -- AGENTS\.md CLAUDE\.md/u,
  );
  assert.match(workflow, /git add -A -- openwiki \.openwikiignore/u);
  assert.match(
    workflow,
    /git add -- ops\/openwiki-runtime-telemetry\.json/u,
  );
  assert.doesNotMatch(workflow, /git add -A -- ops/u);
  assert.doesNotMatch(
    workflow,
    /git add -A -- openwiki \.openwikiignore AGENTS\.md CLAUDE\.md/u,
  );
});

test("uses bounded parallel OpenWiki page workers", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.match(workflow, /OPENWIKI_PAGE_CONCURRENCY: "2"/u);
});

test("publishes durable page progress before propagating OpenWiki failures", async () => {
  const workflow = await readFile(workflowUrl, "utf8");
  const commitStep = workflow.indexOf("- name: Commit generated documentation");
  const failureStep = workflow.indexOf("- name: Fail unsuccessful update");

  assert.ok(commitStep >= 0);
  assert.ok(failureStep > commitStep);
  assert.match(
    workflow,
    /if: steps\.openwiki\.outcome == 'success' && steps\.encrypt_oauth\.outcome == 'success'/u,
  );
  assert.doesNotMatch(
    workflow,
    /if: steps\.openwiki\.outputs\.result == 'success' && steps\.encrypt_oauth\.outcome == 'success'/u,
  );
  assert.match(workflow, /rm -f -- openwiki\/\.run\.json/u);
  assert.match(
    workflow,
    /docs: preserve partial OpenWiki progress/u,
  );
  assert.match(workflow, /Resultado: \$OPENWIKI_RESULT/u);
  assert.match(
    workflow,
    /steps\.openwiki\.outputs\.result == 'failure'.*run: exit 1/su,
  );
});

test("auto-merges only complete OpenWiki documentation from allowed paths", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.match(workflow, /git fetch --no-tags origin main/u);
  assert.match(workflow, /git rebase origin\/main/u);
  assert.match(
    workflow,
    /name: Enable automatic merge for complete documentation/u,
  );
  assert.match(
    workflow,
    /steps\.commit\.outputs\.result == 'success'/u,
  );
  for (const guard of [
    "preflight.outcome == 'success'",
    "oauth.outcome == 'success'",
    "openwiki.outputs.result == 'success'",
    "encrypt_oauth.outcome == 'success'",
    "personal_sources.outcome != 'failure'",
    "personal_restore.outcome != 'failure'",
    "personal_config.outcome != 'failure'",
    "personal.outcome != 'failure'",
    "personal.outputs.result != 'failure'",
    "encrypt_personal.outcome != 'failure'",
  ]) {
    assert.ok(workflow.includes(`steps.${guard}`), guard);
  }
  assert.match(
    workflow,
    /\.openwikiignore\|openwiki\/\*\|ops\/openwiki-runtime-telemetry\.json/u,
  );
  assert.match(
    workflow,
    /classify-openwiki-error\.mjs \\\n\s+"\$RUNNER_TEMP\/openwiki-personal\.log"/u,
  );
  assert.match(workflow, /steps\.personal\.outputs\.failure_category/u);
  assert.match(workflow, /title=Personal Brain sources::/u);
  assert.match(workflow, /connectors\/git-repo\/state\.json/u);
  assert.match(workflow, /status=\(success\|skipped\|error\|none\) repos=\[0-9\]\+/u);
  assert.match(workflow, /grep -oE '\^- \(Linear y repositorios\|Investigación técnica enfocada\): \[a-z-\]\+; \[0-9\]\+ raw file/u);
  assert.match(workflow, /\/ 86400 % 3 \)\)" -eq 0 \]; then\n\s+WIKI=personal/u);
  assert.match(workflow, /steps\.oauth\.outcome == 'success' && steps\.plan\.outputs\.wiki == 'gymnasia'/u);
  assert.match(workflow, /steps\.oauth\.outcome == 'success' && steps\.plan\.outputs\.wiki == 'personal'/u);
  assert.match(workflow, /gh pr diff "\$PR_URL" --name-only/u);
  assert.match(workflow, /gh pr merge "\$PR_URL" --auto --merge/u);
  assert.doesNotMatch(workflow, /gh pr review/u);
  assert.match(workflow, /expected_head="\$\(git rev-parse HEAD\)"/u);
  assert.match(workflow, /expected_base="\$\(git rev-parse origin\/main\)"/u);
  assert.match(workflow, /\[\.head\.sha, \.base\.sha\] \| @tsv/u);
  assert.match(
    workflow,
    /gh api --method PATCH[\s\S]*-f base=main > \/dev\/null/u,
  );
  assert.match(workflow, /title=Stale OpenWiki PR/u);
});

test("retries transient GitHub artifact download failures", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.equal(
    workflow.match(/for attempt in 1 2 3; do/gu)?.length,
    3,
  );
  assert.ok(
    (workflow.match(/sleep "\$\(\(attempt \* 2\)\)"/gu)?.length ?? 0) >= 3,
  );
  for (const artifact of [
    "openwiki-runtime-telemetry.zip",
    "openwiki-oauth-state.zip",
    "openwiki-personal-state.zip",
  ]) {
    assert.ok(workflow.includes(`artifact_zip="$RUNNER_TEMP/${artifact}"`));
  }
  assert.equal(
    workflow.match(/> "\$artifact_zip\.tmp"/gu)?.length,
    3,
  );
});

test("builds the Telegram report from sanitized metadata", async () => {
  const workflow = await readFile(reportWorkflowUrl, "utf8");

  assert.match(workflow, /node scripts\/build-daily-report\.mjs/u);
  assert.match(
    workflow,
    /openwiki-update\.yml\/runs\?per_page=30/u,
  );
  assert.match(
    workflow,
    /--json additions,changedFiles,deletions,files,mergedAt,number,state,updatedAt,url/u,
  );
  assert.match(workflow, /--data-urlencode "text@\$\{report_file\}"/u);
  assert.match(
    workflow,
    /artifacts\?name=openwiki-runtime-telemetry&per_page=100/u,
  );
  assert.match(workflow, /"\$telemetry_path" "\$report_path"/u);
  assert.doesNotMatch(workflow, /gh run view[^\n]+--log/u);
  assert.doesNotMatch(workflow, /--json[^\n]+(?:body|title)/u);
  assert.doesNotMatch(workflow, /openwiki(?:-personal)?\.log/u);
  assert.doesNotMatch(workflow, /OPENWIKI_LANGSMITH_API_KEY/u);
  assert.doesNotMatch(workflow, /LANGSMITH_API_KEY/u);
});

test("collects bounded telemetry and publishes only sanitized aggregates", async () => {
  const workflow = await readFile(workflowUrl, "utf8");

  assert.match(workflow, /name: Collect sanitized runtime telemetry/u);
  assert.match(workflow, /OPENWIKI_LANGSMITH_API_KEY/u);
  assert.match(workflow, /https:\/\/eu\.api\.smith\.langchain\.com/u);
  assert.match(workflow, /name: openwiki-runtime-telemetry/u);
  assert.match(workflow, /retention-days: 30/u);
  assert.match(workflow, /name: Publish weekly runtime telemetry evidence/u);
  assert.match(workflow, /EVENT_NAME.*workflow_dispatch/su);
  assert.match(workflow, /date -u \+%u/u);
  assert.match(workflow, /render-openwiki-telemetry\.mjs target/u);
  assert.doesNotMatch(workflow, /cat[^\n]+openwiki-runtime-telemetry/u);
});

test("the public repository keeps exactly one OpenWiki marker pair", async (t) => {
  for (const fileName of ["CLAUDE.md", "AGENTS.md"]) {
    let instructions;
    try {
      instructions = await readFile(
        new URL(`../../../${fileName}`, import.meta.url),
        "utf8",
      );
    } catch (error) {
      if (error?.code === "ENOENT" && fileName === "CLAUDE.md") {
        t.skip("the standalone private automation copy has no target instructions");
        return;
      }
      throw error;
    }

    assert.equal(
      instructions.match(/<!-- OPENWIKI:START -->/gu)?.length,
      1,
      fileName,
    );
    assert.equal(
      instructions.match(/<!-- OPENWIKI:END -->/gu)?.length,
      1,
      fileName,
    );
    assert.ok(
      instructions.indexOf("<!-- OPENWIKI:START -->") <
        instructions.indexOf("<!-- OPENWIKI:END -->"),
      fileName,
    );
  }
});
