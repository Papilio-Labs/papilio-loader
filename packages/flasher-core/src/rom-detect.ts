// rom-detect.ts — work out which system ROM slot a file belongs to from its
// contents (Kickstart version field, Mac ROM checksum, TOS header), with file
// names only as a hint for the 1541 DOS ROMs, which have no usable signature.
// Used by the Board Recovery page to match a whole ROM folder at once.
import { SYSTEM_ROM_SLOTS, checkSystemRom, findSlot, kickstartChecksumOk, macPlusChecksum, type RomCheck, type RomSlot } from "./system-roms.js";

export type Confidence = "certain" | "likely" | "guess";

export interface RomIdentity {
  /** Human readable, e.g. "Kickstart 3.1 (40.63)". */
  label: string;
  /** Slots this file can fill, in order (a TOS 2.06 file fills both secondary slots). */
  slotIds: string[];
  confidence: Confidence;
  /** Why it was not matched, or something the user should know. */
  note?: string;
}

const KB = 1024;
/** Only files of these sizes are worth reading when scanning a folder. */
export const CANDIDATE_SIZES = new Set([16 * KB, 32 * KB, 128 * KB, 192 * KB, 256 * KB, 512 * KB]);

function u16(d: Uint8Array, o: number): number { return (d[o] << 8) | d[o + 1]; }
function u32(d: Uint8Array, o: number): number { return ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0; }
function ascii(d: Uint8Array, start: number, end: number): string {
  let s = "";
  for (let i = start; i < Math.min(end, d.length); i++) s += String.fromCharCode(d[i]);
  return s;
}

const KICKSTART_NAMES: Record<number, string> = { 31: "1.0", 33: "1.2", 34: "1.3", 37: "2.04", 38: "2.05", 39: "3.0", 40: "3.1", 45: "3.1.4", 46: "3.1.4", 47: "3.2" };
const MAC_ROMS: Record<number, string> = { 0x4d1eeee1: "Mac Plus ROM v1", 0x4d1eeae1: "Mac Plus ROM v2", 0x4d1f8172: "Mac Plus ROM v3" };
const TOS_VERSIONS: Record<number, { name: string; slots: string[] }> = {
  0x0100: { name: "TOS 1.00", slots: ["tos-st"] },
  0x0102: { name: "TOS 1.02", slots: ["tos-st"] },
  0x0104: { name: "TOS 1.04", slots: ["tos-st"] },
  0x0106: { name: "TOS 1.06", slots: ["tos-ste"] },
  0x0162: { name: "TOS 1.62", slots: ["tos-ste"] },
  0x0206: { name: "TOS 2.06", slots: ["tos-st2", "tos-ste2"] },
};

export function identifyRom(fileName: string, data: Uint8Array): RomIdentity | null {
  const size = data.length;
  const name = fileName.toLowerCase();

  if (size >= 11 && ascii(data, 0, 11) === "AMIROMTYPE1") {
    return { label: "Encrypted Amiga Forever ROM", slotIds: [], confidence: "certain",
      note: "Encrypted Cloanto ROM. It cannot be used; use a decrypted ROM or your own dump." };
  }

  // Amiga Kickstart: size, end-around-carry checksum, then the exec version word at offset 12.
  if ((size === 256 * KB || size === 512 * KB) && kickstartChecksumOk(data)) {
    const major = u16(data, 12);
    const rev = u16(data, 14);
    const ver = KICKSTART_NAMES[major];
    const label = `Kickstart ${ver ?? `v${major}`} (${major}.${rev})`;
    if (major === 40 && size === 512 * KB) return { label, slotIds: ["ks31"], confidence: "certain" };
    if (major === 47 && size === 512 * KB) return { label, slotIds: ["ks32"], confidence: "certain" };
    if (major === 34) return { label, slotIds: ["ks13"], confidence: "certain" };
    return { label, slotIds: [], confidence: "certain", note: `No slot for ${label}; NanoMig uses Kickstart 1.3, 3.1 or 3.2.` };
  }

  // Mac Plus ROM
  if (size === 128 * KB) {
    const { stored, computed } = macPlusChecksum(data);
    if (stored === computed) {
      return { label: MAC_ROMS[stored] ?? "Mac ROM", slotIds: MAC_ROMS[stored] ? ["mac"] : [], confidence: MAC_ROMS[stored] ? "certain" : "likely",
        note: MAC_ROMS[stored] ? undefined : "A valid Mac ROM, but not a known Plus ROM; NanoMac needs a Plus ROM." };
    }
  }

  // Atari ST: EmuTOS (free) or Atari TOS with a version word after the 0x60xx branch.
  if (size === 192 * KB || size === 256 * KB || size === 512 * KB) {
    if (size === 256 * KB && ascii(data, 0, size).includes("EmuTOS")) {
      return { label: "EmuTOS 256 KB", slotIds: ["tos-st", "tos-ste"], confidence: "likely",
        note: "EmuTOS runs on both ST and STE, so it is offered for both slots." };
    }
    if (data[0] === 0x60) {
      const tos = TOS_VERSIONS[u16(data, 2)];
      if (tos) return { label: tos.name, slotIds: tos.slots, confidence: "certain" };
      return { label: `Atari TOS 0x${u16(data, 2).toString(16)}`, slotIds: [], confidence: "likely", note: "This TOS version has no slot (MiSTeryNano supports ST and STE TOS)." };
    }
  }

  // TRS-80 Model I Level II ROM: 12 or 14 KB, starts with DI (0xF3). Size and first byte are all there is to go on.
  if ((size === 12 * KB || size === 14 * KB) && data[0] === 0xf3) {
    return { label: `TRS-80 Model I ROM (${size / KB} KB)`, slotIds: ["trs80"], confidence: /trs|l2|level/.test(name) ? "likely" : "guess",
      note: "Matched by size and the first byte (DI) only." };
  }

  // C64 1541 DOS ROMs have no header: size plus the file name.
  if (size === 32 * KB || size === 16 * KB) {
    if (/dolphin/.test(name) && size === 32 * KB) return { label: "Dolphin DOS 2 (by file name)", slotIds: ["c64-dolphin"], confidence: "likely" };
    if (/jiffy/.test(name) && size === 16 * KB) return { label: "JiffyDOS (by file name)", slotIds: ["c64-jiffy"], confidence: "likely" };
    if (/speed/.test(name) && size === 16 * KB) return { label: "SpeedDOS Plus (by file name)", slotIds: ["c64-speed"], confidence: "likely" };
    if (/(cbm|1541|325302|901229|dos2\.?6)/.test(name) && size === 16 * KB) return { label: "CBM 1541 DOS (by file name)", slotIds: ["c64-cbm"], confidence: "guess",
      note: "Matched by name and size only." };
  }
  return null;
}

export interface ScannedFile { path: string; data: Uint8Array }
export interface Assignment { slot: RomSlot; file: ScannedFile; identity: RomIdentity; check: RomCheck; alsoFound: string[] }
export interface FolderPlan {
  assignments: Assignment[];
  /** Files that look like ROMs but could not be used, with the reason. */
  notUsed: { path: string; reason: string }[];
  /** Slots nothing was found for. */
  missing: RomSlot[];
}

const RANK: Record<Confidence, number> = { certain: 3, likely: 2, guess: 1 };

export function planRomFolder(files: ScannedFile[]): FolderPlan {
  const best = new Map<string, { file: ScannedFile; identity: RomIdentity; rank: number; others: string[] }>();
  const notUsed: { path: string; reason: string }[] = [];
  for (const file of files) {
    const identity = identifyRom(file.path.split("/").pop() ?? file.path, file.data);
    if (!identity) continue;
    if (!identity.slotIds.length) { notUsed.push({ path: file.path, reason: `${identity.label}: ${identity.note ?? "no slot"}` }); continue; }
    for (const id of identity.slotIds) {
      const rank = RANK[identity.confidence];
      const cur = best.get(id);
      const depth = (f: ScannedFile) => f.path.split("/").length;
      if (!cur) best.set(id, { file, identity, rank, others: [] });
      else if (rank > cur.rank || (rank === cur.rank && depth(file) < depth(cur.file))) {
        // better confidence wins; on a tie the file nearest the top of the folder wins
        best.set(id, { file, identity, rank, others: [...cur.others, cur.file.path] });
      } else cur.others.push(file.path);
    }
  }
  const assignments: Assignment[] = [];
  const missing: RomSlot[] = [];
  for (const slot of SYSTEM_ROM_SLOTS) {
    const hit = best.get(slot.id);
    if (!hit) { missing.push(slot); continue; }
    const check = checkSystemRom(slot, hit.file.data);
    if (!check.ok) { notUsed.push({ path: hit.file.path, reason: check.errors.join(" ") }); missing.push(slot); continue; }
    assignments.push({ slot, file: hit.file, identity: hit.identity, check, alsoFound: hit.others });
  }
  return { assignments, notUsed, missing };
}

export { findSlot };
