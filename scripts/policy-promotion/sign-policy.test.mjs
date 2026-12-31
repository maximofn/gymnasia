import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { repositoryRoot } from "./bundle.mjs";
import { generateEd25519KeyPair } from "./signing.mjs";
import {
  orderPolicyDeploymentsBySequence,
  populateBitwardenKeyFields,
  SIGNER_KEY_ENV,
  takeSignerKeyFromEnvironment,
  validatePolicyReasonCode,
  validateRollbackPlan,
  verifySourceBundle,
} from "./sign-policy.mjs";

const KEY = {
  keyId: "gymnasia-policy-root-2026-08",
  privateKeyPkcs8Base64: "private-material",
  publicKeyBase64Url: "public-material",
};

test("Bitwarden recibe la clave privada oculta sin alterar campos ajenos", () => {
  const item = populateBitwardenKeyFields({
    fields: [{ name: "owner", type: 0, value: "Gymnasia" }],
    id: "item-1",
  }, KEY, "root");

  assert.equal(item.fields.length, 4);
  assert.deepEqual(item.fields.find((field) => field.name === "owner"), {
    name: "owner",
    type: 0,
    value: "Gymnasia",
  });
  assert.deepEqual(item.fields.find((field) => field.name === "ed25519_pkcs8_base64"), {
    name: "ed25519_pkcs8_base64",
    type: 1,
    value: "private-material",
  });
});

test("la inicialización nunca sobrescribe material de firma existente", () => {
  assert.throws(() => populateBitwardenKeyFields({
    fields: [{ name: "gymnasia_policy_key_id", type: 0, value: "existing" }],
  }, KEY, "root"), /ya contiene material de firma/);
});

test("la CLI solo admite los cuatro motivos operativos cerrados", () => {
  for (const reason of [
    "routine-release",
    "critical-policy-fix",
    "incident-response",
    "rollback-drill",
  ]) {
    assert.equal(validatePolicyReasonCode(reason), reason);
  }
  assert.throws(() => validatePolicyReasonCode("texto libre"), /--reason-code/);
});

test("el rollback ordena los deployments válidos por secuencia", () => {
  const older = {
    id: 10,
    payload: { schemaVersion: 3, candidate: "policy-v2026.08.2-aaaaaaaaaaaa", activation: { sequence: 4 } },
  };
  const current = {
    id: 11,
    payload: JSON.stringify({ schemaVersion: 3, candidate: "policy-v2026.08.3-bbbbbbbbbbbb", activation: { sequence: 7 } }),
  };
  assert.deepEqual(orderPolicyDeploymentsBySequence([older, current]), [current, older]);
});

test("la previsualización de rollback exige historia correcta y origen activo exacto", () => {
  const candidate = "policy-v2026.08.2-aaaaaaaaaaaa";
  const currentCandidate = "policy-v2026.08.3-bbbbbbbbbbbb";
  assert.deepEqual(validateRollbackPlan({
    candidate,
    currentCandidate,
    requestedFrom: undefined,
    stagingCandidates: [candidate, currentCandidate],
    productionCandidates: [candidate, currentCandidate],
  }), { candidate, fromBundleId: currentCandidate });
  assert.throws(() => validateRollbackPlan({
    candidate,
    currentCandidate,
    requestedFrom: "policy-v2026.08.4-cccccccccccc",
    stagingCandidates: [candidate],
    productionCandidates: [candidate],
  }), /no coincide/);
  assert.throws(() => validateRollbackPlan({
    candidate,
    currentCandidate,
    requestedFrom: undefined,
    stagingCandidates: [candidate],
    productionCandidates: [],
  }), /Staging y Production/);
});

function certificateFor(key) {
  return { payload: { keyId: key.keyId, publicKeyBase64Url: key.publicKeyBase64Url } };
}

test("la clave del entorno se usa una vez y no la heredan los procesos hijos", () => {
  const key = generateEd25519KeyPair("gymnasia-policy-signer-test");
  const env = { [SIGNER_KEY_ENV]: `${key.privateKeyPkcs8Base64}\n` };
  assert.deepEqual(takeSignerKeyFromEnvironment(certificateFor(key), env), key);
  assert.equal(SIGNER_KEY_ENV in env, false);
  assert.equal(takeSignerKeyFromEnvironment(certificateFor(key), env), null);
});

test("una clave ajena o ilegible se rechaza sin mostrarla", () => {
  const key = generateEd25519KeyPair("gymnasia-policy-signer-test");
  const other = generateEd25519KeyPair("gymnasia-policy-signer-other");
  for (const [value, message] of [
    [other.privateKeyPkcs8Base64, /no corresponde al certificado/],
    ["material-ilegible", /no contiene una clave Ed25519/],
  ]) {
    const env = { [SIGNER_KEY_ENV]: value };
    assert.throws(() => takeSignerKeyFromEnvironment(certificateFor(key), env), (error) => {
      assert.match(error.message, message);
      assert.equal(error.message.includes(value), false);
      return true;
    });
    assert.equal(SIGNER_KEY_ENV in env, false);
  }
});

test("el paquete de otro árbol se verifica contra las fuentes de ese árbol", () => {
  const root = mkdtempSync(join(tmpdir(), "gymnasia-policy-source-"));
  try {
    for (const path of ["prompts", "policy", "apps/mobile/agent/toolDefinitions.ts"]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      cpSync(join(repositoryRoot, path), join(root, path), { recursive: true });
    }
    assert.match(verifySourceBundle(root).bundle.id, /^policy-v/);
    const prompt = join(root, "prompts", "AGENTS.md");
    writeFileSync(prompt, `${readFileSync(prompt, "utf8")}\nInstrucción sin firmar.\n`);
    assert.throws(() => verifySourceBundle(root), /no corresponde a sus fuentes/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
