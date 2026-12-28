// game-zip.ts — a game that arrives inside a zip (most ROM sets are shared that
// way). Lists the files in the zip that a core could take, by extension and
// size, without unpacking anything; unpacking one file is a separate step.
// MAME arcade sets are not handled here: they stay zipped and are read as a
// set by arcade-rom.ts (identifyArcadeZips).
import { gameExtensions, type CoreCatalog, type CoreEntry, CORE_CATALOG } from "./core-catalog.js";
import { zipEntryData, type ZipEntry, type ZipFile } from "./arcade-rom.js";

/** Largest file taken out of a zip, so a zip bomb can't use up the browser tab. */
export const MAX_ZIP_GAME_BYTES = 64 * 1024 * 1024;

export interface ZipGameEntry {
  entry: ZipEntry;
  /** File name without folders. */
  fileName: string;
  ext: string;
  /** Cores whose game types take this extension and size. */
  cores: CoreEntry[];
}

export interface ZipGameListing {
  /** Files a core could take, in the zip's order. */
  games: ZipGameEntry[];
  /** Everything else in the zip (readmes, pictures, files too big), for the error message. */
  skipped: string[];
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function coreTakes(core: CoreEntry, ext: string, size: number): boolean {
  return core.games.some((t) => t.ext.some((e) => e.toLowerCase() === ext)
    && (!t.sizes || t.sizes.includes(size))
    && (!t.maxSize || size <= t.maxSize));
}

/**
 * The files in a zip that a core takes. With `only`, just that core counts
 * (the owner used its own "Load a game" button); otherwise every non-arcade
 * core in the catalog does.
 */
export function listZipGames(zip: ZipFile, opts: { only?: CoreEntry; catalog?: CoreCatalog } = {}): ZipGameListing {
  const pool = opts.only ? [opts.only] : (opts.catalog ?? CORE_CATALOG).cores.filter((c) => !c.arcade);
  const games: ZipGameEntry[] = [];
  const skipped: string[] = [];
  for (const entry of zip.entries) {
    const fileName = baseName(entry.name);
    // macOS resource forks and hidden files are never games.
    if (!fileName || fileName.startsWith(".") || entry.name.startsWith("__MACOSX/")) continue;
    const ext = extOf(fileName);
    const cores = pool.filter((c) => coreTakes(c, ext, entry.size));
    if (!cores.length || entry.size > MAX_ZIP_GAME_BYTES) { skipped.push(fileName); continue; }
    games.push({ entry, fileName, ext, cores });
  }
  return { games, skipped };
}

/** Why a zip has nothing to load, in words for the owner. */
export function noGameInZipMessage(zipName: string, listing: ZipGameListing, only?: CoreEntry): string {
  const taken = only ? `${only.name} takes ${gameExtensions(only).map((e) => `.${e}`).join(" ")}` : "No Retrocade core takes any file in it";
  const inside = listing.skipped.length ? ` Inside: ${listing.skipped.slice(0, 6).join(", ")}${listing.skipped.length > 6 ? ", …" : ""}.` : " It is empty.";
  return `${zipName} has no game file for this system (${taken}).${inside}`;
}

/** Take one game file out of the zip; its CRC32 is checked. The name is the file's own, without folders. */
export async function extractZipGame(zip: ZipFile, game: ZipGameEntry): Promise<{ fileName: string; data: Uint8Array }> {
  if (game.entry.size > MAX_ZIP_GAME_BYTES) throw new Error(`${game.fileName} is too big to open from a zip.`);
  return { fileName: game.fileName, data: await zipEntryData(zip, game.entry) };
}
