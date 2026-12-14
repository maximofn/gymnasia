import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nativeAlignmentViolations } from "./native-alignment.mjs";

const here = dirname(fileURLToPath(import.meta.url));

export const repositoryRoot = resolve(here, "..", "..");
export const releasePolicyPath = join(here, "policy.json");

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const GIT_COMMIT_PATTERN = /^[a-f0-9]{40}$/;
const POLICY_CANDIDATE_PATTERN = /^policy-v\d{4}\.\d{2}\.\d+-[a-f0-9]{12}$/;
const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export const PRODUCTION_BUILD_PATHS = Object.freeze({
  root: "apps/mobile/",
  excludedDirectories: ["apps/mobile/scripts/", "apps/mobile/public/"],
  excludedPatterns: [/\.md$/i, /\.test\.tsx?$/i],
});

export const PRODUCTION_GATES = Object.freeze([
  ["npm", ["run", "check:prompt-policy"]],
  ["npm", ["run", "test:prompt-policy"]],
  ["npm", ["run", "check:android-permissions"]],
  ["npm", ["run", "test:android-permissions"]],
  ["npm", ["run", "check:android-native-config"]],
  ["npm", ["run", "test:android-native-config"]],
  ["npm", ["run", "check:health-safety"]],
  ["npm", ["run", "test:health-safety"]],
  ["npm", ["run", "check:data-inventory"]],
  ["npm", ["run", "test:data-inventory"]],
  ["npm", ["run", "check:legal"]],
  ["npm", ["run", "test:legal"]],
  ["npm", ["run", "check:chat-prompt"]],
  ["npm", ["test"]],
  ["npm", ["run", "test:openwiki"]],
  ["npm", ["run", "test:production-release"]],
  ["npm", ["--workspace", "apps/mobile", "exec", "tsc", "--noEmit"]],
  [
    "npm",
    ["--workspace", "apps/mobile", "exec", "--", "expo", "export", "--platform", "android", "--dev"],
    { APP_ENV: "production" },
  ],
  ["npm", ["run", "test:agent:e2e"]],
  ["npm", ["run", "test:train:e2e"]],
]);

export function loadReleasePolicy(path = releasePolicyPath) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function normalizeCertificateDigest(value) {
  return String(value ?? "")
    .replaceAll(":", "")
    .trim()
    .toUpperCase();
}

export function commandLabel(command, args, environment = {}) {
  return [
    ...Object.entries(environment).map(([key, value]) => `${key}=${value}`),
    command,
    ...args,
  ].join(" ");
}

export function productionGateLabels() {
  return PRODUCTION_GATES.map(([command, args, environment = {}]) =>
    commandLabel(command, args, environment));
}

export function parseSemver(value) {
  const match = String(value ?? "").match(SEMVER_PATTERN);
  if (!match) throw new Error(`Versión semántica inválida: ${value || "(vacía)"}.`);
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function compareSemver(left, right) {
  const a = parseSemver(left);
  const b = parseSemver(right);
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

export function latestSemver(values, fallback = "0.0.0") {
  return values
    .map((value) => String(value).replace(/^v/, ""))
    .filter((value) => SEMVER_PATTERN.test(value))
    .reduce((latest, value) => compareSemver(value, latest) > 0 ? value : latest, fallback);
}

export function conventionalVersionBump(subjects) {
  let bump = "patch";
  for (const subject of subjects) {
    if (/BREAKING[ -]CHANGE/i.test(subject) || /^[a-z]+(?:\([^)]*\))?!:/i.test(subject)) {
      return "major";
    }
    if (/^feat(?:\([^)]*\))?:/i.test(subject)) bump = "minor";
  }
  return bump;
}

export function incrementSemver(version, bump) {
  const parsed = parseSemver(version);
  if (bump === "major") return `${parsed.major + 1}.0.0`;
  if (bump === "minor") return `${parsed.major}.${parsed.minor + 1}.0`;
  if (bump === "patch") return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
  throw new Error(`Incremento semántico inválido: ${bump}.`);
}

export function isProductionBuildPath(path) {
  const normalized = String(path ?? "").replaceAll("\\", "/");
  return normalized.startsWith(PRODUCTION_BUILD_PATHS.root)
    && !PRODUCTION_BUILD_PATHS.excludedDirectories.some((directory) => normalized.startsWith(directory))
    && !PRODUCTION_BUILD_PATHS.excludedPatterns.some((pattern) => pattern.test(normalized));
}

export function evaluateProductionVersionChange({
  baseVersion,
  latestPublishedVersion,
  headVersion,
  changedFiles,
  subjects,
}) {
  const productionFiles = changedFiles.filter(isProductionBuildPath);
  if (productionFiles.length === 0) {
    return { applies: false, productionFiles, violations: [] };
  }
  const baseline = latestSemver([baseVersion, latestPublishedVersion]);
  const bump = conventionalVersionBump(subjects);
  const expectedVersion = incrementSemver(baseline, bump);
  const violations = [];
  if (headVersion !== expectedVersion) {
    violations.push({
      code: "production-version",
      message: `apps/mobile/app.json debe declarar ${expectedVersion}; declara ${headVersion || "(vacío)"}.`,
    });
  }
  return {
    applies: true,
    productionFiles,
    baseline,
    bump,
    expectedVersion,
    violations,
  };
}

function activeRulesetDetails(rulesets, expectedName) {
  return rulesets.find((ruleset) =>
    ruleset?.name === expectedName
    && ruleset?.enforcement === "active"
    && ruleset?.target === "branch");
}

export function evaluateSourceCandidate({
  policy,
  targets,
  ref,
  headSha,
  checkedOutSha,
  originRepository,
  clean,
  reachableFromProduction,
  rulesets,
  productionEnvironment,
  playEnvironment,
  pullRequest,
  statuses,
  checkRuns,
  publicationTarget = "play",
}) {
  const violations = [];
  if (!["play", "github-apk"].includes(publicationTarget)) {
    violations.push({ code: "publication-target", message: "Destino de publicación desconocido." });
  }
  const expectedTargets = Object.entries(policy.profiles ?? {})
    .map(([profile, artifactType]) => ({ profile, artifactType }))
    .sort((left, right) => left.profile.localeCompare(right.profile));
  const receivedTargets = (targets ?? [])
    .map(({ profile, artifactType }) => ({ profile, artifactType }))
    .sort((left, right) => left.profile.localeCompare(right.profile));
  if (JSON.stringify(receivedTargets) !== JSON.stringify(expectedTargets)) {
    violations.push({
      code: "targets",
      message: "La fuente debe autorizar conjuntamente production/aab y production-apk/apk.",
    });
  }

  const expectedRef = `refs/heads/${policy.productionBranch}`;
  if (ref && ref !== expectedRef) {
    violations.push({ code: "ref", message: `Production solo admite ${expectedRef}; recibido ${ref}.` });
  }
  if (!clean) violations.push({ code: "dirty", message: "El checkout contiene cambios sin confirmar." });
  if (!reachableFromProduction) {
    violations.push({
      code: "unreachable",
      message: `El commit no es alcanzable desde origin/${policy.productionBranch}.`,
    });
  }
  if (!GIT_COMMIT_PATTERN.test(String(checkedOutSha ?? ""))) {
    violations.push({ code: "checkout-sha", message: "No se pudo resolver el SHA exacto del checkout." });
  }
  if (headSha && headSha !== checkedOutSha) {
    violations.push({ code: "sha", message: "El SHA esperado no coincide con el checkout validado." });
  }
  if (originRepository !== policy.repository) {
    violations.push({
      code: "origin",
      message: `origin debe apuntar a ${policy.repository}; recibido ${originRepository || "(desconocido)"}.`,
    });
  }

  const ruleset = activeRulesetDetails(rulesets, policy.rulesetName);
  if (!ruleset) {
    violations.push({ code: "ruleset", message: `No está activo el ruleset ${policy.rulesetName}.` });
  } else {
    if ((ruleset.bypass_actors ?? []).length > 0) {
      violations.push({ code: "ruleset-bypass", message: "El ruleset de Production contiene actores de bypass." });
    }
    const includesDefault = ruleset.conditions?.ref_name?.include?.includes("~DEFAULT_BRANCH");
    if (!includesDefault) {
      violations.push({ code: "ruleset-branch", message: "El ruleset no protege la rama por defecto." });
    }
    if (!ruleset.rules?.some((rule) => rule.type === "pull_request")) {
      violations.push({ code: "ruleset-pr", message: "El ruleset no exige pull request." });
    }
    const requiredRule = ruleset.rules?.find((rule) => rule.type === "required_status_checks");
    const contexts = new Set(
      requiredRule?.parameters?.required_status_checks?.map((check) => check.context) ?? [],
    );
    for (const context of policy.requiredStatusChecks) {
      if (!contexts.has(context)) {
        violations.push({ code: "ruleset-check", message: `El ruleset no exige ${context}.` });
      }
    }
  }

  if (productionEnvironment?.name !== policy.environment) {
    violations.push({ code: "environment", message: `No existe el environment ${policy.environment}.` });
  } else {
    const reviewerRules = productionEnvironment.protection_rules
      ?.filter((rule) => rule.type === "required_reviewers") ?? [];
    const reviewers = reviewerRules.flatMap((rule) => rule.reviewers ?? []);
    if (!reviewers.some((entry) => entry.reviewer?.login === policy.owner)) {
      violations.push({ code: "environment-reviewer", message: `${policy.owner} no aprueba Production.` });
    }
    const branchPolicy = productionEnvironment.deployment_branch_policy;
    if (!branchPolicy?.protected_branches || branchPolicy?.custom_branch_policies) {
      violations.push({
        code: "environment-branch",
        message: "Production debe admitir únicamente ramas protegidas.",
      });
    }
  }

  if (playEnvironment?.name !== policy.playEnvironment) {
    violations.push({ code: "play-environment", message: `No existe el environment ${policy.playEnvironment}.` });
  } else {
    const reviewers = (playEnvironment.protection_rules ?? [])
      .filter((rule) => rule.type === "required_reviewers")
      .flatMap((rule) => rule.reviewers ?? []);
    if (publicationTarget === "play" && reviewers.length > 0) {
      violations.push({
        code: "play-environment-reviewer",
        message: `${policy.playEnvironment} no debe exigir aprobación para el canal interno automático.`,
      });
    }
    const branchPolicy = playEnvironment.deployment_branch_policy;
    if (!branchPolicy?.protected_branches || branchPolicy?.custom_branch_policies) {
      violations.push({
        code: "play-environment-branch",
        message: `${policy.playEnvironment} debe admitir únicamente ramas protegidas.`,
      });
    }
  }

  if (!pullRequest
    || pullRequest.state !== "closed"
    || !pullRequest.merged_at
    || pullRequest.base?.ref !== policy.productionBranch) {
    violations.push({
      code: "pull-request",
      message: `El commit no conserva una PR fusionada a ${policy.productionBranch}.`,
    });
  } else {
    const successfulStatuses = new Set(
      (statuses ?? [])
        .filter((status) => status.state === "success")
        .map((status) => status.context),
    );
    for (const context of policy.requiredStatusChecks.filter((name) => name !== "prompt-policy")) {
      if (!successfulStatuses.has(context)) {
        violations.push({
          code: "authorization-status",
          message: `La PR no conserva ${context} en success para su SHA exacto.`,
        });
      }
    }
    if (!(checkRuns ?? []).some((check) =>
      check.name === "prompt-policy" && check.conclusion === "success")) {
      violations.push({
        code: "authorization-check",
        message: "La PR no conserva prompt-policy en success para su SHA exacto.",
      });
    }
  }

  return { expectedTargets, ruleset, violations };
}

export function parseManifestXml(xml) {
  const attribute = (name) => xml.match(new RegExp(`${name}="([^"]+)"`))?.[1] ?? "";
  const permissions = [...xml.matchAll(/<uses-permission\b[^>]*android:name="([^"]+)"[^>]*>/g)]
    .map((match) => match[1].replace(/^android\.permission\./, ""));
  return {
    packageName: attribute("package"),
    versionCode: attribute("android:versionCode"),
    versionName: attribute("android:versionName"),
    minSdk: Number(attribute("android:minSdkVersion")),
    targetSdk: Number(attribute("android:targetSdkVersion")),
    permissions: [...new Set(permissions)].sort(),
  };
}

// R8 deja su fichero de mapeo dentro del AAB y Google Play lo lee de ahí para
// mostrar legibles las trazas de Android vitals. Su ausencia delata un AAB
// compilado sin reducción de código, que Play penaliza (GYM-285, ticket para
// activar R8 y corregir el aviso de optimización DEX).
export const AAB_R8_MAPPING_ENTRY = "BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map";

export function archiveListingHasR8Mapping(archiveListing) {
  return String(archiveListing ?? "").split(/\r?\n/)
    .some((line) => line.trim().split(/\s+/).at(-1) === AAB_R8_MAPPING_ENTRY);
}

export function extractNotificationSoundsFromArchiveListing(archiveListing) {
  return [...String(archiveListing ?? "").matchAll(/(?:^|\s)(?:base\/)?res\/raw\/([^/\s]+\.wav)(?=\s|$)/gm)]
    .map((match) => match[1])
    .filter((value, index, values) => values.indexOf(value) === index)
    .sort();
}

export function extractVerifiedNotificationSoundsFromAab(
  archiveListing,
  readEntry,
  expectedSounds = expectedNotificationSounds(),
) {
  const sounds = extractNotificationSoundsFromArchiveListing(archiveListing);
  const soundSet = new Set(sounds);
  const expectedSet = new Set(expectedSounds);
  return sounds.filter((sound) => {
    if (!sound.startsWith("assets_")) return true;
    const original = sound.slice("assets_".length);
    if (!expectedSet.has(original) || !soundSet.has(original)) return true;
    const originalBytes = readEntry(`base/res/raw/${original}`);
    const aliasBytes = readEntry(`base/res/raw/${sound}`);
    if (!Buffer.isBuffer(originalBytes) || !Buffer.isBuffer(aliasBytes)) {
      throw new Error("No se pudieron comparar los sonidos empaquetados en el AAB.");
    }
    return originalBytes.length === 0 || !originalBytes.equals(aliasBytes);
  });
}

export function expectedNotificationSounds() {
  const nativeConfigPolicy = JSON.parse(readFileSync(
    join(repositoryRoot, "scripts", "android-native-config", "policy.json"),
    "utf8",
  ));
  return [...nativeConfigPolicy.expectedNotificationSounds].sort();
}

export function extractNotificationSoundsFromCompiledResources(
  resourceTable,
  expectedSounds = expectedNotificationSounds(),
) {
  const lines = String(resourceTable ?? "").split(/\r?\n/);
  const rawResourceNames = new Set();
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/\bresource\s+0x[a-f0-9]+\s+.*\braw\/([a-z][a-z0-9_]*)\b/i);
    if (!match) continue;
    let valueIndex = index + 1;
    let isWav = false;
    while (valueIndex < lines.length && !/\bresource\s+0x[a-f0-9]+\s+/i.test(lines[valueIndex])) {
      if (/\(file\)\s+\S+\.wav(?:\s|$)/i.test(lines[valueIndex])) isWav = true;
      valueIndex += 1;
    }
    if (isWav) rawResourceNames.add(match[1]);
  }
  return [...new Set(expectedSounds)]
    .filter((sound) => rawResourceNames.has(sound.replace(/\.wav$/i, "")))
    .sort();
}

export function extractCertificateDigest(output) {
  return output.match(/certificate SHA-256 digest:\s*([A-Fa-f0-9:]+)/i)?.[1]
    ?? output.match(/SHA256:\s*([A-Fa-f0-9:]+)/i)?.[1]
    ?? "";
}

export function evaluateArtifactCandidate({
  policy,
  kind,
  profile,
  sourceEvidence,
  manifest,
  appConfig,
  snapshot,
  certificateSha256,
  archiveListing,
  notificationSounds: inspectedNotificationSounds,
  nativeLibraries,
  size,
  sha256,
  httpMimeType,
  detectedMimeType,
  publishedFilename,
}) {
  const violations = [];
  const target = sourceEvidence?.targets?.find((candidate) => candidate.profile === profile);
  const expectedKind = policy.profiles?.[target?.profile];
  if (sourceEvidence?.schemaVersion !== 2 || sourceEvidence?.kind !== "ProductionSourceEvidenceV2") {
    violations.push({ code: "source-evidence", message: "La evidencia de fuente no cumple ProductionSourceEvidenceV2." });
  }
  if (sourceEvidence?.result !== "passed") {
    violations.push({ code: "source-result", message: "La evidencia de fuente no terminó correctamente." });
  }
  const allowedRefs = new Set([
    `refs/heads/${policy.productionBranch}`,
    `refs/remotes/origin/${policy.productionBranch}`,
  ]);
  const sourceStatuses = new Map(
    sourceEvidence?.remoteControls?.requiredStatuses
      ?.map((status) => [status.context, status.result]) ?? [],
  );
  const expectedGates = productionGateLabels();
  const observedGates = sourceEvidence?.gates ?? [];
  const expectedTargets = Object.entries(policy.profiles ?? {})
    .map(([candidateProfile, artifactType]) => ({ profile: candidateProfile, artifactType }))
    .sort((left, right) => left.profile.localeCompare(right.profile));
  const observedTargets = (sourceEvidence?.targets ?? [])
    .map(({ profile: candidateProfile, artifactType }) => ({ profile: candidateProfile, artifactType }))
    .sort((left, right) => left.profile.localeCompare(right.profile));
  const sourceContractValid = GIT_COMMIT_PATTERN.test(String(sourceEvidence?.commit ?? ""))
    && JSON.stringify(observedTargets) === JSON.stringify(expectedTargets)
    && allowedRefs.has(sourceEvidence?.ref)
    && sourceEvidence?.source?.clean === true
    && sourceEvidence?.source?.cleanAfterGates === true
    && sourceEvidence?.source?.reachableFromProduction === true
    && sourceEvidence?.source?.originRepository === policy.repository
    && sourceEvidence?.remoteControls?.rulesetName === policy.rulesetName
    && sourceEvidence?.remoteControls?.rulesetEnforcement === "active"
    && (sourceEvidence?.remoteControls?.bypassActors ?? []).length === 0
    && sourceEvidence?.remoteControls?.environments?.production?.name === policy.environment
    && sourceEvidence?.remoteControls?.environments?.production?.protectedBranchesOnly === true
    && sourceEvidence?.remoteControls?.ownerReviewer === policy.owner
    && sourceEvidence?.remoteControls?.environments?.playInternal?.name === policy.playEnvironment
    && sourceEvidence?.remoteControls?.environments?.playInternal?.protectedBranchesOnly === true
    && ([undefined, "play"].includes(sourceEvidence?.publicationTarget)
      ? sourceEvidence?.remoteControls?.environments?.playInternal?.reviewerCount === 0
      : sourceEvidence?.publicationTarget === "github-apk")
    && sourceEvidence?.remoteControls?.pullRequest?.headSha
    && policy.requiredStatusChecks.every((context) => sourceStatuses.get(context) === true)
    && observedGates.length === expectedGates.length
    && observedGates.every((gate, index) =>
      gate.command === expectedGates[index]
      && gate.result === "passed"
      && gate.exitCode === 0);
  if (!sourceContractValid) {
    violations.push({
      code: "source-contract",
      message: "La evidencia no conserva el commit, los controles remotos y todos los gates canónicos.",
    });
  }
  if (expectedKind !== kind || target?.artifactType !== kind) {
    violations.push({ code: "artifact-kind", message: "El artefacto no corresponde al perfil validado." });
  }
  const artifactPolicy = policy.artifacts?.[kind];
  if (!Number.isSafeInteger(size) || size <= 0) {
    violations.push({ code: "artifact-empty", message: "El artefacto está vacío." });
  } else if (!artifactPolicy
    || size < artifactPolicy.minBytes
    || size > artifactPolicy.maxBytes) {
    violations.push({
      code: "artifact-size",
      message: `El artefacto mide ${size} bytes y queda fuera de los límites aprobados.`,
    });
  }
  if (!SHA256_PATTERN.test(String(sha256 ?? ""))) {
    violations.push({ code: "artifact-sha", message: "No se pudo calcular un SHA-256 válido." });
  }
  if (httpMimeType && !artifactPolicy?.allowedHttpMimeTypes?.includes(httpMimeType)) {
    violations.push({ code: "http-mime", message: `MIME HTTP inesperado: ${httpMimeType || "(vacío)"}.` });
  }
  if (!artifactPolicy?.allowedDetectedMimeTypes?.includes(detectedMimeType)) {
    violations.push({ code: "detected-mime", message: `MIME local inesperado: ${detectedMimeType || "(vacío)"}.` });
  }
  if (publishedFilename !== artifactPolicy?.publishedFilename) {
    violations.push({
      code: "published-filename",
      message: `El nombre publicado debe ser ${artifactPolicy?.publishedFilename}.`,
    });
  }

  const looksAab = /BUNDLE-METADATA\/|base\/manifest\/AndroidManifest\.xml/.test(archiveListing);
  const looksApk = /(^|\s)AndroidManifest\.xml(\s|$)/m.test(archiveListing) && !looksAab;
  if ((kind === "aab" && !looksAab) || (kind === "apk" && !looksApk)) {
    violations.push({ code: "archive-kind", message: `El contenido ZIP no corresponde a un ${kind.toUpperCase()}.` });
  }
  if (kind === "aab" && looksAab && !archiveListingHasR8Mapping(archiveListing)) {
    violations.push({
      code: "aab-r8-mapping",
      message: `El AAB no trae el mapeo de R8 (${AAB_R8_MAPPING_ENTRY}): se compiló sin reducción de código.`,
    });
  }

  const notificationSounds = inspectedNotificationSounds === undefined
    ? extractNotificationSoundsFromArchiveListing(archiveListing)
    : [...new Set(inspectedNotificationSounds)].sort();
  const requiredNotificationSounds = expectedNotificationSounds();
  const missingNotificationSounds = requiredNotificationSounds
    .filter((sound) => !notificationSounds.includes(sound));
  const unexpectedNotificationSounds = notificationSounds
    .filter((sound) => !requiredNotificationSounds.includes(sound));
  if (missingNotificationSounds.length > 0 || unexpectedNotificationSounds.length > 0) {
    violations.push({
      code: "artifact-notification-sounds",
      message: `Sonidos nativos inesperados: faltan [${missingNotificationSounds.join(", ")}], sobran [${unexpectedNotificationSounds.join(", ")}].`,
    });
  }

  violations.push(...nativeAlignmentViolations(nativeLibraries));

  if (manifest.packageName !== policy.android.packageName) {
    violations.push({ code: "package", message: `Package inesperado: ${manifest.packageName || "(vacío)"}.` });
  }
  if (manifest.minSdk !== policy.android.minSdk || manifest.targetSdk !== policy.android.targetSdk) {
    violations.push({
      code: "sdk",
      message: `SDK inesperado: min ${manifest.minSdk}, target ${manifest.targetSdk}.`,
    });
  }
  if (!/^\d+$/.test(manifest.versionCode) || !manifest.versionName) {
    violations.push({ code: "version", message: "Falta versionName o versionCode en el manifest fusionado." });
  }

  const extra = appConfig?.extra ?? {};
  if (appConfig?.android?.package !== policy.android.packageName
    || extra.environment !== policy.android.environment
    || extra.channel !== policy.android.channel
    || extra.providerMode !== policy.android.providerMode) {
    violations.push({ code: "app-config", message: "app.config no describe la variante Production aprobada." });
  }
  if (appConfig?.version !== manifest.versionName) {
    violations.push({ code: "version-drift", message: "app.config y AndroidManifest discrepan en la versión." });
  }
  if (sourceEvidence?.appVersion !== manifest.versionName) {
    violations.push({
      code: "source-version-drift",
      message: "La versión confirmada en la fuente no coincide con AndroidManifest.",
    });
  }

  if (snapshot?.schemaVersion !== 2
    || snapshot?.environment !== policy.android.environment
    || snapshot?.channel !== policy.android.channel
    || !POLICY_CANDIDATE_PATTERN.test(String(snapshot?.candidate ?? ""))
    || !SHA256_PATTERN.test(String(snapshot?.sha256 ?? ""))
    || !SHA256_PATTERN.test(String(snapshot?.bundleSha256 ?? ""))
    || !SHA256_PATTERN.test(String(snapshot?.runtimePolicySha256 ?? ""))) {
    violations.push({ code: "snapshot", message: "El snapshot firmado de Production está ausente o incompleto." });
  }
  if (extra.policyCandidate !== snapshot?.candidate || extra.policySha256 !== snapshot?.sha256) {
    violations.push({ code: "snapshot-drift", message: "El snapshot preparado no coincide con app.config." });
  }

  const permissionPolicy = JSON.parse(readFileSync(
    join(repositoryRoot, "scripts", "android-permissions", "policy.json"),
    "utf8",
  ));
  for (const permission of permissionPolicy.blockedPermissions) {
    if (manifest.permissions.includes(permission)) {
      violations.push({ code: "permission", message: `El manifest fusionado contiene ${permission}.` });
    }
  }
  const artifactPermissions = [...new Set(manifest.permissions)].sort();
  const expectedArtifactPermissions = [...permissionPolicy.expectedArtifactPermissions].sort();
  const missingArtifactPermissions = expectedArtifactPermissions
    .filter((permission) => !artifactPermissions.includes(permission));
  const unexpectedArtifactPermissions = artifactPermissions
    .filter((permission) => !expectedArtifactPermissions.includes(permission));
  if (missingArtifactPermissions.length > 0 || unexpectedArtifactPermissions.length > 0) {
    violations.push({
      code: "artifact-permissions",
      message: `Permisos del manifest fusionado inesperados: faltan [${missingArtifactPermissions.join(", ")}], sobran [${unexpectedArtifactPermissions.join(", ")}].`,
    });
  }

  if (normalizeCertificateDigest(certificateSha256)
    !== normalizeCertificateDigest(policy.android.uploadCertificateSha256)) {
    violations.push({ code: "certificate", message: "El artefacto no usa el certificado de subida aprobado." });
  }

  return { violations, looksAab, looksApk, notificationSounds };
}

export function sha256Bytes(value) {
  return createHash("sha256").update(value).digest("hex");
}
