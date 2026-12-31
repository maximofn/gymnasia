import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import fc from "fast-check";
import {
  assertWorkflowPolicy,
  createRuleset,
  evaluateAuthorization,
  deploymentSourceCommit,
  evaluatePolicyPromotion,
  isSensitivePath,
  isPolicyPromotionPath,
  orderSignedProductionDeployments,
  policyTreeFingerprint,
  loadPolicy,
  renderCodeowners,
  renderRuleset,
} from "./policy.mjs";

const policy = loadPolicy();

test("clasifica todas las fronteras privilegiadas", () => {
  for (const path of [
    ".github/workflows/prompt-policy.yml",
    "prompts/AGENTS.md",
    "apps/mobile/App.tsx",
    "ops/openwiki-automation-template/.github/workflows/tests.yml",
    "policy/releases/v1.json",
    "scripts/prompt-policy/policy.mjs",
    "scripts/production-release/verify-source.mjs",
    "scripts/health-safety/check.mjs",
    "AGENTS.md",
    "CLAUDE.md",
    "package.json",
    "docs/architecture/health-safety-policy.md",
  ]) {
    assert.equal(isSensitivePath(path, policy), true, path);
  }
  for (const path of ["README.md", "arquitectura-agente/data/board.json", "alimentos/manzana.json"] ) {
    assert.equal(isSensitivePath(path, policy), false, path);
  }
});

test("ningún descendiente arbitrario de un directorio sensible escapa", () => {
  const directories = policy.sensitivePaths.filter((entry) => entry.kind === "directory");
  fc.assert(fc.property(
    fc.constantFrom(...directories),
    fc.array(fc.stringMatching(/^[A-Za-z0-9_.-]{1,20}$/), { minLength: 1, maxLength: 6 }),
    (entry, parts) => isSensitivePath(`${entry.path}${parts.join("/")}`, policy),
  ));
});

test("una ruta parecida no hereda accidentalmente la protección", () => {
  fc.assert(fc.property(
    fc.constantFrom("prompts", "apps/mobile", "policy", ".github"),
    fc.stringMatching(/^[A-Za-z0-9]{1,12}$/),
    (prefix, suffix) => !isSensitivePath(`${prefix}-${suffix}/file.txt`, policy),
  ));
});

test("autoriza automáticamente al propietario y las rutas no sensibles", () => {
  const ownerResult = evaluateAuthorization({
    policy,
    author: { login: "maximofn", id: 15805036 },
    headSha: "owner-sha",
    files: ["apps/mobile/App.tsx"],
    reviews: [],
  });
  assert.equal(ownerResult.state, "success");

  const publicResult = evaluateAuthorization({
    policy,
    author: { login: "contributor", id: 20 },
    headSha: "public-sha",
    files: ["README.md"],
    reviews: [],
  });
  assert.equal(publicResult.state, "success");
  assert.match(publicResult.description, /merge remains manual/);
});

test("una PR externa sensible exige una aprobación del propietario para el SHA actual", () => {
  const base = {
    policy,
    author: { login: "contributor", id: 20 },
    files: ["prompts/AGENTS.md"],
  };
  assert.equal(evaluateAuthorization({ ...base, headSha: "new", reviews: [] }).state, "pending");
  assert.equal(evaluateAuthorization({
    ...base,
    headSha: "new",
    reviews: [{
      id: 1,
      state: "APPROVED",
      commit_id: "old",
      user: { login: "maximofn", id: 15805036 },
    }],
  }).state, "pending");
  assert.equal(evaluateAuthorization({
    ...base,
    headSha: "new",
    reviews: [{
      id: 1,
      state: "APPROVED",
      commit_id: "new",
      user: { login: "maximofn", id: 15805036 },
    }],
  }).state, "success");
  assert.equal(evaluateAuthorization({
    ...base,
    headSha: "new",
    reviews: [
      {
        id: 1,
        state: "APPROVED",
        commit_id: "new",
        user: { login: "maximofn", id: 15805036 },
      },
      {
        id: 2,
        state: "COMMENTED",
        commit_id: "new",
        user: { login: "maximofn", id: 15805036 },
      },
      {
        id: 3,
        state: "CHANGES_REQUESTED",
        commit_id: "new",
        user: { login: "maximofn", id: 15805036 },
      },
    ],
  }).state, "pending");
});

test("solo el contenido de política exige promover exactamente el SHA actual", () => {
  assert.equal(isPolicyPromotionPath("prompts/AGENTS.md", policy), true);
  assert.equal(isPolicyPromotionPath("policy/health-safety/rules.json", policy), true);
  assert.equal(isPolicyPromotionPath("apps/mobile/App.tsx", policy), false);

  const base = { policy, headSha: "a".repeat(40), files: ["prompts/AGENTS.md"] };
  assert.equal(evaluatePolicyPromotion({ ...base, deployments: [] }).state, "pending");
  assert.equal(evaluatePolicyPromotion({
    ...base,
    deployments: [{
      task: "gymnasia-policy",
      environment: "Production",
      latestStatus: "success",
      payload: { schemaVersion: 2, sourceCommit: base.headSha },
    }],
  }).state, "pending");
  assert.equal(evaluatePolicyPromotion({
    ...base,
    deployments: [{
      task: "gymnasia-policy",
      environment: "Production",
      latestStatus: "success",
      payload: {
        schemaVersion: 3,
        sourceCommit: base.headSha,
        activation: { id: "activation-example" },
      },
    }],
  }).state, "success");
  assert.equal(evaluatePolicyPromotion({
    policy,
    headSha: base.headSha,
    files: ["apps/mobile/App.tsx"],
    deployments: [],
  }).state, "success");
});

test("la activación sobrevive a un commit nuevo solo si la política es idéntica a la activa", () => {
  const tree = (policySha, promptsSha) => [
    { path: "apps", type: "tree", sha: "9".repeat(40) },
    { path: "policy", type: "tree", sha: policySha },
    { path: "prompts", type: "tree", sha: promptsSha },
  ];
  const active = policyTreeFingerprint(tree("a".repeat(40), "b".repeat(40)));
  const evaluate = (headFingerprint, activeFingerprint) => evaluatePolicyPromotion({
    policy,
    headSha: "c".repeat(40),
    files: ["prompts/AGENTS.md"],
    deployments: [],
    headFingerprint,
    activeFingerprint,
  }).state;

  assert.equal(evaluate(active, active), "success");
  assert.equal(evaluate(policyTreeFingerprint(tree("a".repeat(40), "d".repeat(40))), active), "pending");
  assert.equal(evaluate(policyTreeFingerprint(tree("d".repeat(40), "b".repeat(40))), active), "pending");
  assert.equal(evaluate(null, null), "pending");
  assert.equal(evaluate(active, null), "pending");
  assert.equal(policyTreeFingerprint([{ path: "prompts", type: "tree", sha: "b".repeat(40) }]), null);
  assert.equal(policyTreeFingerprint([
    { path: "policy", type: "tree", sha: "a".repeat(40) },
    { path: "prompts", type: "blob", sha: "b".repeat(40) },
  ]), null);
});

test("la política activa es la de mayor secuencia firmada en Production", () => {
  const deployment = (sequence, extra = {}) => ({
    task: "gymnasia-policy",
    environment: "Production",
    payload: JSON.stringify({
      schemaVersion: 3,
      sourceCommit: String(sequence).repeat(40),
      activation: { sequence },
    }),
    ...extra,
  });
  const ordered = orderSignedProductionDeployments([
    deployment(3),
    deployment(9, { environment: "Staging" }),
    deployment(8, { task: "gymnasia-policy-audit" }),
    deployment(5),
    { task: "gymnasia-policy", environment: "Production", payload: "no es json" },
  ]);
  assert.deepEqual(ordered.map(deploymentSourceCommit), ["5".repeat(40), "3".repeat(40)]);
  assert.equal(deploymentSourceCommit({ payload: { sourceCommit: "../otro" } }), null);
});

test("CODEOWNERS y ruleset son deterministas y protegen sus propios controles", () => {
  const codeowners = renderCodeowners(policy);
  assert.match(codeowners, /^\/\.github\/ @maximofn$/m);
  assert.match(codeowners, /^\/apps\/mobile\/ @maximofn$/m);
  assert.equal(renderRuleset(policy), `${JSON.stringify(createRuleset(policy), null, 2)}\n`);
  assert.deepEqual(
    createRuleset(policy).rules.at(-1).parameters.required_status_checks.map((check) => check.context),
    ["prompt-policy", "gymnasia/owner-authorization", "gymnasia/policy-promotion"],
  );
});

test("los workflows cumplen permisos, eventos e inmutabilidad", () => {
  assert.doesNotThrow(() => assertWorkflowPolicy());
  const ownerWorkflow = readFileSync(new URL("../../.github/workflows/owner-authorization.yml", import.meta.url), "utf8");
  const promptWorkflow = readFileSync(new URL("../../.github/workflows/prompt-policy.yml", import.meta.url), "utf8");
  assert.doesNotMatch(ownerWorkflow, /github\.event\.pull_request\.head/);
  assert.match(promptWorkflow, /Verify committed Production version/);
  assert.match(promptWorkflow, /check:production-version/);
  assert.match(promptWorkflow, /published-versions/);
});
