import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";

import {
  elfLoadSegmentAlignments,
  inspectNativeLibraryAlignment,
  nativeAlignmentViolations,
  PAGE_SIZE_BYTES,
  readZipEntries,
} from "./native-alignment.mjs";

// ELF de 64 bits little-endian con un segmento LOAD por cada alineación dada.
function elf64(loadAlignments, { extraNonLoad = true } = {}) {
  const headers = loadAlignments.map((align) => ({ type: 1, align }));
  if (extraNonLoad) headers.push({ type: 2, align: 8 }); // PT_DYNAMIC: no cuenta
  const bytes = Buffer.alloc(64 + headers.length * 56);
  bytes.writeUInt32BE(0x7f454c46, 0);
  bytes[4] = 2;
  bytes[5] = 1;
  bytes.writeBigUInt64LE(64n, 32);
  bytes.writeUInt16LE(56, 54);
  bytes.writeUInt16LE(headers.length, 56);
  headers.forEach(({ type, align }, index) => {
    const offset = 64 + index * 56;
    bytes.writeUInt32LE(type, offset);
    bytes.writeBigUInt64LE(BigInt(align), offset + 48);
  });
  return bytes;
}

// ZIP mínimo. `pad` añade un campo extra en la cabecera local para colocar los
// datos de una entrada almacenada en un offset concreto, como hace zipalign.
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data, compress = false, alignTo = 0 } of files) {
    const stored = compress ? deflateRawSync(data) : data;
    const nameBytes = Buffer.from(name);
    let extraLength = 0;
    if (alignTo) {
      const dataStart = offset + 30 + nameBytes.length;
      extraLength = (alignTo - (dataStart % alignTo)) % alignTo;
    }
    const local = Buffer.alloc(30 + nameBytes.length + extraLength);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(compress ? 8 : 0, 8);
    local.writeUInt32LE(stored.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(extraLength, 28);
    nameBytes.copy(local, 30);
    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(compress ? 8 : 0, 10);
    central.writeUInt32LE(stored.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);
    locals.push(local, stored);
    centrals.push(central);
    offset += local.length + stored.length;
  }
  const centralBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

const aligned = elf64([PAGE_SIZE_BYTES, PAGE_SIZE_BYTES]);
const legacy = elf64([PAGE_SIZE_BYTES, 4096]);

test("lee la alineación de los segmentos LOAD e ignora los demás", () => {
  assert.deepEqual(elfLoadSegmentAlignments(aligned), [16384, 16384]);
  assert.deepEqual(elfLoadSegmentAlignments(legacy), [16384, 4096]);
  assert.throws(() => elfLoadSegmentAlignments(Buffer.from("no es un elf, solo texto de relleno largo".repeat(2))), /ELF/);
});

test("un AAB con librerías de 64 bits alineadas a 16 KB pasa, aunque vayan comprimidas", () => {
  const libraries = inspectNativeLibraryAlignment(zip([
    { name: "base/manifest/AndroidManifest.xml", data: Buffer.from("x") },
    { name: "base/lib/arm64-v8a/libgood.so", data: aligned, compress: true },
    { name: "base/lib/x86_64/libgood.so", data: aligned },
  ]), "aab");
  assert.equal(libraries.length, 2);
  assert.deepEqual(nativeAlignmentViolations(libraries), []);
});

test("un segmento LOAD de 4 KB hace fallar el AAB y nombra la librería", () => {
  const violations = nativeAlignmentViolations(inspectNativeLibraryAlignment(zip([
    { name: "base/lib/arm64-v8a/libgood.so", data: aligned },
    { name: "base/lib/arm64-v8a/liblegacy.so", data: legacy, compress: true },
  ]), "aab"));
  assert.equal(violations.length, 1);
  assert.equal(violations[0].code, "native-alignment");
  assert.match(violations[0].message, /liblegacy\.so.*4096 bytes/);
});

test("las ABI de 32 bits no se exigen", () => {
  const libraries = inspectNativeLibraryAlignment(zip([
    { name: "base/lib/armeabi-v7a/liblegacy.so", data: legacy },
    { name: "base/lib/arm64-v8a/libgood.so", data: aligned },
  ]), "aab");
  assert.deepEqual(libraries.map(({ abi }) => abi), ["arm64-v8a"]);
  assert.deepEqual(nativeAlignmentViolations(libraries), []);
});

test("en el APK la librería debe ir sin comprimir y con su offset ZIP alineado a 16 KB", () => {
  const ok = inspectNativeLibraryAlignment(zip([
    { name: "AndroidManifest.xml", data: Buffer.from("x") },
    { name: "lib/arm64-v8a/libgood.so", data: aligned, alignTo: PAGE_SIZE_BYTES },
  ]), "apk");
  assert.deepEqual(nativeAlignmentViolations(ok), []);

  const compressed = nativeAlignmentViolations(inspectNativeLibraryAlignment(zip([
    { name: "lib/arm64-v8a/libgood.so", data: aligned, compress: true },
  ]), "apk"));
  assert.match(compressed[0].message, /comprimida/);

  const offset = nativeAlignmentViolations(inspectNativeLibraryAlignment(zip([
    { name: "AndroidManifest.xml", data: Buffer.from("x") },
    { name: "lib/x86_64/libgood.so", data: aligned, alignTo: 4096 },
  ]), "apk"));
  // 4096 puede coincidir por azar con un múltiplo de 16 KB; aquí el offset es 4096.
  assert.match(offset[0].message, /offset en el ZIP \(4096\)/);
});

test("sin librerías de 64 bits la comprobación falla cerrada", () => {
  const violations = nativeAlignmentViolations(inspectNativeLibraryAlignment(zip([
    { name: "base/manifest/AndroidManifest.xml", data: Buffer.from("x") },
  ]), "aab"));
  assert.deepEqual(violations.map(({ code }) => code), ["native-alignment-missing"]);
});

test("una .so ilegible cuenta como fallo, no como aprobada", () => {
  const violations = nativeAlignmentViolations(inspectNativeLibraryAlignment(zip([
    { name: "base/lib/arm64-v8a/libroto.so", data: Buffer.from("basura") },
  ]), "aab"));
  assert.match(violations[0].message, /libroto\.so.*ELF/);
});

test("lista las entradas del ZIP con el offset real de sus datos", () => {
  const entries = readZipEntries(zip([
    { name: "a.txt", data: Buffer.from("hola") },
    { name: "lib/arm64-v8a/x.so", data: aligned, alignTo: PAGE_SIZE_BYTES },
  ]));
  assert.deepEqual(entries.map(({ name }) => name), ["a.txt", "lib/arm64-v8a/x.so"]);
  assert.equal(entries[1].dataOffset % PAGE_SIZE_BYTES, 0);
  assert.throws(() => readZipEntries(Buffer.from("no es un zip")), /ZIP/);
});
