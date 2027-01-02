// zip-game.ts — games inside zips (and .gz / .adz) for every core. A zip is
// looked at in this order:
//   1. an arcade MAME set, matched by CRC32 from the zip's file list (MAME
//      parts often end .bin, which the Atari 2600 core would also take);
//   2. otherwise the files a core takes (by extension and size), leaving out
//      folders, __MACOSX/, dot files, readmes and art. Only the chosen file is
//      unpacked, then the usual identifyGame() header and BIOS checks run on it.
// Several disks of one system are loaded together (Disk 1 first); several
// cartridges, or files for different systems, are listed for the owner to pick.
import { CORE_CATALOG, gameExtensions, type CoreCatalog, type CoreEntry, type GameType } from "./core-catalog.js";
import { identifyArcadeZips, identifyGame, needsSystemChoice, type GameIdentity } from "./game-detect.js";
import { CANDIDATE_SIZES, identifyRom, type RomIdentity } from "./rom-detect.js";
import { sdSafeFileName } from "./rom-name.js";
import { gunzipData, isGzip, zipEntryData, zipEntryProblem, type ZipEntry, type ZipFile } from "./zip.js";

const MB = 1024 * 1024;
/** Largest single file this unpacks, and largest total a zip may claim. */
export const MAX_ZIP_FILE_BYTES = 64 * MB;
export const MAX_ZIP_TOTAL_BYTES = 256 * MB;

const UNZIP_FIRST = "Unzip this one first and drop the image itself.";

/** Disk formats: several of these in one zip are the disks of one game. */
const DISK_EXTS = new Set(["d64", "g64", "adf", "st", "dsk", "nib", "jv1", "do", "po", "atr", "xfd"]);

export interface ZipChoice {
  /** The file's path inside the zip; pass it back as innerFile to load it. */
  entry: string;
  size: number;
  /** Ids of the cores that take a file with this extension and size. */
  coreIds: string[];
}

export interface UnpackedGame {
  /** Path inside the zip. */
  innerName: string;
  /** The name it is saved under on the SD card (inner base name through sdSafeFileName). */
  storedName: string;
  data: Uint8Array;
}

export type ZipIdentity =
  /** An arcade MAME set: carry on with identity.candidates[].arcade, like loose arcade zips. */
  | { kind: "arcade"; identity: GameIdentity }
  /** One game file, unpacked, with identifyGame's verdict on it (check needsSystemChoice). */
  | ({ kind: "game"; identity: GameIdentity } & UnpackedGame)
  /** Several disks of one system, in disk order (natural sort, Disk 10 after Disk 9). */
  | { kind: "disks"; core: CoreEntry; type: GameType; disks: UnpackedGame[]; identity: GameIdentity }
  /** Several loadable files: the owner picks one. */
  | { kind: "choose"; options: ZipChoice[]; reason: string }
  | ({ kind: "bios"; rom: RomIdentity } & Omit<UnpackedGame, "data">)
  | { kind: "unknown"; reason: string };

const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;
const extOf = (path: string) => {
  const b = baseName(path);
  const dot = b.lastIndexOf(".");
  return dot > 0 ? b.slice(dot + 1).toLowerCase() : "";
};

const ART_OR_DOC = new Set(["txt", "nfo", "diz", "png", "jpg", "jpeg", "gif", "bmp", "pdf", "htm", "html", "url", "xml", "json", "sfv", "md5", "ini", "cfg", "log", "doc", "rtf", "webp", "ico", "db"]);
const README_NAME = /^(read[ _-]?me|file_id|licen[cs]e|changelog|changes|about|info|instructions?|manual|cover|box|screenshot|screen)\b/i;

/** Files in a zip that are never the game: folders' junk, Mac metadata, dot files, readmes, art. */
export function isIgnoredZipFile(path: string): boolean {
  if (/(^|\/)__MACOSX\//.test(path)) return true;
  const base = baseName(path);
  if (base.startsWith(".")) return true;
  if (ART_OR_DOC.has(extOf(base))) return true;
  const stem = base.replace(/\.[^.]*$/, "");
  // .md is also a Mega Drive ROM, so it only counts as a document when it is named like one.
  return (!extOf(base) || extOf(base) === "md") && README_NAME.test(stem);
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const naturalCompare = (a: string, b: string) => collator.compare(baseName(a), baseName(b)) || collator.compare(a, b);

/** Cores (not arcade) that take a file with this extension and size, from the catalog alone. */
function coresFor(ext: string, size: number, catalog: CoreCatalog): { core: CoreEntry; type: GameType }[] {
  const out: { core: CoreEntry; type: GameType }[] = [];
  for (const core of catalog.cores) {
    if (core.arcade) continue;
    for (const type of core.games) {
      if (!type.ext.includes(ext)) continue;
      if (type.sizes && !type.sizes.includes(size)) continue;
      if (type.maxSize && size > type.maxSize) continue;
      out.push({ core, type });
      break;
    }
  }
  return out;
}

const unknown = (reason: string): ZipIdentity => ({ kind: "unknown", reason });

function describeEntries(entries: ZipEntry[]): string {
  const names = entries.map((e) => baseName(e.name));
  if (!names.length) return "nothing";
  return names.slice(0, 8).join(", ") + (names.length > 8 ? ` and ${names.length - 8} more` : "");
}

async function unpack(zip: ZipFile, entry: ZipEntry): Promise<UnpackedGame> {
  const data = await zipEntryData(zip, entry);
  return { innerName: entry.name, storedName: sdSafeFileName(baseName(entry.name)), data };
}

/** What identifyGame says about one unpacked file, as a ZipIdentity when it is a BIOS or unknown. */
function verdict(file: UnpackedGame, catalog: CoreCatalog): { stop: ZipIdentity } | { identity: GameIdentity & { kind: "game" } } {
  const id = identifyGame(baseName(file.innerName), file.data, catalog);
  if (id.kind === "bios") return { stop: { kind: "bios", rom: id.rom, innerName: file.innerName, storedName: file.storedName } };
  if (id.kind === "unknown") return { stop: unknown(`${baseName(file.innerName)}: ${id.reason}`) };
  return { identity: id };
}

export interface IdentifyZipOptions {
  /** Load this file of the zip (a path from a "choose" answer) and nothing else. */
  innerFile?: string;
  /**
   * The system the owner picked (a card's "Load a game", MCP core=): when the zip holds files for it, only those
   * count, so a collection zip with games for several systems still loads the one for this system.
   */
  forCore?: CoreEntry;
  catalog?: CoreCatalog;
}

/**
 * What a dropped zip (or several zips, for a multi-zip arcade set) holds and
 * how to load it. Nothing is unpacked until it is clear which file is wanted,
 * and the size limits are checked from the zip's file list first.
 */
export async function identifyZip(fileName: string, zips: ZipFile[], opts: IdentifyZipOptions = {}): Promise<ZipIdentity> {
  const catalog = opts.catalog ?? CORE_CATALOG;
  try {
    if (!opts.innerFile) {
      const arcade = identifyArcadeZips(zips, catalog);
      if (arcade.kind === "game") return { kind: "arcade", identity: arcade };
    }
    if (zips.length !== 1) return unknown("Drop one zip at a time. Several zips only work together for an arcade game's MAME set, and these don't match one.");
    return await identifyConsoleZip(fileName, zips[0], opts.innerFile, catalog, opts.forCore);
  } catch (err) {
    return unknown(`${fileName}: ${err instanceof Error ? err.message : err}`);
  }
}

async function identifyConsoleZip(fileName: string, zip: ZipFile, innerFile: string | undefined, catalog: CoreCatalog, forCore?: CoreEntry): Promise<ZipIdentity> {
  const total = zip.entries.reduce((n, e) => n + e.size, 0);
  if (total > MAX_ZIP_TOTAL_BYTES) {
    return unknown(`${fileName} unpacks to ${Math.round(total / MB)} MB, more than the ${MAX_ZIP_TOTAL_BYTES / MB} MB this page opens from one zip. ${UNZIP_FIRST}`);
  }
  if (!zip.entries.length) return unknown(`${fileName} is empty.`);

  const usable = zip.entries.filter((e) => !isIgnoredZipFile(e.name));
  let wanted = usable;
  if (innerFile) {
    // By path, or by file name alone when that is unique (the MCP zip_entry form).
    wanted = zip.entries.filter((e) => e.name === innerFile);
    if (!wanted.length) {
      const byBase = zip.entries.filter((e) => baseName(e.name) === innerFile);
      if (byBase.length === 1) wanted = byBase;
    }
    if (!wanted.length) return unknown(`${fileName} has no file called ${innerFile}. It holds: ${describeEntries(usable)}.`);
  }

  // Files a core takes, by extension and size from the zip's own file list.
  const cands: { entry: ZipEntry; ext: string; cores: ReturnType<typeof coresFor> }[] = [];
  let tooBig: ZipEntry | undefined;
  let tooBigForCore: ZipEntry | undefined;
  for (const entry of wanted) {
    const ext = extOf(entry.name);
    if (!ext || ext === "zip") continue;
    const cores = coresFor(ext, entry.size, catalog);
    if (!cores.length) {
      if (catalog.cores.some((c) => !c.arcade && c.games.some((g) => g.ext.includes(ext)))) tooBigForCore ??= entry;
      continue;
    }
    if (entry.size > MAX_ZIP_FILE_BYTES) { tooBig ??= entry; continue; }
    cands.push({ entry, ext, cores });
  }

  if (forCore && !innerFile) {
    const mine = cands.filter((c) => c.cores.some((x) => x.core.id === (forCore.variantOf ?? forCore.id)));
    if (mine.length) cands.splice(0, cands.length, ...mine);
  }

  if (!cands.length) {
    if (tooBig) return unknown(`${baseName(tooBig.name)} unpacks to ${Math.round(tooBig.size / MB)} MB, more than the ${MAX_ZIP_FILE_BYTES / MB} MB this page opens from a zip. ${UNZIP_FIRST}`);
    // A system ROM (Kickstart, TOS, Mac ROM) is not a game: report it as BIOS.
    const probes = wanted.filter((e) => /^(rom|bin|img|)$/.test(extOf(e.name)) && CANDIDATE_SIZES.has(e.size) && !zipEntryProblem(e)).slice(0, 4);
    for (const entry of probes) {
      const file = await unpack(zip, entry);
      const rom = identifyRom(baseName(entry.name), file.data);
      if (rom && rom.confidence !== "guess") return { kind: "bios", rom, innerName: file.innerName, storedName: file.storedName };
    }
    const nested = zip.entries.find((e) => /\.(zip|7z|rar|gz|tar|lzh|lha)$/i.test(e.name));
    if (nested) return unknown(`${fileName} holds another archive (${baseName(nested.name)}). Unzip it first and drop what's inside.`);
    if (tooBigForCore) return unknown(`${baseName(tooBigForCore.name)} is the wrong size for the core that takes .${extOf(tooBigForCore.name)} files.`);
    return unknown(`${fileName} holds ${describeEntries(usable.length ? usable : zip.entries)}, and no Retrocade core takes ${usable.length === 1 ? "that" : "those"}. Cores take: ${[...new Set(catalog.cores.filter((c) => !c.arcade).flatMap(gameExtensions))].map((e) => "." + e).join(" ")}.`);
  }

  // Several .bin files and other unknown parts: a MAME set no arcade core has, not a 2600 cartridge.
  if (!innerFile && cands.every((c) => c.ext === "bin") && usable.length > cands.length) {
    return unknown(`${fileName} looks like a MAME arcade set (${describeEntries(usable)}), but its files match no game the Retrocade arcade cores run (checked by CRC32). It was not loaded as an Atari 2600 cartridge.`);
  }

  if (cands.length === 1) return singleFile(zip, cands[0].entry, catalog);

  const options = (): ZipChoice[] => cands.map((c) => ({ entry: c.entry.name, size: c.entry.size, coreIds: c.cores.map((x) => x.core.id) }));
  const names = describeEntries(cands.map((c) => c.entry));

  if (cands.every((c) => DISK_EXTS.has(c.ext))) {
    const sorted = [...cands].sort((a, b) => naturalCompare(a.entry.name, b.entry.name));
    const disks: UnpackedGame[] = [];
    const cores = new Set<string>();
    let first: (GameIdentity & { kind: "game" }) | undefined;
    for (const c of sorted) {
      const file = await unpack(zip, c.entry);
      const v = verdict(file, catalog);
      if ("stop" in v) return v.stop;
      if (needsSystemChoice(v.identity)) cores.add("?"); else cores.add(v.identity.candidates[0].core.id);
      first ??= v.identity;
      disks.push(file);
    }
    if (cores.size === 1 && !cores.has("?")) {
      const core = first!.candidates[0].core;
      const type = core.games.find((g) => g.ext.includes(extOf(disks[0].innerName))) ?? core.games[0];
      return { kind: "disks", core, type, disks, identity: first! };
    }
  }
  return { kind: "choose", options: options(), reason: `${fileName} holds more than one game file (${names}). Pick the one to load.` };
}

async function singleFile(zip: ZipFile, entry: ZipEntry, catalog: CoreCatalog): Promise<ZipIdentity> {
  const file = await unpack(zip, entry);
  const v = verdict(file, catalog);
  if ("stop" in v) return v.stop;
  return { kind: "game", ...file, identity: v.identity };
}

// ---------------------------------------------------------------------------
// .gz and Amiga .adz
// ---------------------------------------------------------------------------

/** "zip", "gzip" or null for a file name: what the Loader unpacks before looking at the game. */
export function archiveKind(fileName: string): "zip" | "gzip" | null {
  const ext = extOf(fileName);
  return ext === "zip" ? "zip" : ext === "gz" || ext === "adz" ? "gzip" : null;
}

/** The name inside a gzip: foo.adz is foo.adf, foo.d64.gz is foo.d64. */
export function gunzippedName(fileName: string): string {
  const base = baseName(fileName);
  if (/\.adz$/i.test(base)) return base.replace(/\.adz$/i, ".adf");
  return base.replace(/\.gz$/i, "");
}

/** A gzipped game (.adz, .gz): unpack it and run the usual checks on what is inside. */
export async function identifyGzip(fileName: string, data: Uint8Array, catalog: CoreCatalog = CORE_CATALOG): Promise<ZipIdentity> {
  try {
    if (!isGzip(data)) return unknown(`${fileName} isn't a gzip file.`);
    const innerName = gunzippedName(fileName);
    if (!extOf(innerName)) return unknown(`${fileName} unpacks to a file with no extension, so its system can't be told.`);
    const out = await gunzipData(data, fileName, MAX_ZIP_FILE_BYTES);
    const file: UnpackedGame = { innerName, storedName: sdSafeFileName(innerName), data: out };
    const v = verdict(file, catalog);
    if ("stop" in v) return v.stop;
    return { kind: "game", ...file, identity: v.identity };
  } catch (err) {
    return unknown(`${fileName}: ${err instanceof Error ? err.message : err}`);
  }
}
