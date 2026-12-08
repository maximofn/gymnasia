import { inflateRawSync } from "node:zlib";

// Android 15 admite dispositivos con páginas de memoria de 16 KB. En ellos, una
// librería nativa de 64 bits cuyos segmentos LOAD estén alineados a menos de
// 16 KB no se puede cargar y la app se cierra al arrancar. Google Play exige la
// alineación a las apps con targetSdk 35 o superior.
export const PAGE_SIZE_BYTES = 16 * 1024;
export const SIXTY_FOUR_BIT_ABIS = Object.freeze(["arm64-v8a", "x86_64"]);

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const ZIP64_MARKER_32 = 0xffffffff;
const ZIP64_MARKER_16 = 0xffff;
const PT_LOAD = 1;
const STORED = 0;
const DEFLATED = 8;

function findEndOfCentralDirectory(buffer) {
  const earliest = Math.max(0, buffer.length - (22 + 0xffff));
  for (let offset = buffer.length - 22; offset >= earliest; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) return offset;
  }
  throw new Error("El artefacto no es un ZIP válido: falta el directorio central.");
}

// Lista las entradas del ZIP con el offset real de sus datos. No admite ZIP64:
// los artefactos de Gymnasia miden menos de 4 GiB, y ante esos marcadores la
// comprobación falla cerrada en vez de leer offsets incorrectos.
export function readZipEntries(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (entryCount === ZIP64_MARKER_16 || centralOffset === ZIP64_MARKER_32) {
    throw new Error("El artefacto usa ZIP64, que la comprobación de 16 KB no admite.");
  }
  const entries = [];
  let cursor = centralOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
      throw new Error("Directorio central del ZIP corrupto.");
    }
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    if ([compressedSize, uncompressedSize, localOffset].includes(ZIP64_MARKER_32)) {
      throw new Error(`La entrada ${name} usa ZIP64, que la comprobación de 16 KB no admite.`);
    }
    if (buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
      throw new Error(`Cabecera local del ZIP corrupta en ${name}.`);
    }
    const dataOffset = localOffset + 30
      + buffer.readUInt16LE(localOffset + 26)
      + buffer.readUInt16LE(localOffset + 28);
    entries.push({ name, method, compressedSize, uncompressedSize, dataOffset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export function readZipEntryData(buffer, entry) {
  const raw = buffer.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
  if (entry.method === STORED) return raw;
  if (entry.method === DEFLATED) return inflateRawSync(raw);
  throw new Error(`Método de compresión ${entry.method} no admitido en ${entry.name}.`);
}

// Devuelve la alineación de cada segmento PT_LOAD de un ELF de 32 o 64 bits.
export function elfLoadSegmentAlignments(bytes) {
  if (bytes.length < 52 || bytes.readUInt32BE(0) !== 0x7f454c46) {
    throw new Error("No es un fichero ELF.");
  }
  const is64 = bytes[4] === 2;
  const littleEndian = bytes[5] === 1;
  if (![1, 2].includes(bytes[4]) || ![1, 2].includes(bytes[5])) {
    throw new Error("Cabecera ELF con clase o endianness desconocidas.");
  }
  const u16 = (offset) => (littleEndian ? bytes.readUInt16LE(offset) : bytes.readUInt16BE(offset));
  const u32 = (offset) => (littleEndian ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset));
  const u64 = (offset) => (littleEndian ? bytes.readBigUInt64LE(offset) : bytes.readBigUInt64BE(offset));
  const programHeaderOffset = is64 ? Number(u64(32)) : u32(28);
  const entrySize = u16(is64 ? 54 : 42);
  const entryCount = u16(is64 ? 56 : 44);
  if (programHeaderOffset + entrySize * entryCount > bytes.length) {
    throw new Error("La tabla de segmentos del ELF está truncada.");
  }
  const alignments = [];
  for (let index = 0; index < entryCount; index += 1) {
    const header = programHeaderOffset + index * entrySize;
    if (u32(header) !== PT_LOAD) continue;
    alignments.push(is64 ? Number(u64(header + 48)) : u32(header + 28));
  }
  return alignments;
}

function nativeLibraryAbi(path) {
  const match = /(?:^|\/)lib\/([^/]+)\/[^/]+\.so$/.exec(path);
  return match?.[1] ?? null;
}

// Revisa las librerías nativas de 64 bits de un AAB o un APK.
// - En ambos: cada segmento LOAD debe estar alineado a 16 KB o más.
// - En el APK, que se instala tal cual: la librería debe ir sin comprimir y con
//   su offset dentro del ZIP alineado a 16 KB, o el sistema no puede mapearla.
//   En el AAB no se exige, porque Play genera los APK y aplica su propio zipalign.
export function inspectNativeLibraryAlignment(buffer, kind) {
  const libraries = [];
  for (const entry of readZipEntries(buffer)) {
    const abi = nativeLibraryAbi(entry.name);
    if (!abi || !SIXTY_FOUR_BIT_ABIS.includes(abi)) continue;
    const problems = [];
    let loadAlignments = [];
    try {
      loadAlignments = elfLoadSegmentAlignments(readZipEntryData(buffer, entry));
      if (loadAlignments.length === 0) problems.push("no tiene segmentos LOAD");
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
    const minLoadAlignment = loadAlignments.length ? Math.min(...loadAlignments) : 0;
    if (loadAlignments.length && minLoadAlignment < PAGE_SIZE_BYTES) {
      problems.push(`segmento LOAD alineado a ${minLoadAlignment} bytes`);
    }
    if (kind === "apk") {
      if (entry.method !== STORED) problems.push("va comprimida dentro del APK");
      else if (entry.dataOffset % PAGE_SIZE_BYTES !== 0) {
        problems.push(`su offset en el ZIP (${entry.dataOffset}) no es múltiplo de 16 KB`);
      }
    }
    libraries.push({ path: entry.name, abi, minLoadAlignment, problems });
  }
  return libraries.sort((left, right) => left.path.localeCompare(right.path));
}

export function nativeAlignmentViolations(libraries) {
  if (!Array.isArray(libraries) || libraries.length === 0) {
    return [{
      code: "native-alignment-missing",
      message: "No se encontró ninguna librería nativa de 64 bits; la comprobación de 16 KB no puede concluir.",
    }];
  }
  return libraries
    .filter((library) => library.problems.length > 0)
    .map((library) => ({
      code: "native-alignment",
      message: `${library.path} no es compatible con páginas de 16 KB: ${library.problems.join("; ")}.`,
    }));
}
