// zip.ts — read zip files (and gzip, for .gz and Amiga .adz) with the
// browser's and Node's built-in DecompressionStream; no npm package.
//
// A zip's central directory lists every file with its CRC32 and sizes, so
// callers can look at names and sizes without unpacking anything. Unpacking
// stops as soon as more bytes come out than the directory says the file has,
// so a small zip can't be made to fill memory (zip bomb).
import { crc32 } from "./nvs-image.js";

export interface ZipEntry {
  name: string;
  crc32: number;
  compressedSize: number;
  size: number;
  method: number;
  /** General-purpose flags; bit 0 means the entry is encrypted. */
  flags: number;
  /** Offset of the entry's local header. */
  localOffset: number;
}

export interface ZipFile {
  data: Uint8Array;
  entries: ZipEntry[];
}

const u16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
const u32 = (d: Uint8Array, o: number) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

const ZIP64_MSG = "Zip64 files aren't supported. Unzip this one first and drop the image itself.";

/** Read a zip's central directory. Throws when the bytes are not a (non-zip64) zip file. */
export function readZip(data: Uint8Array): ZipFile {
  const min = Math.max(0, data.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = data.length - 22; i >= min; i--) {
    if (u32(data, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) {
    throw new Error(data.length >= 4 && u32(data, 0) === 0x04034b50 ? "The zip file is cut short." : "This isn't a zip file.");
  }
  if (eocd >= 20 && u32(data, eocd - 20) === 0x07064b50) throw new Error(ZIP64_MSG);
  const count = u16(data, eocd + 10);
  const cdSize = u32(data, eocd + 12);
  const cdOffset = u32(data, eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) throw new Error(ZIP64_MSG);
  if (cdOffset + cdSize > data.length) throw new Error("The zip file is cut short.");
  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > data.length || u32(data, p) !== 0x02014b50) throw new Error("The zip's file list is damaged.");
    const nameLen = u16(data, p + 28);
    const extraLen = u16(data, p + 30);
    const commentLen = u16(data, p + 32);
    const name = new TextDecoder("utf-8").decode(data.subarray(p + 46, p + 46 + nameLen));
    const compressedSize = u32(data, p + 20);
    const size = u32(data, p + 24);
    const localOffset = u32(data, p + 42);
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) throw new Error(ZIP64_MSG);
    if (!name.endsWith("/")) {
      entries.push({ name, method: u16(data, p + 10), flags: u16(data, p + 8), crc32: u32(data, p + 16), compressedSize, size, localOffset });
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { data, entries };
}

/** Why a file in the zip can't be unpacked, or null when it can. Plain words for the owner. */
export function zipEntryProblem(entry: ZipEntry): string | null {
  if (entry.flags & 1) return `${entry.name} is password-protected. Unzip it yourself first and drop the image itself.`;
  if (entry.method !== 0 && entry.method !== 8) {
    const what = entry.method === 14 ? "LZMA" : entry.method === 12 ? "bzip2" : entry.method === 9 ? "Deflate64" : `method ${entry.method}`;
    return `${entry.name} is packed with ${what}, which this page can't open. Re-zip it as a normal zip (or unzip it first) and try again.`;
  }
  return null;
}

/** Read from a decompression stream, giving up as soon as more than `limit` bytes have come out. */
async function readLimited(stream: ReadableStream<Uint8Array>, limit: number, what: string): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        throw new Error(`${what} unpacks to more than the ${limit} bytes the file says it has, so it was stopped (damaged file, or a zip bomb).`);
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof Error && /unpacks to more than/.test(err.message)) throw err;
    throw new Error(`${what} is damaged and can't be unpacked (${err instanceof Error ? err.message : err}).`);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

function inflate(raw: Uint8Array, format: "deflate-raw" | "gzip", limit: number, what: string): Promise<Uint8Array> {
  const stream = new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(format));
  return readLimited(stream as ReadableStream<Uint8Array>, limit, what);
}

/** The bytes of one file in the zip: stored or deflated, checked against the size and CRC32 in the zip. */
export async function zipEntryData(zip: ZipFile, entry: ZipEntry): Promise<Uint8Array> {
  const d = zip.data;
  const problem = zipEntryProblem(entry);
  if (problem) throw new Error(problem);
  if (entry.localOffset + 30 > d.length || u32(d, entry.localOffset) !== 0x04034b50) throw new Error(`${entry.name}: the zip's local header is damaged.`);
  const start = entry.localOffset + 30 + u16(d, entry.localOffset + 26) + u16(d, entry.localOffset + 28);
  if (start + entry.compressedSize > d.length) throw new Error("The zip file is cut short.");
  const raw = d.subarray(start, start + entry.compressedSize);
  const out = entry.method === 0 ? raw : await inflate(raw, "deflate-raw", entry.size, entry.name);
  if (out.length !== entry.size) throw new Error(`${entry.name}: the zip entry is ${out.length} bytes, expected ${entry.size}.`);
  if (crc32(out) !== entry.crc32) throw new Error(`${entry.name}: the zip entry is damaged (CRC32 mismatch).`);
  return out;
}

/** True when the bytes start like a gzip file. */
export const isGzip = (d: Uint8Array) => d.length >= 18 && d[0] === 0x1f && d[1] === 0x8b && d[2] === 8;

/**
 * Unpack a gzip file (.gz, and Amiga .adz which is a gzipped .adf). The size
 * and CRC32 at the end of the file are the claim the unpacking is held to.
 */
export async function gunzipData(data: Uint8Array, name = "The file", maxBytes = Infinity): Promise<Uint8Array> {
  if (!isGzip(data)) throw new Error(`${name} isn't a gzip file.`);
  const claimed = u32(data, data.length - 4);
  const crc = u32(data, data.length - 8);
  if (claimed > maxBytes) throw new Error(`${name} unpacks to ${claimed} bytes, more than the ${maxBytes} this page unpacks.`);
  const out = await inflate(data, "gzip", claimed, name);
  if (out.length !== claimed) throw new Error(`${name} unpacks to ${out.length} bytes, expected ${claimed}.`);
  if (crc32(out) !== crc) throw new Error(`${name} is damaged (CRC32 mismatch).`);
  return out;
}
