// system-roms.ts — the system ROMs that live in the Retrocade's SPI flash
// (Kickstart, TOS, Mac ROM, 1541 DOS), where each goes, and how to check a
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
  check?: "kickstart" | "macplus" | "none";
  help: string;
}

/** Lowest address the resident loader accepts for data writes today. */
export const LOADER_DATA_FLASH_FLOOR = 0x200000;

const KB = 1024;

export const SYSTEM_ROM_SLOTS: RomSlot[] = [
  { id: "ks31", group: "Amiga (NanoMig)", label: "Kickstart 3.1", addr: 0x400000, sizes: [512 * KB], check: "kickstart",
    help: "512 KB, the default. Decrypted ROM only." },
  { id: "ks13", group: "Amiga (NanoMig)", label: "Kickstart 1.3", addr: 0x700000, sizes: [256 * KB, 512 * KB], check: "kickstart",
    copies: { [256 * KB]: [0x740000] },
    help: "256 KB (written twice, as NanoMig expects) or the 512 KB HDD-boot ROM." },
  { id: "ks32", group: "Amiga (NanoMig)", label: "Kickstart 3.2", addr: 0x780000, sizes: [512 * KB], check: "kickstart",
    help: "512 KB." },
  { id: "mac", group: "Macintosh (NanoMac)", label: "Mac Plus ROM", addr: 0x480000, sizes: [128 * KB], check: "macplus",
    help: "128 KB plusrom.bin." },
  { id: "tos-st", group: "Atari ST (MiSTeryNano)", label: "TOS, ST (e.g. 1.04)", addr: 0x100000, sizes: [192 * KB, 256 * KB], check: "none",
    help: "192 KB TOS or 256 KB EmuTOS." },
  { id: "tos-ste", group: "Atari ST (MiSTeryNano)", label: "TOS, STE (e.g. 1.62)", addr: 0x140000, sizes: [192 * KB, 256 * KB], check: "none",
    help: "192 KB TOS or 256 KB EmuTOS." },
  { id: "tos-st2", group: "Atari ST (MiSTeryNano)", label: "TOS, secondary ST (e.g. 2.06)", addr: 0x180000, sizes: [192 * KB, 256 * KB], check: "none",
    help: "Optional second ST ROM." },
  { id: "tos-ste2", group: "Atari ST (MiSTeryNano)", label: "TOS, secondary STE (e.g. 2.06)", addr: 0x1c0000, sizes: [192 * KB, 256 * KB], check: "none",
    help: "Optional second STE ROM." },
  { id: "c64-dolphin", group: "Commodore 64 (C64Nano) 1541 DOS", label: "Dolphin DOS 2", addr: 0x200000, sizes: [32 * KB], check: "none",
    help: "32 KB, the default drive ROM." },
  { id: "c64-cbm", group: "Commodore 64 (C64Nano) 1541 DOS", label: "CBM DOS 2.6", addr: 0x20c000, sizes: [16 * KB], check: "none",
    help: "16 KB, the stock 1541 ROM." },
  { id: "c64-speed", group: "Commodore 64 (C64Nano) 1541 DOS", label: "SpeedDOS Plus", addr: 0x214000, sizes: [16 * KB], check: "none",
    help: "16 KB, optional." },
  { id: "c64-jiffy", group: "Commodore 64 (C64Nano) 1541 DOS", label: "JiffyDOS", addr: 0x21c000, sizes: [16 * KB], check: "none",
    help: "16 KB, optional." },
];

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
  const writes: RomWrite[] = [];
  if (!errors.length) {
    writes.push({ addr: slot.addr, data });
    for (const a of slot.copies?.[data.length] ?? []) writes.push({ addr: a, data });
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
