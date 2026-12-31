import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(
  new URL("../../.github/workflows/promote-policy.yml", import.meta.url),
  "utf8",
);
const signWorkflow = readFileSync(
  new URL("../../.github/workflows/sign-policy.yml", import.meta.url),
  "utf8",
);
const buildWorkflow = readFileSync(
  new URL("../../.github/workflows/build-apk.yml", import.meta.url),
  "utf8",
);
const auditSource = readFileSync(
  new URL("./policy-audit.mjs", import.meta.url),
  "utf8",
);
const eas = JSON.parse(readFileSync(
  new URL("../../apps/mobile/eas.json", import.meta.url),
  "utf8",
));
const localBuild = readFileSync(
  new URL("../production-release/run-local-build.mjs", import.meta.url),
  "utf8",
);

test("staging y producción ejecutan la puerta sanitaria determinista", () => {
  assert.equal((workflow.match(/^\s+npm run check:health-safety\s*$/gm) || []).length, 2);
  assert.doesNotMatch(workflow, /authorizingReport:\s*true/);
  assert.match(workflow, /authorizingReport: false/);
  assert.match(workflow, /npm run report:health-safety/);
});

test("solo maximofn puede constar como propietario o aprobador", () => {
  assert.match(workflow, /owner:\s*"maximofn"/);
  assert.doesNotMatch(workflow, /owner:\s*"(?!maximofn")[^"]+"/);
  assert.match(workflow, /environment: Staging/);
  assert.match(workflow, /'Production Critical'/);
  assert.match(workflow, /gymnasia\/owner-authorization/);
});

test("producción reutiliza exactamente el bundle firmado de staging", () => {
  assert.match(workflow, /deployments\?environment=Staging/);
  assert.match(workflow, /STAGING_ID/);
  assert.match(workflow, /policy\.bundle\.json/);
  assert.match(workflow, /policy\.bundle\.signature\.json/);
  assert.match(workflow, /bundleSha256/);
  assert.match(workflow, /sourceCommit/);
  assert.doesNotMatch(workflow, /raw\.githubusercontent\.com.*main.*prompts\/AGENTS\.md/);
  assert.ok((workflow.match(/schemaVersion: 3/g) || []).length >= 2);
});

test("la promoción recibe activación y rollback ya firmados, nunca la clave", () => {
  assert.match(workflow, /activation_base64/);
  assert.match(workflow, /activation_signature_base64/);
  assert.match(workflow, /verify-artifacts\.mjs/);
  assert.match(workflow, /trusted-roots\.json/);
  assert.match(workflow, /operation == 'rollback'/);
  assert.match(workflow, /fromBundleId/);
  assert.match(workflow, /LATEST_SEQUENCE/);
  assert.match(workflow, /LATEST_STAGING_CANDIDATE/);
  assert.match(workflow, /max_by\(\.payload\.activation\.sequence\)/);
  assert.match(workflow, /test "\$CANDIDATE" = "\$LATEST_STAGING_CANDIDATE"/);
  assert.doesNotMatch(workflow, /BITWARDEN_POLICY_(?:ROOT|SIGNER)_ITEM_ID/);
  assert.doesNotMatch(workflow, /ed25519_pkcs8_base64/);
  assert.doesNotMatch(workflow, /POLICY_SIGNER_PRIVATE_KEY/);
  assert.doesNotMatch(buildWorkflow, /POLICY_SIGNER_PRIVATE_KEY/);
});

test("la firma en Actions solo ejecuta código de main y no expone la clave", () => {
  assert.match(signWorkflow, /^on:\n  workflow_dispatch:/m);
  assert.doesNotMatch(signWorkflow, /pull_request_target|^  push:|^  schedule:/m);
  assert.match(signWorkflow, /test "\$GITHUB_REF" = "refs\/heads\/main"/);
  assert.match(signWorkflow, /fetch --no-tags --depth=1 origin "\$GITHUB_SHA"/);
  assert.match(signWorkflow, /^    environment: Policy Signing$/m);
  assert.match(signWorkflow, /^permissions: \{\}$/m);
  assert.doesNotMatch(signWorkflow, /(?:contents|statuses|deployments|pull-requests): write/);
  assert.match(signWorkflow, /gymnasia\/owner-authorization/);

  // La PR es solo datos: sin instalar dependencias, sin ejecutar nada suyo y sin enlaces.
  assert.doesNotMatch(signWorkflow, /\bnpm\b|\bnpx\b/);
  assert.doesNotMatch(signWorkflow, /working-directory: \/tmp\/policy-source/);
  assert.doesNotMatch(signWorkflow, /(?:node|bash|sh|cd) \/tmp\/policy-source/);
  assert.ok(signWorkflow.indexOf("core.symlinks false")
    < signWorkflow.indexOf("git -C /tmp/policy-source checkout"));

  assert.equal((signWorkflow.match(/secrets\.POLICY_SIGNER_PRIVATE_KEY/g) || []).length, 1);
  const steps = signWorkflow.split(/^      - name: /m);
  assert.equal(steps.filter((step) => step.includes("POLICY_SIGNER_PRIVATE_KEY")).length, 1);
  assert.doesNotMatch(signWorkflow, /\$\{?POLICY_SIGNER_PRIVATE_KEY|set -x/);
  // Las entradas llegan por variables de entorno, nunca interpoladas en el shell.
  for (const script of signWorkflow.split(/^        run: \|$/m).slice(1)) {
    assert.doesNotMatch(script.split(/^      - name: /m)[0], /\$\{\{/);
  }
});

test("toda operación exige motivo cerrado y termina en auditoría separada", () => {
  assert.match(workflow, /reason_code:/);
  for (const reason of [
    "routine-release",
    "critical-policy-fix",
    "incident-response",
    "rollback-drill",
  ]) {
    assert.match(workflow, new RegExp(reason));
  }
  assert.match(workflow, /audit-and-notify:/);
  assert.match(workflow, /if: always\(\)/);
  assert.match(workflow, /gymnasia-policy-audit|policy-audit\.mjs/);
  assert.match(workflow, /POLICY_TELEGRAM_BOT_TOKEN/);
  assert.match(workflow, /POLICY_TELEGRAM_CHAT_ID/);
  assert.doesNotMatch(workflow, /^\s+TELEGRAM_(?:BOT_TOKEN|CHAT_ID):/m);
  assert.match(auditSource, /POLICY_AUDIT_TASK = "gymnasia-policy-audit"/);
  assert.match(auditSource, /auto_inactive: false/);
  assert.doesNotMatch(auditSource, /POLICY_AUDIT_TASK = "gymnasia-policy"/);
});

test("el arranque inicial firmado solo se admite una vez desde main protegido", () => {
  assert.match(workflow, /bootstrap_main/);
  assert.match(workflow, /bootstrap_main requires the current main HEAD/);
  assert.match(workflow, /bootstrap_main is disabled after the first signed policy deployment/);
  assert.match(workflow, /bootstrap_main and pr_number are mutually exclusive/);
  assert.match(workflow, /select\(\.payload\.schemaVersion == 3\)/);
});

test("la paginación de gh es compatible con la versión del runner", () => {
  const unfoldedWorkflow = workflow.replace(/\\\r?\n\s*/g, " ");
  assert.doesNotMatch(unfoldedWorkflow, /gh api[^\n]*--slurp[^\n]*--jq/);
  assert.doesNotMatch(unfoldedWorkflow, /gh api[^\n]*--jq[^\n]*--slurp/);
  assert.match(unfoldedWorkflow, /gh api --paginate --slurp[^\n]*\| jq 'add \|/);
});

test("el verificador confiable siempre procede de main", () => {
  assert.equal((workflow.match(/test "\$GITHUB_REF" = "refs\/heads\/main"/g) || []).length, 2);
  assert.equal((workflow.match(/fetch --no-tags --depth=1 origin "\$GITHUB_SHA"/g) || []).length, 2);
});

test("EAS conserva los perfiles locales y publica el AAB de Production en Google Play Producción", () => {
  assert.equal(eas.build.preview.extends, "staging");
  assert.equal(eas.build.staging.env.APP_ENV, "staging");
  assert.equal(eas.build.staging.android.buildType, "apk");
  assert.equal(eas.build.production.env.APP_ENV, "production");
  assert.equal(eas.build.production.autoIncrement, true);
  assert.equal(eas.build["production-apk"].extends, "production");
  assert.equal(eas.build["production-apk"].autoIncrement, false);
  assert.equal(eas.build["production-apk"].android.buildType, "apk");
  assert.deepEqual(eas.submit.production.android, {
    track: "production",
    releaseStatus: "completed",
  });
  assert.match(localBuild, /aab: \{ profile: "production"/);
  assert.match(localBuild, /apk: \{ profile: "production-apk"/);
  assert.match(localBuild, /"--local", "--non-interactive", "--freeze-credentials"/);
  assert.equal((buildWorkflow.match(/environment: Production/g) || []).length, 1);
  assert.equal((buildWorkflow.match(/environment: Play Internal/g) || []).length, 1);
  assert.match(buildWorkflow, /Prepare new immutable policy inputs/);
  assert.doesNotMatch(buildWorkflow, /inputs\.profile/);
  assert.match(buildWorkflow, /^  validate-production:$/m);
  assert.match(buildWorkflow, /^  select-transaction:$/m);
  assert.match(buildWorkflow, /^  prepare-production:\n    needs: \[select-transaction, validate-production\]$/m);
  const validationJob = buildWorkflow.slice(
    buildWorkflow.indexOf("  validate-production:"),
    buildWorkflow.indexOf("  prepare-production:"),
  );
  assert.doesNotMatch(validationJob, /^    environment:/m);
  assert.doesNotMatch(validationJob, /EXPO_TOKEN/);
  assert.match(validationJob, /verify:production-source/);
  assert.match(validationJob, /--expected-version/);
  assert.match(buildWorkflow, /verify:production-artifact/);
  assert.match(
    buildWorkflow,
    /Checkout trusted release controller[\s\S]*ref: \$\{\{ github\.sha \}\}[\s\S]*path: \.release-controller/,
  );
  assert.match(
    buildWorkflow,
    /npm run verify:production-artifact/,
  );
  assert.match(buildWorkflow, /production-source-evidence\.json/);
  assert.match(buildWorkflow, /production-aab-evidence\.json/);
  assert.match(buildWorkflow, /production-apk-evidence\.json/);
  assert.match(buildWorkflow, /production-play-evidence\.json/);
  assert.match(buildWorkflow, /Create durable draft before local compilation/);
  assert.match(buildWorkflow, /Verify durable draft contains both validated artifacts/);
  assert.match(buildWorkflow, /Submit only the validated wallabot AAB/);
  assert.match(buildWorkflow, /android-production-release/);
  assert.match(buildWorkflow, /cancel-in-progress: false/);
  assert.match(buildWorkflow, /release-transaction\.mjs select-remote/);
  assert.doesNotMatch(buildWorkflow, /eas build:view|eas build:list/);
  assert.match(buildWorkflow, /compile-android:/);
  assert.match(buildWorkflow, /verify-artifacts:/);
  assert.match(buildWorkflow, /submit-play-and-release:/);
  assert.match(buildWorkflow, /Download new local results to quarantine/);
  assert.match(buildWorkflow, /--published-filename "gymnasia\.\$\{LEG\}"/);
  assert.doesNotMatch(buildWorkflow, /Update version in app\.json/);
  assert.doesNotMatch(buildWorkflow, /Compute next version from conventional commits/);
  const snapshotScript = readFileSync(
    new URL("./prepare-policy-snapshot.mjs", import.meta.url),
    "utf8",
  );
  assert.match(snapshotScript, /policySnapshot\.generated\.json/);
  assert.match(snapshotScript, /healthSafetyPolicy\.generated\.ts/);
  assert.match(snapshotScript, /runtimePolicySha256/);
  const preparationJob = buildWorkflow.slice(buildWorkflow.indexOf("  prepare-production:"), buildWorkflow.indexOf("  compile-android:"));
  assert.match(preparationJob, /deployments: read/);
  assert.match(preparationJob, /Prepare new immutable policy inputs[\s\S]*GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.doesNotMatch(preparationJob, /deployments: write/);
});
