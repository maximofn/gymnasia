import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import fc from "fast-check";

import {
  PRODUCTION_GATES,
  evaluateArtifactCandidate,
  evaluateProductionVersionChange,
  evaluateSourceCandidate,
  extractCertificateDigest,
  AAB_R8_MAPPING_ENTRY,
  archiveListingHasR8Mapping,
  extractNotificationSoundsFromArchiveListing,
  extractNotificationSoundsFromCompiledResources,
  extractVerifiedNotificationSoundsFromAab,
  loadReleasePolicy,
  normalizeCertificateDigest,
  parseManifestXml,
  compareSemver,
  conventionalVersionBump,
  incrementSemver,
  isProductionBuildPath,
  latestSemver,
  productionGateLabels,
} from "./production-release.mjs";

const policy = loadReleasePolicy();
const commit = "a".repeat(40);
const permissionPolicy = JSON.parse(readFileSync(
  new URL("../android-permissions/policy.json", import.meta.url),
  "utf8",
));
const notificationSounds = ["ascending.wav", "beep.wav", "bell.wav", "buzzer.wav", "rest_finished.wav"];

function validRuleset() {
  return {
    id: 21080538,
    name: policy.rulesetName,
    enforcement: "active",
    target: "branch",
    bypass_actors: [],
    conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
    rules: [
      { type: "pull_request" },
      {
        type: "required_status_checks",
        parameters: {
          required_status_checks: policy.requiredStatusChecks.map((context) => ({ context })),
        },
      },
    ],
  };
}

function validEnvironment() {
  return {
    name: policy.environment,
    protection_rules: [{
      type: "required_reviewers",
      prevent_self_review: false,
      reviewers: [{ reviewer: { login: policy.owner } }],
    }],
    deployment_branch_policy: { protected_branches: true, custom_branch_policies: false },
  };
}

function validPlayEnvironment() {
  return {
    name: policy.playEnvironment,
    protection_rules: [],
    deployment_branch_policy: { protected_branches: true, custom_branch_policies: false },
  };
}

function sourceInput(overrides = {}) {
  return {
    policy,
    targets: [
      { profile: "production", artifactType: "aab" },
      { profile: "production-apk", artifactType: "apk" },
    ],
    ref: "refs/heads/main",
    headSha: commit,
    checkedOutSha: commit,
    originRepository: policy.repository,
    clean: true,
    reachableFromProduction: true,
    rulesets: [validRuleset()],
    productionEnvironment: validEnvironment(),
    playEnvironment: validPlayEnvironment(),
    pullRequest: {
      number: 122,
      state: "closed",
      merged_at: "2026-08-31T05:43:11Z",
      base: { ref: "main" },
      head: { sha: "b".repeat(40) },
    },
    statuses: [
      { context: "gymnasia/owner-authorization", state: "success" },
      { context: "gymnasia/policy-promotion", state: "success" },
    ],
    checkRuns: [{ name: "prompt-policy", conclusion: "success" }],
    ...overrides,
  };
}

test("la fuente válida exige main, controles remotos y ambos perfiles", () => {
  assert.deepEqual(evaluateSourceCandidate(sourceInput()).violations, []);
});

test("rechaza ramas, commits sucios/no alcanzables y perfiles cruzados", () => {
  const violations = evaluateSourceCandidate(sourceInput({
    ref: "refs/heads/feature",
    clean: false,
    reachableFromProduction: false,
    targets: [{ profile: "production", artifactType: "apk" }],
  })).violations;
  assert.deepEqual(
    new Set(violations.map((violation) => violation.code)),
    new Set(["targets", "ref", "dirty", "unreachable"]),
  );
});

test("rechaza que origin sea un fork aunque el commit parezca alcanzable", () => {
  const violations = evaluateSourceCandidate(sourceInput({
    originRepository: "attacker/gymnasia",
  })).violations;
  assert.ok(violations.some((violation) => violation.code === "origin"));
});

test("rechaza un commit sin PR o sin autorización sobre el SHA de la PR", () => {
  const withoutPr = evaluateSourceCandidate(sourceInput({ pullRequest: null })).violations;
  assert.ok(withoutPr.some((violation) => violation.code === "pull-request"));
  const withoutStatuses = evaluateSourceCandidate(sourceInput({ statuses: [], checkRuns: [] })).violations;
  assert.ok(withoutStatuses.some((violation) => violation.code === "authorization-status"));
  assert.ok(withoutStatuses.some((violation) => violation.code === "authorization-check"));
});

test("GitHub APK conserva las protecciones de Production sin retirar revisores de Play", () => {
  const playEnvironment = validPlayEnvironment();
  playEnvironment.protection_rules = [{ type: "required_reviewers", reviewers: [{ reviewer: { login: policy.owner } }] }];
  assert.ok(evaluateSourceCandidate(sourceInput({ playEnvironment })).violations
    .some(({ code }) => code === "play-environment-reviewer"));
  assert.deepEqual(evaluateSourceCandidate(sourceInput({ publicationTarget: "github-apk", playEnvironment })).violations, []);
  assert.ok(evaluateSourceCandidate(sourceInput({ publicationTarget: "unknown" })).violations
    .some(({ code }) => code === "publication-target"));
  assert.ok(evaluateSourceCandidate(sourceInput({ publicationTarget: "github-apk", productionEnvironment: null })).violations
    .some(({ code }) => code === "environment"));
});

test("rechaza cualquier deriva del ruleset o del environment", () => {
  const brokenRuleset = validRuleset();
  brokenRuleset.bypass_actors = [{ actor_id: 1 }];
  brokenRuleset.rules = brokenRuleset.rules.filter((rule) => rule.type !== "pull_request");
  brokenRuleset.rules.find((rule) => rule.type === "required_status_checks")
    .parameters.required_status_checks = [];
  const environment = validEnvironment();
  environment.deployment_branch_policy.protected_branches = false;
  environment.protection_rules[0].reviewers = [];
  const playEnvironment = validPlayEnvironment();
  playEnvironment.protection_rules = [{ type: "required_reviewers", reviewers: [{ reviewer: { login: "someone" } }] }];
  const codes = evaluateSourceCandidate(sourceInput({
    rulesets: [brokenRuleset],
    productionEnvironment: environment,
    playEnvironment,
  })).violations.map((violation) => violation.code);
  for (const code of [
    "ruleset-bypass",
    "ruleset-pr",
    "ruleset-check",
    "environment-reviewer",
    "environment-branch",
    "play-environment-reviewer",
  ]) {
    assert.ok(codes.includes(code), code);
  }
});

test("propiedad: ningún ref distinto de main resulta publicable", () => {
  fc.assert(fc.property(
    fc.stringMatching(/^[a-z][a-z0-9/-]{0,40}$/).filter((branch) => branch !== "main"),
    (branch) => {
      const result = evaluateSourceCandidate(sourceInput({ ref: `refs/heads/${branch}` }));
      assert.ok(result.violations.some((violation) => violation.code === "ref"));
    },
  ));
});

test("la lista canónica incluye los gates críticos y los dos E2E", () => {
  const commands = PRODUCTION_GATES.map(([command, args, environment = {}]) => [
    ...Object.entries(environment).map(([key, value]) => `${key}=${value}`),
    command,
    ...args,
  ].join(" "));
  for (const required of [
    "npm run check:prompt-policy",
    "npm run check:health-safety",
    "npm run check:android-permissions",
    "npm run check:android-native-config",
    "npm test",
    "npm --workspace apps/mobile exec tsc --noEmit",
    "APP_ENV=production npm --workspace apps/mobile exec -- expo export --platform android --dev",
    "npm run test:agent:e2e",
    "npm run test:train:e2e",
  ]) {
    assert.ok(commands.includes(required), required);
  }
});

test("la política fija un certificado SHA-256 y solo los dos perfiles Production", () => {
  assert.deepEqual(Object.keys(policy.profiles).sort(), ["production", "production-apk"]);
  assert.match(normalizeCertificateDigest(policy.android.uploadCertificateSha256), /^[A-F0-9]{64}$/);
});

test("calcula la versión desde el máximo entre app y releases publicados", () => {
  const result = evaluateProductionVersionChange({
    baseVersion: "1.31.1",
    latestPublishedVersion: "1.31.2",
    headVersion: "1.31.3",
    changedFiles: ["apps/mobile/App.tsx"],
    subjects: ["fix(release): persist transaction"],
  });
  assert.equal(result.baseline, "1.31.2");
  assert.equal(result.expectedVersion, "1.31.3");
  assert.deepEqual(result.violations, []);
});

test("clasifica conventional commits y excluye rutas que no generan binario", () => {
  assert.equal(conventionalVersionBump(["docs: explain", "feat(mobile): add flow"]), "minor");
  assert.equal(conventionalVersionBump(["feat!: replace format"]), "major");
  assert.equal(incrementSemver("1.2.3", "patch"), "1.2.4");
  assert.equal(compareSemver("2.0.0", "1.99.99") > 0, true);
  assert.equal(latestSemver(["v1.2.3", "garbage", "1.4.0"]), "1.4.0");
  assert.equal(isProductionBuildPath("apps/mobile/App.tsx"), true);
  assert.equal(isProductionBuildPath("apps/mobile/public/privacy/index.html"), false);
  assert.equal(isProductionBuildPath("apps/mobile/foo.test.ts"), false);
});

test("propiedad: cualquier versión distinta de la esperada se rechaza", () => {
  fc.assert(fc.property(
    fc.integer({ min: 0, max: 1000 }),
    (patch) => {
      const expected = `4.2.${patch + 1}`;
      const wrong = `4.2.${patch + 2}`;
      const result = evaluateProductionVersionChange({
        baseVersion: `4.2.${patch}`,
        latestPublishedVersion: `4.2.${patch}`,
        headVersion: wrong,
        changedFiles: ["apps/mobile/App.tsx"],
        subjects: ["fix(mobile): regression"],
      });
      assert.equal(result.expectedVersion, expected);
      assert.ok(result.violations.some((violation) => violation.code === "production-version"));
    },
  ));
});

const validManifest = {
  packageName: policy.android.packageName,
  versionCode: "17",
  versionName: "1.29.0",
  minSdk: policy.android.minSdk,
  targetSdk: policy.android.targetSdk,
  permissions: [...permissionPolicy.expectedArtifactPermissions],
};
const validSnapshot = {
  schemaVersion: 2,
  environment: "production",
  channel: "Production",
  candidate: "policy-v2026.08.3-ba9dc95f307b",
  sha256: "b".repeat(64),
  bundleSha256: "c".repeat(64),
  runtimePolicySha256: "d".repeat(64),
  sequence: 3,
};
const validAppConfig = {
  version: validManifest.versionName,
  android: { package: policy.android.packageName },
  extra: {
    environment: "production",
    channel: "Production",
    providerMode: "byok",
    policyCandidate: validSnapshot.candidate,
    policySha256: validSnapshot.sha256,
  },
};
const validSourceEvidence = {
  schemaVersion: 2,
  kind: "ProductionSourceEvidenceV2",
  result: "passed",
  commit,
  ref: "refs/heads/main",
  targets: [
    { profile: "production", artifactType: "aab" },
    { profile: "production-apk", artifactType: "apk" },
  ],
  appVersion: validManifest.versionName,
  source: {
    clean: true,
    cleanAfterGates: true,
    reachableFromProduction: true,
    originRepository: policy.repository,
  },
  remoteControls: {
    rulesetName: policy.rulesetName,
    rulesetEnforcement: "active",
    bypassActors: [],
    environments: {
      production: { name: policy.environment, protectedBranchesOnly: true },
      playInternal: { name: policy.playEnvironment, protectedBranchesOnly: true, reviewerCount: 0 },
    },
    ownerReviewer: policy.owner,
    pullRequest: { headSha: "b".repeat(40) },
    requiredStatuses: policy.requiredStatusChecks.map((context) => ({ context, result: true })),
  },
  gates: productionGateLabels().map((command) => ({
    command,
    result: "passed",
    exitCode: 0,
  })),
};

function artifactInput(overrides = {}) {
  return {
    policy,
    kind: "aab",
    profile: "production",
    sourceEvidence: validSourceEvidence,
    manifest: validManifest,
    appConfig: validAppConfig,
    snapshot: validSnapshot,
    certificateSha256: policy.android.uploadCertificateSha256,
    archiveListing: [
      "BUNDLE-METADATA/ base/manifest/AndroidManifest.xml",
      `  1024  2026-12-08 10:00   ${AAB_R8_MAPPING_ENTRY}`,
      ...notificationSounds.map((sound) => `base/res/raw/${sound}`),
    ].join("\n"),
    size: policy.artifacts.aab.minBytes,
    sha256: "e".repeat(64),
    httpMimeType: "application/zip",
    detectedMimeType: "application/zip",
    publishedFilename: "gymnasia.aab",
    nativeLibraries: [
      { path: "base/lib/arm64-v8a/libhermes.so", abi: "arm64-v8a", minLoadAlignment: 16384, problems: [] },
    ],
    ...overrides,
  };
}

test("la evidencia APK de GitHub admite revisores de Play, pero nunca un destino desconocido", () => {
  const sourceEvidence = structuredClone(validSourceEvidence);
  sourceEvidence.remoteControls.environments.playInternal.reviewerCount = 1;
  assert.ok(evaluateArtifactCandidate(artifactInput({ sourceEvidence })).violations
    .some(({ code }) => code === "source-contract"));
  sourceEvidence.publicationTarget = "github-apk";
  assert.deepEqual(evaluateArtifactCandidate(artifactInput({ sourceEvidence })).violations, []);
  sourceEvidence.publicationTarget = "unknown";
  assert.ok(evaluateArtifactCandidate(artifactInput({ sourceEvidence })).violations
    .some(({ code }) => code === "source-contract"));
});

test("acepta un AAB de Production con fuente, snapshot y firma coherentes", () => {
  assert.deepEqual(evaluateArtifactCandidate(artifactInput()).violations, []);
});

test("rechaza un AAB compilado sin el mapeo de R8, pero no lo exige al APK", () => {
  const withoutMapping = [
    "BUNDLE-METADATA/ base/manifest/AndroidManifest.xml",
    ...notificationSounds.map((sound) => `base/res/raw/${sound}`),
  ].join("\n");
  const violations = evaluateArtifactCandidate(artifactInput({ archiveListing: withoutMapping })).violations;
  assert.deepEqual(violations.map(({ code }) => code), ["aab-r8-mapping"]);

  // Un nombre parecido o en otra carpeta no cuenta como mapeo.
  for (const impostor of [
    `BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map.bak`,
    `base/${AAB_R8_MAPPING_ENTRY}`,
  ]) {
    assert.equal(archiveListingHasR8Mapping(`${withoutMapping}\n  10  2026-12-08 10:00   ${impostor}`), false, impostor);
  }
  assert.equal(archiveListingHasR8Mapping(`${withoutMapping}\n  10  2026-12-08 10:00   ${AAB_R8_MAPPING_ENTRY}`), true);
});

test("rechaza AAB vacío, permiso prohibido, snapshot ausente y firma distinta", () => {
  const violations = evaluateArtifactCandidate(artifactInput({
    size: 0,
    manifest: { ...validManifest, permissions: ["USE_EXACT_ALARM"] },
    snapshot: { ...validSnapshot, schemaVersion: 1 },
    certificateSha256: "00".repeat(32),
  })).violations;
  for (const code of ["artifact-empty", "snapshot", "permission", "certificate"]) {
    assert.ok(violations.some((violation) => violation.code === code), code);
  }
});

test("rechaza cualquier deriva en permisos o sonidos empaquetados", () => {
  const violations = evaluateArtifactCandidate(artifactInput({
    manifest: {
      ...validManifest,
      permissions: validManifest.permissions.filter((permission) => permission !== "CAMERA"),
    },
    archiveListing: [
      "BUNDLE-METADATA/ base/manifest/AndroidManifest.xml",
      ...notificationSounds.slice(1).map((sound) => `base/res/raw/${sound}`),
      "base/res/raw/unexpected.wav",
    ].join("\n"),
  })).violations;
  assert.ok(violations.some(({ code }) => code === "artifact-permissions"));
  assert.ok(violations.some(({ code }) => code === "artifact-notification-sounds"));
});

test("extrae los sonidos nativos tanto de APK como de AAB", () => {
  assert.deepEqual(
    extractNotificationSoundsFromArchiveListing("res/raw/beep.wav\nbase/res/raw/bell.wav\nassets/ignored.wav"),
    ["beep.wav", "bell.wav"],
  );
});

test("acepta las copias assets_ del AAB solo cuando son idénticas a los sonidos aprobados", () => {
  const listing = notificationSounds.flatMap((sound) => [
    `base/res/raw/${sound}`,
    `base/res/raw/assets_${sound}`,
  ]).join("\n");
  const contents = new Map(notificationSounds.flatMap((sound) => {
    const bytes = Buffer.from(`sound:${sound}`);
    return [
      [`base/res/raw/${sound}`, bytes],
      [`base/res/raw/assets_${sound}`, Buffer.from(bytes)],
    ];
  }));
  assert.deepEqual(
    extractVerifiedNotificationSoundsFromAab(listing, (path) => contents.get(path)),
    notificationSounds,
  );
  contents.set("base/res/raw/assets_beep.wav", Buffer.from("different"));
  assert.deepEqual(
    extractVerifiedNotificationSoundsFromAab(listing, (path) => contents.get(path)),
    [...notificationSounds, "assets_beep.wav"].sort(),
  );
});

test("un sonido assets_ sin original o un sonido nuevo sigue siendo inesperado", () => {
  const listing = "base/res/raw/assets_beep.wav\nbase/res/raw/unexpected.wav";
  assert.deepEqual(
    extractVerifiedNotificationSoundsFromAab(listing, () => {
      throw new Error("No debe leer archivos sin pareja aprobada.");
    }),
    ["assets_beep.wav", "unexpected.wav"],
  );
});

test("extrae los sonidos del APK por su nombre lógico aunque sus ficheros estén ofuscados", () => {
  const resourceTable = `Package Groups (1)
    resource 0x7f120000 raw/ascending
      () (file) res/7M.wav
    resource 0x7f120001 raw/assets_ascending
      () (file) res/nC.wav
    resource 0x7f120006 raw/beep
      () (file) res/KH.wav
    resource 0x7f120007 raw/bell
      () (file) res/CE.wav
    resource 0x7f120008 raw/buzzer
      () (file) res/Rj.wav
    resource 0x7f120009 raw/firebase_common_keep
      () (file) res/qF.xml
    resource 0x7f12001e raw/rest_finished
      () (file) res/jp.wav`;
  assert.deepEqual(
    extractNotificationSoundsFromArchiveListing("res/7M.wav\nres/83.wav\nres/CE.wav\nres/KH.wav\nres/Rj.wav"),
    [],
  );
  assert.deepEqual(
    extractNotificationSoundsFromCompiledResources(resourceTable, notificationSounds),
    notificationSounds,
  );
  assert.deepEqual(
    extractNotificationSoundsFromCompiledResources(resourceTable, ["firebase_common_keep.wav"]),
    [],
  );
});

test("acepta un APK cuyos nombres físicos están ofuscados si conserva los recursos lógicos", () => {
  const result = evaluateArtifactCandidate(artifactInput({
    kind: "apk",
    profile: "production-apk",
    archiveListing: "AndroidManifest.xml\nres/7M.wav\nres/83.wav\nres/CE.wav\nres/KH.wav\nres/Rj.wav",
    notificationSounds,
    size: policy.artifacts.apk.minBytes,
    httpMimeType: "application/vnd.android.package-archive",
    detectedMimeType: "application/vnd.android.package-archive",
    publishedFilename: policy.artifacts.apk.publishedFilename,
  }));
  assert.deepEqual(result.violations, []);
});

test("propiedad: cualquier permiso fusionado no aprobado invalida el artefacto", () => {
  fc.assert(fc.property(
    fc.stringMatching(/^[A-Z][A-Z0-9_]{0,40}$/)
      .filter((permission) => !validManifest.permissions.includes(permission)),
    (permission) => {
      const violations = evaluateArtifactCandidate(artifactInput({
        manifest: {
          ...validManifest,
          permissions: [...validManifest.permissions, permission],
        },
      })).violations;
      assert.ok(violations.some(({ code }) => code === "artifact-permissions"));
    },
  ));
});

test("rechaza límites, MIME, nombre publicado y versión fuente incoherentes", () => {
  const violations = evaluateArtifactCandidate(artifactInput({
    size: policy.artifacts.aab.minBytes - 1,
    httpMimeType: "text/html",
    detectedMimeType: "text/plain",
    publishedFilename: "gymnasia.apk",
    sourceEvidence: { ...validSourceEvidence, appVersion: "9.9.9" },
  })).violations;
  for (const code of [
    "artifact-size",
    "http-mime",
    "detected-mime",
    "published-filename",
    "source-version-drift",
  ]) {
    assert.ok(violations.some((violation) => violation.code === code), code);
  }
});

test("rechaza evidencia fuente incompleta aunque declare passed", () => {
  const sourceEvidence = {
    ...validSourceEvidence,
    gates: validSourceEvidence.gates.slice(0, -1),
  };
  const violations = evaluateArtifactCandidate(artifactInput({ sourceEvidence })).violations;
  assert.ok(violations.some((violation) => violation.code === "source-contract"));
});

test("rechaza que un AAB se presente como APK", () => {
  const violations = evaluateArtifactCandidate(artifactInput({
    kind: "apk",
    profile: "production-apk",
  })).violations;
  assert.ok(violations.some((violation) => violation.code === "archive-kind"));
});

test("parsea manifest y huellas de las herramientas Android", () => {
  const manifest = parseManifestXml(`<manifest package="com.maximofn.gymnasia" android:versionCode="17" android:versionName="1.29.0">
    <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36"/>
    <uses-permission android:name="android.permission.CAMERA"/>
  </manifest>`);
  assert.deepEqual(manifest, {
    packageName: "com.maximofn.gymnasia",
    versionCode: "17",
    versionName: "1.29.0",
    minSdk: 24,
    targetSdk: 36,
    permissions: ["CAMERA"],
  });
  assert.equal(extractCertificateDigest("Signer #1 certificate SHA-256 digest: AABB"), "AABB");
  assert.equal(extractCertificateDigest("SHA256: AA:BB"), "AA:BB");
  assert.equal(normalizeCertificateDigest("aa:bb"), "AABB");
});

test("la evaluación del artefacto rechaza librerías nativas incompatibles con 16 KB", () => {
  const misaligned = evaluateArtifactCandidate(artifactInput({
    nativeLibraries: [{
      path: "base/lib/arm64-v8a/libold.so",
      abi: "arm64-v8a",
      minLoadAlignment: 4096,
      problems: ["segmento LOAD alineado a 4096 bytes"],
    }],
  })).violations;
  assert.ok(misaligned.some(({ code, message }) => code === "native-alignment" && message.includes("libold.so")));
  for (const nativeLibraries of [[], undefined]) {
    assert.ok(evaluateArtifactCandidate(artifactInput({ nativeLibraries })).violations
      .some(({ code }) => code === "native-alignment-missing"));
  }
});
