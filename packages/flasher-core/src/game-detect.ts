// game-detect.ts — work out which Retrocade system a game file is for, from
// its header where the format has one and from its extension and size where
// it doesn't. Used when an owner drops a file on the Loader instead of
// picking a system first. System ROMs (Kickstart, TOS, Mac ROM, 1541 DOS)
// are recognised with identifyRom() and reported as BIOS, not games.
import { ARCADE_RECIPES, CORE_CATALOG, arcadeGames, type ArcadeGameEntry, type CoreCatalog, type CoreEntry, type GameType } from "./core-catalog.js";
import { matchRecipes, readZip, type RecipeMatch, type ZipFile } from "./arcade-rom.js";
import { identifyRom, type Confidence, type RomIdentity } from "./rom-detect.js";

export interface GameCandidate {
  core: CoreEntry;
  type: GameType;
  confidence: Confidence;
  /** Short reason, shown to the owner when they have to pick. */
  reason: string;
  /** Set for arcade zips: which game, and how much of its ROM set the zip(s) cover. */
  arcade?: { game: ArcadeGameEntry; match: RecipeMatch };
}

export type GameIdentity =
  | { kind: "game"; candidates: GameCandidate[] }
  | { kind: "bios"; rom: RomIdentity }
  | { kind: "unknown"; reason: string };

const KB = 1024;
const RANK: Record<Confidence, number> = { certain: 3, likely: 2, guess: 1 };

function ascii(d: Uint8Array, start: number, len: number): string {
  let s = "";
  for (let i = start; i < Math.min(start + len, d.length); i++) s += String.fromCharCode(d[i]);
  return s;
}

function extOf(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** SNES internal header: checksum and its complement add up to 0xFFFF at 0x7FDC (LoROM) or 0xFFDC (HiROM). */
export function snesHeaderOk(data: Uint8Array): boolean {
  const body = data.length % (32 * KB) === 512 ? data.subarray(512) : data;
  for (const base of [0x7fc0, 0xffc0]) {
    if (body.length < base + 0x20) continue;
    const complement = body[base + 0x1c] | (body[base + 0x1d] << 8);
    const checksum = body[base + 0x1e] | (body[base + 0x1f] << 8);
    if (((complement + checksum) & 0xffff) === 0xffff && checksum !== 0 && complement !== 0) return true;
  }
  return false;
}

const D64_SIZES = new Set([174848, 175531, 196608, 197376]);
const ADF_SIZE = 901120;
const NIB_SIZE = 232960;
const MAC_FLOPPY_SIZES = new Set([400 * KB, 800 * KB]);

interface Rule {
  coreId: string;
  confidence: Confidence;
  reason: string;
}

/** Rules that look inside the file; each returns a match or nothing. */
function contentRules(ext: string, data: Uint8Array): Rule[] {
  const hits: Rule[] = [];
  const size = data.length;
  if (ascii(data, 0, 4) === "NES\x1a") hits.push({ coreId: "nes", confidence: "certain", reason: "iNES header" });
  if (ascii(data, 0, 16) === "C64 CARTRIDGE   ") hits.push({ coreId: "c64", confidence: "certain", reason: "C64 cartridge header" });
  if (ascii(data, 0, 8) === "GCR-1541") hits.push({ coreId: "c64", confidence: "certain", reason: "G64 disk header" });
  if (ext === "d64" && D64_SIZES.has(size)) hits.push({ coreId: "c64", confidence: "certain", reason: "1541 disk image size" });
  if ((ext === "sfc" || ext === "smc") && snesHeaderOk(data)) hits.push({ coreId: "snes", confidence: "certain", reason: "SNES cartridge header" });
  if (ext === "adf" && size === ADF_SIZE) hits.push({ coreId: "amiga", confidence: "certain", reason: "Amiga floppy size" });
  if (ext === "nib" && size === NIB_SIZE) hits.push({ coreId: "apple2", confidence: "certain", reason: "Apple II nibble disk size" });
  if (ext === "dsk" && MAC_FLOPPY_SIZES.has(size)) hits.push({ coreId: "macplus", confidence: "certain", reason: "Mac 400/800 KB floppy size" });
  return hits;
}

/** Apple II 5.25" disk images in sector order (.dsk/.do/.po): the IIe core only takes .nib. */
const APPLE_SECTOR_DISK = 143360;
/** TRS-80 JV1 disks are whole tracks of 10 x 256-byte sectors. */
function looksLikeJv1(size: number): boolean {
  return size > 0 && size % 2560 === 0 && size / 2560 <= 80;
}

/**
 * Which system a file is for. "game" lists every system that could take it,
 * best first; the owner picks when the first two have the same confidence.
 */
export function identifyGame(fileName: string, data: Uint8Array, catalog: CoreCatalog = CORE_CATALOG): GameIdentity {
  const ext = extOf(fileName);

  // A system ROM recognised by its contents is never a game, whatever its name.
  // 1541 DOS ROMs are matched by name only ("guess"), so those need a ROM-like extension too.
  const rom = identifyRom(fileName, data);
  if (rom && (rom.confidence !== "guess" || ext === "rom" || ext === "bin")) return { kind: "bios", rom };

  if ((ext === "dsk" || ext === "do" || ext === "po") && data.length === APPLE_SECTOR_DISK) {
    return { kind: "unknown", reason: "This looks like an Apple II disk in .dsk/.po order. The Apple IIe core only takes .nib disks, so convert it to .nib first." };
  }

  if (ext === "zip") {
    let zip: ZipFile;
    try { zip = readZip(data); } catch (err) { return { kind: "unknown", reason: `${fileName}: ${err instanceof Error ? err.message : err}` }; }
    return identifyArcadeZips([zip], catalog);
  }

  const found = new Map<string, GameCandidate>();
  const add = (coreId: string, confidence: Confidence, reason: string) => {
    const core = catalog.cores.find((c) => c.id === coreId);
    if (!core) return;
    const type = core.games.find((g) => g.ext.includes(ext)) ?? core.games[0];
    const cur = found.get(coreId);
    if (!cur || RANK[confidence] > RANK[cur.confidence]) found.set(coreId, { core, type, confidence, reason });
  };

  for (const hit of contentRules(ext, data)) add(hit.coreId, hit.confidence, hit.reason);

  // Extension matches, narrowed by the sizes a type accepts. A .dsk is used by
  // several machines, so a non-Mac .dsk is only a guess at the TRS-80, and
  // only when its size fits whole JV1 tracks; a guess is never acted on
  // without the owner confirming the system.
  for (const core of catalog.cores) {
    for (const type of core.games) {
      if (!type.ext.includes(ext)) continue;
      if (type.sizes && !type.sizes.includes(data.length)) continue;
      if (type.maxSize && data.length > type.maxSize) continue;
      if (ext === "dsk" && core.id === "trs80") {
        if (looksLikeJv1(data.length)) add(core.id, "guess", "TRS-80 disk size (.dsk is shared with other machines)");
        continue;
      }
      add(core.id, "likely", `.${ext} file`);
    }
  }

  const candidates = [...found.values()].sort((a, b) => RANK[b.confidence] - RANK[a.confidence]);
  if (!candidates.length) {
    return { kind: "unknown", reason: ext ? `No Retrocade core takes .${ext} files.` : "The file has no extension, so its system can't be told." };
  }
  // A certain content match beats extension-only guesses for other systems.
  if (candidates[0].confidence === "certain") {
    return { kind: "game", candidates: candidates.filter((c) => c.confidence === "certain") };
  }
  return { kind: "game", candidates };
}

/**
 * True when the owner has to choose or confirm the system before anything
 * happens on the board: the best two candidates are equally sure, or the best
 * is only a guess.
 */
export function needsSystemChoice(id: GameIdentity): boolean {
  if (id.kind !== "game") return false;
  if (id.candidates[0].confidence === "guess") return true;
  return id.candidates.length > 1 && id.candidates[0].confidence === id.candidates[1].confidence;
}

/**
 * Which arcade game(s) one or more MAME zips are for. Looks only at the CRC32 values in the
 * zips' file lists, so nothing is unpacked. A set can be spread over several zips (Galaga's
 * namco51 and namco54), so the owner may give all of them together.
 */
export function identifyArcadeZips(zips: ZipFile[], catalog: CoreCatalog = CORE_CATALOG): GameIdentity {
  const core = catalog.cores.find((c) => c.arcade);
  if (!core) return { kind: "unknown", reason: "This Loader has no arcade cores." };
  const games = arcadeGames(core);
  const byId = new Map(games.map((g) => [g.id, g]));
  const matches = matchRecipes(games.map((g) => ARCADE_RECIPES[g.id]).filter(Boolean), zips);
  if (!matches.length) {
    return { kind: "unknown", reason: "None of the files in this zip belong to an arcade game the Retrocade cores can run (checked by CRC32, so zip and file names don't matter). A different MAME version of the set may have other files." };
  }
  const type = core.games[0];
  const candidates: GameCandidate[] = matches.map((m) => {
    const game = byId.get(m.recipe.rom_file.replace(/\.rom$/, ""))!;
    const confidence: Confidence = m.missing.length === 0 ? "certain" : m.found * 2 >= m.needed ? "likely" : "guess";
    const reason = m.missing.length === 0
      ? `${game.name}: all ${m.needed} ROM files found`
      : `${game.name}: ${m.found} of ${m.needed} ROM files found (missing ${m.missing.join(", ")})`;
    return { core, type, confidence, reason, arcade: { game, match: m } };
  });
  const complete = candidates.filter((c) => c.confidence === "certain");
  return { kind: "game", candidates: complete.length ? complete : candidates };
}
