// core-catalog.ts — the Papilio Retrocade cores the Loader can put on a board,
// read from data/cores.json, plus the release details scripts/fetch-cores.mjs
// adds at build time (cores-manifest.json next to the mirrored bitstreams).
// Also reads which core FPGA-Companion says is running, from the
// "PAPILIO_CORE" line on its status page (GET / on port 3232).
//
// Owners supply every game and system ROM: the catalog names file types,
// flash slots and SD file names, never ROM contents.
import catalogJson from "./data/cores.json";

export type GameKind = "floppy" | "harddisk" | "cartridge" | "program" | "tape";
export type BiosStore = "flash" | "sd" | "sd-or-flash";

export interface GameType {
  ext: string[];
  kind: GameKind;
  label: string;
  /** Exact sizes accepted, when the extension alone is shared with another system. */
  sizes?: number[];
  maxSize?: number;
}

export interface BiosNeed {
  /** A SYSTEM_ROM_SLOTS id for flash, or a name for an SD-only ROM. */
  slot: string;
  store: BiosStore;
  /** File name in /roms/<romDir>/ when the core reads the ROM from the SD card. */
  sdFile?: string;
  required: boolean;
  /** True when a free replacement exists (EmuTOS). */
  free: boolean;
  note?: string;
}

export interface CoreEntry {
  id: string;
  name: string;
  repo: string;
  /** Regular expression a release tag must match. */
  tagPattern: string;
  /** Regular expression the bitstream release file must match. */
  assetPattern: string;
  companion: { coreId: number; xmlName: string | null };
  romDir: string;
  games: GameType[];
  bios: BiosNeed[];
  /** Shown after a game is loaded into a core that was already running, e.g. a reset the core needs to see a new disk. */
  swapNote?: string;
  license: string;
  /** May go on boards that are sold. False means download only. */
  preinstall: boolean;
}

export interface CoreCatalog {
  schema: number;
  cores: CoreEntry[];
}

/** What fetch-cores.mjs writes per core into cores-manifest.json. */
export interface CoreRelease {
  id: string;
  available: boolean;
  /** Why the core can't be installed, when available is false. */
  reason?: string;
  release?: string;
  publishedAt?: string;
  releaseUrl?: string;
  fileName?: string;
  /** "bin" is written as is; "fs" is packed to bin before writing. */
  format?: "bin" | "fs";
  size?: number;
  sha256?: string;
}

export interface CoreManifest {
  schema: number;
  generatedAt: string;
  cores: CoreRelease[];
}

export const CORE_CATALOG: CoreCatalog = catalogJson as CoreCatalog;

export function listCores(catalog: CoreCatalog = CORE_CATALOG): CoreEntry[] {
  return catalog.cores;
}

export function findCore(id: string, catalog: CoreCatalog = CORE_CATALOG): CoreEntry | undefined {
  return catalog.cores.find((c) => c.id === id);
}

/** Every extension, lower case without the dot, that a core takes as a game. */
export function gameExtensions(core: CoreEntry): string[] {
  return [...new Set(core.games.flatMap((g) => g.ext.map((e) => e.toLowerCase())))];
}

/** Check catalog entries for mistakes a hand edit could make. Returns problems, empty when fine. */
export function validateCatalog(catalog: CoreCatalog): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const dirs = new Set<string>();
  for (const c of catalog.cores) {
    if (!/^[a-z0-9]+$/.test(c.id)) problems.push(`${c.id}: id must be lower case letters and digits`);
    if (ids.has(c.id)) problems.push(`${c.id}: duplicate id`);
    ids.add(c.id);
    if (!/^[a-z0-9]+$/.test(c.romDir)) problems.push(`${c.id}: romDir must be a plain folder name`);
    if (dirs.has(c.romDir)) problems.push(`${c.id}: romDir ${c.romDir} is used twice`);
    dirs.add(c.romDir);
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(c.repo)) problems.push(`${c.id}: repo must be owner/name`);
    for (const p of [c.tagPattern, c.assetPattern]) {
      try { new RegExp(p); } catch { problems.push(`${c.id}: bad pattern ${p}`); }
    }
    if (!c.games.length) problems.push(`${c.id}: no game types`);
    for (const g of c.games) {
      for (const e of g.ext) if (!/^[a-z0-9]+$/.test(e)) problems.push(`${c.id}: extension ${e} must be lower case, no dot`);
    }
    for (const b of c.bios) {
      if (b.store !== "flash" && !b.sdFile) problems.push(`${c.id}: BIOS ${b.slot} reads the SD card but names no sdFile`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Which core is running
// ---------------------------------------------------------------------------

export interface RunningCore {
  /** Core ID the FPGA reports to Companion (0 = the core brings its own menu XML). */
  coreId: number;
  /** Name from the core's menu XML, or Companion's built-in name. */
  name?: string;
  version?: string;
}

/**
 * Read the "PAPILIO_CORE id=0x04 name=NanoMig version=0.2-retrocade" line
 * from Companion's status page. Returns null when the line is missing, as on
 * Companion builds that don't report the core yet.
 */
export function parseRunningCore(statusText: string): RunningCore | null {
  const line = statusText.split(/\r?\n/).find((l) => /^\s*PAPILIO_CORE\s/.test(l));
  if (!line) return null;
  const fields = new Map<string, string>();
  for (const m of line.matchAll(/(\w+)=("[^"]*"|\S+)/g)) fields.set(m[1].toLowerCase(), m[2].replace(/^"|"$/g, ""));
  const idText = fields.get("id");
  if (idText === undefined) return null;
  const coreId = Number(idText);
  if (!Number.isInteger(coreId) || coreId < 0 || coreId > 255) return null;
  const name = fields.get("name");
  const version = fields.get("version");
  return {
    coreId,
    name: name && name !== "unknown" ? name : undefined,
    version: version && version !== "unknown" && version !== "unset" && version !== "0" ? version : undefined,
  };
}

/** Features Companion lists on its "PAPILIO_FEATURES" line, e.g. rom-load, type, core-info. */
export function parseCompanionFeatures(statusText: string): string[] {
  const line = statusText.split(/\r?\n/).find((l) => /^\s*PAPILIO_FEATURES\b/.test(l));
  return line ? line.trim().split(/\s+/).slice(1) : [];
}

/**
 * Match what Companion reports against the catalog. Cores with their own XML
 * (core ID 0) are told apart by the XML name; built-in menu cores by core ID.
 */
export function matchRunningCore(running: RunningCore, catalog: CoreCatalog = CORE_CATALOG): CoreEntry | undefined {
  if (running.name) {
    const byName = catalog.cores.find((c) => c.companion.xmlName?.toLowerCase() === running.name!.toLowerCase());
    if (byName) return byName;
  }
  if (running.coreId === 0) return undefined;
  return catalog.cores.find((c) => c.companion.coreId === running.coreId && !c.companion.xmlName)
    ?? catalog.cores.find((c) => c.companion.coreId === running.coreId);
}

export type CoreCheck =
  | { state: "running"; core: CoreEntry; version?: string }
  | { state: "other"; core?: CoreEntry; running: RunningCore }
  | { state: "unknown"; reason: string };

/**
 * Decide whether `wanted` is on the board, from Companion's status text and,
 * for Companion builds without the PAPILIO_CORE line, the id of the core
 * this Loader last wrote to the board (if it remembers one).
 */
export function checkRunningCore(
  statusText: string,
  wanted: CoreEntry,
  lastWrittenId?: string,
  catalog: CoreCatalog = CORE_CATALOG
): CoreCheck {
  const running = parseRunningCore(statusText);
  if (running) {
    const core = matchRunningCore(running, catalog);
    if (core?.id === wanted.id) return { state: "running", core, version: running.version };
    return { state: "other", core, running };
  }
  if (lastWrittenId) {
    const core = findCore(lastWrittenId, catalog);
    if (core?.id === wanted.id) return { state: "running", core };
    if (core) return { state: "other", core, running: { coreId: core.companion.coreId, name: core.companion.xmlName ?? undefined } };
  }
  return { state: "unknown", reason: "This board's FPGA-Companion doesn't report which core is running, and this Loader hasn't written one to it." };
}

// ---------------------------------------------------------------------------
// Picking a release straight from GitHub (desktop app; the web page uses the
// mirrored cores-manifest.json instead, since browsers can't download GitHub
// release files). scripts/fetch-cores.mjs follows the same rules.
// ---------------------------------------------------------------------------

export interface GithubAsset { name: string; size: number; browser_download_url: string }
export interface GithubRelease { tag_name: string; published_at: string; draft?: boolean; prerelease?: boolean; html_url?: string; assets?: GithubAsset[] }

/** Newest non-draft release matching the core's tag pattern (a prerelease only if nothing else matches), and its one bitstream file. */
export function pickCoreRelease(core: CoreEntry, releases: GithubRelease[]): { release: CoreRelease; url?: string } {
  const tagRe = new RegExp(core.tagPattern);
  const matching = releases
    .filter((r) => !r.draft && tagRe.test(r.tag_name))
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  const rel = matching.find((r) => !r.prerelease) ?? matching[0];
  if (!rel) return { release: { id: core.id, available: false, reason: `no release tag matches /${core.tagPattern}/` } };
  const assetRe = new RegExp(core.assetPattern, "i");
  const files = (rel.assets ?? []).filter((a) => assetRe.test(a.name));
  const bins = files.filter((a) => /\.bin$/i.test(a.name));
  const pool = bins.length ? bins : files;
  if (pool.length !== 1) {
    return { release: { id: core.id, available: false, release: rel.tag_name,
      reason: pool.length ? `${rel.tag_name} has more than one bitstream (${files.map((f) => f.name).join(", ")})` : `${rel.tag_name} has no bitstream file` } };
  }
  const asset = pool[0];
  return {
    release: { id: core.id, available: true, release: rel.tag_name, publishedAt: rel.published_at, releaseUrl: rel.html_url,
      fileName: asset.name, format: /\.fs$/i.test(asset.name) ? "fs" : "bin", size: asset.size },
    url: asset.browser_download_url,
  };
}
