// system-roms.ts — the system ROMs that live in the Retrocade's SPI flash
// (Kickstart, TOS, Mac ROM, 1541 DOS, TRS-80 Level II), where each goes, and how to check a
// user's file before it is written. Addresses follow the upstream MiSTle-Dev
// install instructions; the canonical table is retrocade-hardware/
// flash-memory-map.md in papilio-works. Game ROMs never go here, they live
// on the SD card. ROM files are supplied by the user and never leave the
// browser except to the board.
import type { OtaPoster, OtaProgressCallback } from "./ota.js";
import { OTA_PORT } from "./ota.js";

export interface RomSlot {
  id: string;
  group: string;
  label: string;
  /** Flash byte address the first copy is written to. */
  addr: number;
  /** Extra addresses that get an identical copy, per accepted size. */
  copies?: Record<number, number[]>;
  /** Accepted file sizes in bytes. */
  sizes: number[];
  check?: "kickstart" | "macplus" | "trs80" | "none";
  /** The slot is this long in flash; a shorter accepted file is padded with 0xFF (like an empty socket). */
  padTo?: number;
  help: string;
  /** What to look for: the file that belongs in this slot. */
  want: string;
}

/** Lowest address the resident loader accepts for data writes today. */
export const LOADER_DATA_FLASH_FLOOR = 0x200000;

const KB = 1024;

export const SYSTEM_ROM_SLOTS: RomSlot[] = [
  { id: "ks31", group: "Amiga (NanoMig)", label: "Kickstart 3.1", addr: 0x400000, sizes: [512 * KB], check: "kickstart",
    help: "512 KB, the default. Decrypted ROM only.",
    want: "Kickstart v3.1 rev 40.63 (A500/A600/A2000), 512 KB, decrypted." },
  { id: "ks13", group: "Amiga (NanoMig)", label: "Kickstart 1.3", addr: 0x700000, sizes: [256 * KB, 512 * KB], check: "kickstart",
    copies: { [256 * KB]: [0x740000] },
    help: "256 KB (written twice, as NanoMig expects) or the 512 KB HDD-boot ROM.",
    want: "Kickstart v1.3 rev 34.5 (A500/A1000/A2000), 256 KB, or the 512 KB HDD-boot 1.3." },
  { id: "ks32", group: "Amiga (NanoMig)", label: "Kickstart 3.2", addr: 0x780000, sizes: [512 * KB], check: "kickstart",
    help: "512 KB.",
    want: "Kickstart v3.2, 512 KB, decrypted." },
  { id: "mac", group: "Macintosh (NanoMac)", label: "Mac Plus ROM", addr: 0x480000, sizes: [128 * KB], check: "macplus",
    help: "128 KB plusrom.bin.",
    want: "Mac Plus ROM (plusrom.bin), 128 KB. Version 3 \"Loud Harmonicas\" (4D1F8172) is the usual one." },
  { id: "tos-st", group: "Atari ST (MiSTeryNano)", label: "TOS, ST (e.g. 1.04)", addr: 0x100000, sizes: [192 * KB, 256 * KB], check: "none",
    help: "192 KB TOS or 256 KB EmuTOS.",
    want: "Atari TOS 1.04 for the ST (192 KB), or EmuTOS 256 KB (free)." },
  { id: "tos-ste", group: "Atari ST (MiSTeryNano)", label: "TOS, STE (e.g. 1.62)", addr: 0x140000, sizes: [192 * KB, 256 * KB], check: "none",
    help: "192 KB TOS or 256 KB EmuTOS.",
    want: "Atari TOS 1.62 for the STE (192 KB), or EmuTOS 256 KB (free)." },
  { id: "tos-st2", group: "Atari ST (MiSTeryNano)", label: "TOS, secondary ST (e.g. 2.06)", addr: 0x180000, sizes: [192 * KB, 256 * KB], check: "none",
    help: "Optional second ST ROM.",
    want: "Atari TOS 2.06, 256 KB. Optional second ROM." },
  { id: "tos-ste2", group: "Atari ST (MiSTeryNano)", label: "TOS, secondary STE (e.g. 2.06)", addr: 0x1c0000, sizes: [192 * KB, 256 * KB], check: "none",
    help: "Optional second STE ROM.",
    want: "Atari TOS 2.06, 256 KB. Optional second ROM." },
  { id: "c64-dolphin", group: "Commodore 64 (C64Nano) 1541 DOS", label: "Dolphin DOS 2", addr: 0x200000, sizes: [32 * KB], check: "none",
    help: "32 KB, the default drive ROM.",
    want: "Dolphin DOS 2.0 for the 1541, 32 KB. The default drive ROM." },
  { id: "c64-cbm", group: "Commodore 64 (C64Nano) 1541 DOS", label: "CBM DOS 2.6", addr: 0x20c000, sizes: [16 * KB], check: "none",
    help: "16 KB, the stock 1541 ROM.",
    want: "Commodore 1541 DOS 2.6 (CBM DOS), 16 KB." },
  { id: "c64-speed", group: "Commodore 64 (C64Nano) 1541 DOS", label: "SpeedDOS Plus", addr: 0x214000, sizes: [16 * KB], check: "none",
    help: "16 KB, optional.",
    want: "SpeedDOS Plus for the 1541, 16 KB. Optional." },
  { id: "c64-jiffy", group: "Commodore 64 (C64Nano) 1541 DOS", label: "JiffyDOS", addr: 0x21c000, sizes: [16 * KB], check: "none",
    help: "16 KB, optional.",
    want: "JiffyDOS 1541 ROM, 16 KB. Optional." },
  { id: "trs80", group: "TRS-80 Model I (TRS80Nano)", label: "TRS-80 Model I Level II ROM", addr: 0x220000, sizes: [12 * KB, 14 * KB], check: "trs80", padTo: 16 * KB,
    help: "12 or 14 KB Level II ROM, padded to 16 KB. TRS80Nano boots from it at power-up; a ROM on the SD card still wins.",
    want: "TRS-80 Model I Level II BASIC ROM, 12 KB (or 14 KB with the extra 2 KB)." },
];

/** The Model I ROM starts with DI (0xF3). */
export const TRS80_FIRST_BYTE = 0xf3;

export function findSlot(id: string): RomSlot | undefined {
  return SYSTEM_ROM_SLOTS.find((s) => s.id === id);
}

/** Kickstart checksum: all big-endian 32 bit words added with end-around carry give 0xFFFFFFFF. */
export function kickstartChecksumOk(data: Uint8Array): boolean {
  if (data.length % 4) return false;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    total += v.getUint32(i, false);
    if (total > 0xffffffff) total = (total & 0xffffffff) + 1;
  }
  return total === 0xffffffff;
}

/** Mac Plus ROM checksum: first 4 bytes hold the sum of all big-endian 16 bit words after them (mod 2^32). */
export function macPlusChecksum(data: Uint8Array): { stored: number; computed: number } {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let sum = 0;
  for (let i = 4; i + 1 < data.length; i += 2) sum = (sum + v.getUint16(i, false)) >>> 0;
  return { stored: v.getUint32(0, false), computed: sum };
}

export interface RomWrite { addr: number; data: Uint8Array }
export interface RomCheck { ok: boolean; errors: string[]; warnings: string[]; writes: RomWrite[] }

const ENCRYPTED_MAGIC = "AMIROMTYPE1";

export function checkSystemRom(slot: RomSlot, data: Uint8Array): RomCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!slot.sizes.includes(data.length)) {
    errors.push(`Wrong size: ${data.length} bytes. This slot takes ${slot.sizes.map((s) => `${s / KB} KB`).join(" or ")}.`);
  }
  if (slot.check === "kickstart" && data.length >= ENCRYPTED_MAGIC.length &&
      new TextDecoder("latin1").decode(data.subarray(0, ENCRYPTED_MAGIC.length)) === ENCRYPTED_MAGIC) {
    errors.push("This is an encrypted Cloanto ROM (Amiga Forever). It cannot be used; use a decrypted ROM or your own dump.");
  } else if (slot.check === "kickstart" && slot.sizes.includes(data.length) && !kickstartChecksumOk(data)) {
    errors.push("The Kickstart checksum is wrong. The file is damaged, patched or not a Kickstart ROM.");
  }
  if (slot.check === "macplus" && slot.sizes.includes(data.length)) {
    const { stored, computed } = macPlusChecksum(data);
    if (stored !== computed) {
      errors.push(`The ROM checksum is wrong: the file says ${stored.toString(16).toUpperCase()}, the contents add up to ${computed.toString(16).toUpperCase()}.`);
    }
  }
  if (slot.check === "trs80" && slot.sizes.includes(data.length) && data[0] !== TRS80_FIRST_BYTE) {
    errors.push(`This does not look like a TRS-80 Model I ROM: it should start with 0xF3 (DI), this starts with 0x${(data[0] ?? 0).toString(16).toUpperCase().padStart(2, "0")}.`);
  }
  let body = data;
  if (slot.padTo && data.length < slot.padTo) {
    body = new Uint8Array(slot.padTo).fill(0xff);
    body.set(data);
  }
  const writes: RomWrite[] = [];
  if (!errors.length) {
    writes.push({ addr: slot.addr, data: body });
    for (const a of slot.copies?.[data.length] ?? []) writes.push({ addr: a, data: body });
  }
  return { ok: errors.length === 0, errors, warnings, writes };
}

/** True if the resident loader can write this address (older loaders refuse below 0x200000). */
export function loaderCanWrite(addr: number, floor: number = LOADER_DATA_FLASH_FLOOR): boolean {
  return addr >= floor;
}

/** POST /fpga-flash-write?addr=0x… on the resident loader (4 KB aligned, CRC-verified, read back). */
export async function writeFlashOta(
  poster: OtaPoster,
  ip: string,
  addr: number,
  body: BodyInit,
  onProgress: OtaProgressCallback,
  options: { port?: number; reset?: boolean } = {}
): Promise<string> {
  if (addr % 0x1000) throw new Error(`Flash address 0x${addr.toString(16)} is not 4 KB aligned.`);
  const reset = options.reset === false ? "&reset=0" : "";
  const url = `http://${ip}:${options.port ?? OTA_PORT}/fpga-flash-write?addr=0x${addr.toString(16)}${reset}`;
  return poster.post(url, body, onProgress);
}
