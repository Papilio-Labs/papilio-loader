// core-catalog.ts — the Papilio Retrocade cores the Loader can put on a board,
// read from data/cores.json, plus the release details scripts/fetch-cores.mjs
// adds at build time (cores-manifest.json next to the mirrored bitstreams).
// Also reads which core FPGA-Companion says is running, from the
// "PAPILIO_CORE" line on its status page (GET / on port 3232).
//
// Owners supply every game and system ROM: the catalog names file types,
// flash slots and SD file names, never ROM contents.
import catalogJson from "./data/cores.json";
import recipesJson from "./data/arcade-recipes.json";
import type { ArcadeRecipe } from "./arcade-rom.js";

export type GameKind = "floppy" | "harddisk" | "cartridge" | "program" | "tape" | "arcade";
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

/** One game of the Arcade entry: each has its own core file (bitstream) and its own ROM recipe. */
export interface ArcadeGameEntry {
  /** MAME short name; also the recipe key and the .rom file name stem (/roms/arcade/<id>.rom). */
  id: string;
  name: string;
  /** Name in the core's menu XML, as FPGA-Companion reports it on the status page. */
  xmlName: string;
  /** Regular expression the game's core file in the ArcadeNano release must match. */
  assetPattern: string;
}

/** Another build of the same system, e.g. one that uses a different memory chip. Released on its own tags. */
export interface CoreVariant {
  /** Its own id, also its key in cores-manifest.json. */
  id: string;
  /** Short text for the choice on the Cores page, e.g. "DDR3 (test version)". */
  label: string;
  tagPattern: string;
  assetPattern: string;
  /** Name in its menu XML: must differ from the main version, or the two can't be told apart on a board. */
  xmlName: string;
  /** Companion core id of this version when it differs from the main version (a build with an XML menu reports 0). */
  coreId?: number;
  /** Shown while this version is chosen. */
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
  /** Present on the Arcade entry: one core file and one ROM recipe per game. */
  arcade?: { games: ArcadeGameEntry[] };
  license: string;
  /** May go on boards that are sold. False means download only. */
  preinstall: boolean;
  /** Label of this version where there is a choice, e.g. "SDRAM". */
  variantLabel?: string;
  /** Other versions of this core. This entry is the default one. */
  variants?: CoreVariant[];
  /** Set on an entry made from a variant (coreVersions): id of the main entry. */
  variantOf?: string;
  /** Set on an entry made from a variant: the variant's note. */
  variantNote?: string;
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
  return allCoreVersions(catalog).find((c) => c.id === id);
}

/** The core and its other versions, each as an entry of its own (same system, games and BIOS; own releases and menu name). Default first. */
export function coreVersions(core: CoreEntry): CoreEntry[] {
  return [core, ...(core.variants ?? []).map((v) => ({
    ...core,
    id: v.id,
    name: `${core.name}, ${v.label}`,
    tagPattern: v.tagPattern,
    assetPattern: v.assetPattern,
    companion: { coreId: v.coreId ?? core.companion.coreId, xmlName: v.xmlName },
    preinstall: false,
    variantLabel: v.label,
    variantOf: core.id,
    variantNote: v.note,
    variants: undefined,
  }))];
}

export function allCoreVersions(catalog: CoreCatalog = CORE_CATALOG): CoreEntry[] {
  return catalog.cores.flatMap(coreVersions);
}

/**
 * The version of `core` to load a game into when nobody asked for a particular one: the one that is
 * running if it is a version of this core, else `core` itself.
 */
export function runningVersionOf(core: CoreEntry, statusText: string, lastWrittenId?: string, catalog: CoreCatalog = CORE_CATALOG): CoreEntry {
  const reported = parseRunningCore(statusText);
  const running = reported ? matchRunningCore(reported, catalog) : lastWrittenId ? findCore(lastWrittenId, catalog) : undefined;
  return running && running.variantOf === core.id ? running : core;
}

/** Every extension, lower case without the dot, that a core takes as a game. */
export function gameExtensions(core: CoreEntry): string[] {
  return [...new Set(core.games.flatMap((g) => g.ext.map((e) => e.toLowerCase())))];
}

// ---------------------------------------------------------------------------
// Arcade: one catalog entry, one core file and one recipe per game
// ---------------------------------------------------------------------------

export const ARCADE_RECIPES = recipesJson as unknown as Record<string, ArcadeRecipe>;

export function arcadeGames(core: CoreEntry): ArcadeGameEntry[] {
  return core.arcade?.games ?? [];
}

export function findArcadeGame(core: CoreEntry, id: string): ArcadeGameEntry | undefined {
  return arcadeGames(core).find((g) => g.id === id);
}

export function arcadeRecipe(game: ArcadeGameEntry): ArcadeRecipe {
  const r = ARCADE_RECIPES[game.id];
  if (!r) throw new Error(`No ROM recipe for ${game.name}.`);
  return r;
}

/** Key of a game's core file in cores-manifest.json. */
export function arcadeReleaseId(game: ArcadeGameEntry): string {
  return `arcade:${game.id}`;
}

/**
 * The Arcade entry seen as the single core one game needs: same repo and tag rule,
 * but the game's own file pattern and menu name. Used wherever a core is downloaded or matched.
 */
export function arcadeGameCore(core: CoreEntry, game: ArcadeGameEntry): CoreEntry {
  return { ...core, id: arcadeReleaseId(game), name: game.name, assetPattern: game.assetPattern, companion: { coreId: 0, xmlName: game.xmlName }, arcade: undefined };
}

/** Which arcade game FPGA-Companion says is running (by its menu XML name), if any. */
export function matchRunningArcadeGame(running: RunningCore, catalog: CoreCatalog = CORE_CATALOG): { core: CoreEntry; game: ArcadeGameEntry } | undefined {
  if (!running.name) return undefined;
  for (const core of catalog.cores) {
    const game = arcadeGames(core).find((g) => g.xmlName.toLowerCase() === running.name!.toLowerCase());
    if (game) return { core, game };
  }
  return undefined;
}

/** Is `game` the one running, from Companion's status text? */
export function checkRunningArcadeGame(statusText: string, game: ArcadeGameEntry): "running" | "other" | "unknown" {
  const running = parseRunningCore(statusText);
  if (!running) return "unknown";
  return running.name?.toLowerCase() === game.xmlName.toLowerCase() ? "running" : "other";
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
    const xmlNames = new Set<string>();
    for (const g of arcadeGames(c)) {
      if (!/^[a-z0-9]+$/.test(g.id)) problems.push(`${c.id}: arcade game id ${g.id} must be lower case letters and digits`);
      if (!ARCADE_RECIPES[g.id]) problems.push(`${c.id}: arcade game ${g.id} has no recipe`);
      else if (ARCADE_RECIPES[g.id].rom_file !== `${g.id}.rom`) problems.push(`${c.id}: recipe ${g.id} writes ${ARCADE_RECIPES[g.id].rom_file}, not ${g.id}.rom`);
      if (xmlNames.has(g.xmlName.toLowerCase())) problems.push(`${c.id}: menu name ${g.xmlName} is used twice`);
      xmlNames.add(g.xmlName.toLowerCase());
      try { new RegExp(g.assetPattern); } catch { problems.push(`${c.id}: bad pattern ${g.assetPattern}`); }
    }
    for (const v of c.variants ?? []) {
      if (!/^[a-z0-9]+$/.test(v.id)) problems.push(`${v.id}: id must be lower case letters and digits`);
      if (ids.has(v.id)) problems.push(`${v.id}: duplicate id`);
      ids.add(v.id);
      if (!v.xmlName || v.xmlName.toLowerCase() === c.companion.xmlName?.toLowerCase()) problems.push(`${v.id}: needs a menu name of its own`);
      for (const p of [v.tagPattern, v.assetPattern]) {
        try { new RegExp(p); } catch { problems.push(`${v.id}: bad pattern ${p}`); }
      }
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
    const arcade = matchRunningArcadeGame(running, catalog);
    if (arcade) return arcade.core;
    const byName = allCoreVersions(catalog).find((c) => c.companion.xmlName?.toLowerCase() === running.name!.toLowerCase());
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
