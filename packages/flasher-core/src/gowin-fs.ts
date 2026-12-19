// gowin-fs.ts — read Gowin ".fs" bitstreams.
//
// Gowin EDA writes every build's bitstream as a .fs file: ASCII text with
// "//" comment lines at the top, then lines of '0' and '1' characters, one
// bit per character. The board firmware (/fpga-update, /fpga-jtag-sram and
// FPGA_FLASH_BEGIN) only takes the packed binary form, the same bytes Gowin
// writes to a .bin ("Binary File") export. So the loader packs a .fs into
// those bytes on the PC before uploading: 8 characters per byte, first
// character in the most significant bit, comment and blank lines skipped.

const CHAR_0 = 0x30;
const CHAR_1 = 0x31;
const CHAR_SLASH = 0x2f;
const CHAR_LF = 0x0a;
const CHAR_CR = 0x0d;
const CHAR_SPACE = 0x20;
const CHAR_TAB = 0x09;

/** Largest .fs accepted, in characters (2 MB of bitstream, plus room for the header and line ends). */
const MAX_FS_TEXT_LENGTH = 0x200000 * 8 * 2;

function isSpace(c: number): boolean {
  return c === CHAR_SPACE || c === CHAR_TAB || c === CHAR_CR;
}

/**
 * True when the data looks like a Gowin .fs text file rather than a packed
 * binary image. A packed Gowin bitstream starts with 0xFF and an ESP32 image
 * with 0xE9, so text that starts with "//" or a '0'/'1' digit can't be either.
 */
export function isGowinFsText(data: Uint8Array): boolean {
  let i = 0;
  // Skip a UTF-8 byte order mark and leading whitespace or blank lines.
  if (data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) i = 3;
  while (i < data.length && (isSpace(data[i]) || data[i] === CHAR_LF)) i++;
  if (i >= data.length) return false;
  const c = data[i];
  if (c === CHAR_SLASH) return i + 1 < data.length && data[i + 1] === CHAR_SLASH;
  return c === CHAR_0 || c === CHAR_1;
}

/**
 * Pack a Gowin .fs bitstream into the binary bytes the board firmware takes.
 * Throws if a data line holds anything other than '0' and '1', or if the bit
 * count isn't a whole number of bytes.
 */
export function parseGowinFs(input: Uint8Array | string): Uint8Array<ArrayBuffer> {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  if (data.length > MAX_FS_TEXT_LENGTH) {
    throw new Error(`The .fs file is too large (${data.length} characters).`);
  }

  // Each data character becomes one bit, so data.length / 8 bytes is enough.
  const out = new Uint8Array(Math.ceil(data.length / 8));
  let outLength = 0;
  let current = 0;
  let bitCount = 0;
  let line = 1;
  let lineStart = true;
  let inComment = false;

  let i = 0;
  if (data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) i = 3;

  for (; i < data.length; i++) {
    const c = data[i];
    if (c === CHAR_LF) {
      line++;
      lineStart = true;
      inComment = false;
      continue;
    }
    if (inComment) continue;
    if (isSpace(c)) continue;
    if (lineStart && c === CHAR_SLASH) {
      if (i + 1 < data.length && data[i + 1] === CHAR_SLASH) {
        inComment = true;
        continue;
      }
    }
    lineStart = false;
    if (c !== CHAR_0 && c !== CHAR_1) {
      throw new Error(`Line ${line} of the .fs file has a character other than 0 or 1, so it isn't a Gowin bitstream.`);
    }
    current = (current << 1) | (c - CHAR_0);
    bitCount++;
    if (bitCount === 8) {
      out[outLength++] = current;
      current = 0;
      bitCount = 0;
    }
  }

  if (bitCount !== 0) {
    throw new Error(`The .fs file has ${outLength * 8 + bitCount} bits, which isn't a whole number of bytes.`);
  }
  if (outLength === 0) {
    throw new Error("The .fs file has no bitstream data.");
  }
  return out.slice(0, outLength);
}

/**
 * Return the bytes to upload for an FPGA image: a .fs file is packed into
 * binary, and anything else (a Gowin .bin) is returned unchanged. Generic so
 * an ArrayBuffer-backed input stays usable as a fetch/XHR BodyInit.
 */
export function normalizeFpgaImage<T extends ArrayBufferLike>(data: Uint8Array<T>): Uint8Array<T> | Uint8Array<ArrayBuffer> {
  return isGowinFsText(data) ? parseGowinFs(data) : data;
}

/** True when a file name ends in a bitstream extension the loader accepts. */
export function isFpgaBitstreamFilename(name: string): boolean {
  return /\.(bin|fs)$/i.test(name);
}
