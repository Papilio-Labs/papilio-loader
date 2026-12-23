// arcade-rom.ts — turn the owner's MAME zips into the .rom file an ArcadeNano
// core reads from /roms/arcade/<game>.rom.
//
// Each game has a recipe (part names, sizes, CRC32, repeat counts, literal
// bytes, patches, the variant byte) kept in data/cores.json from the
// ArcadeNano repo's games/<game>/rom-recipe.json. Parts are found by CRC32, so
// merged sets (clones in sub-folders) and renamed files work. A zip's central
// directory already holds every file's CRC32, so telling which game a zip is
// for needs no decompression; building the .rom inflates only the parts used.
//
// The catalog holds names, sizes and CRCs only. No ROM data is ever listed.
import { crc32 } from "./nvs-image.js";

export interface ZipEntry {
  name: string;
  crc32: number;
  compressedSize: number;
  size: number;
  method: number;
  /** Offset of the entry's local header. */
  localOffset: number;
}

export interface ZipFile {
  data: Uint8Array;
  entries: ZipEntry[];
}

const u16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);
const u32 = (d: Uint8Array, o: number) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;

/** Read a zip's central directory. Throws when the bytes are not a (non-zip64) zip file. */
export function readZip(data: Uint8Array): ZipFile {
  const min = Math.max(0, data.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = data.length - 22; i >= min; i--) {
    if (u32(data, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("This isn't a zip file.");
  const count = u16(data, eocd + 10);
  const cdSize = u32(data, eocd + 12);
  const cdOffset = u32(data, eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) throw new Error("Zip64 files aren't supported.");
  if (cdOffset + cdSize > data.length) throw new Error("The zip file is cut short.");
  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > data.length || u32(data, p) !== 0x02014b50) throw new Error("The zip's file list is damaged.");
    const nameLen = u16(data, p + 28);
    const extraLen = u16(data, p + 30);
    const commentLen = u16(data, p + 32);
    const name = new TextDecoder("utf-8").decode(data.subarray(p + 46, p + 46 + nameLen));
    if (!name.endsWith("/")) {
      entries.push({
        name,
        method: u16(data, p + 10),
        crc32: u32(data, p + 16),
        compressedSize: u32(data, p + 20),
        size: u32(data, p + 24),
        localOffset: u32(data, p + 42),
      });
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { data, entries };
}

/** The bytes of one file in the zip: stored or deflated, checked against the CRC32 in the zip. */
export async function zipEntryData(zip: ZipFile, entry: ZipEntry): Promise<Uint8Array> {
  const d = zip.data;
  if (u32(d, entry.localOffset) !== 0x04034b50) throw new Error(`${entry.name}: the zip's local header is damaged.`);
  const start = entry.localOffset + 30 + u16(d, entry.localOffset + 26) + u16(d, entry.localOffset + 28);
  const raw = d.subarray(start, start + entry.compressedSize);
  let out: Uint8Array;
  if (entry.method === 0) {
    out = raw;
  } else if (entry.method === 8) {
    const stream = new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    out = new Uint8Array(await new Response(stream).arrayBuffer());
  } else {
    throw new Error(`${entry.name}: zip compression method ${entry.method} isn't supported (use a normal MAME zip).`);
  }
  if (out.length !== entry.size) throw new Error(`${entry.name}: the zip entry is ${out.length} bytes, expected ${entry.size}.`);
  if (crc32(out) !== entry.crc32) throw new Error(`${entry.name}: the zip entry is damaged (CRC32 mismatch).`);
  return out;
}

// ---------------------------------------------------------------------------
// Recipes
// ---------------------------------------------------------------------------

export type RecipeItem =
  | { type: "part"; name: string; crc32: string; size: number; repeat?: number; alt?: string[] }
  | { type: "literal"; hex: string; repeat?: number }
  | { type: "fill"; size: number; value?: number };

export interface ArcadeRecipe {
  recipe_version: 1;
  game: string;
  title: string;
  rom_file: string;
  /** Total size of the .rom. */
  size: number;
  /** MAME zips the owner needs (the first is the game's own zip). */
  mame_zips: string[];
  items: RecipeItem[];
  patches?: { offset: number; hex: string }[];
  variant_byte?: { offset: number; value: number };
}

const hex8 = (n: number) => n.toString(16).padStart(8, "0");

function hexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

type PartItem = Extract<RecipeItem, { type: "part" }>;
const partsOf = (r: ArcadeRecipe): PartItem[] => r.items.filter((i): i is PartItem => i.type === "part");
const crcsOf = (p: PartItem) => [p.crc32.toLowerCase(), ...(p.alt ?? []).map((c) => c.toLowerCase())];

/** CRC32 (lower-case hex) -> where to read it, over every zip. */
function indexZips(zips: ZipFile[]): Map<string, { zip: ZipFile; entry: ZipEntry }> {
  const map = new Map<string, { zip: ZipFile; entry: ZipEntry }>();
  for (const zip of zips) for (const entry of zip.entries) if (entry.size > 0 && !map.has(hex8(entry.crc32))) map.set(hex8(entry.crc32), { zip, entry });
  return map;
}

export interface RecipeMatch {
  recipe: ArcadeRecipe;
  /** Distinct parts found / needed. */
  found: number;
  needed: number;
  /** Part names that no zip had. */
  missing: string[];
}

/** How much of a recipe the given zips cover (central directories only, no decompression). */
export function matchRecipe(recipe: ArcadeRecipe, zips: ZipFile[]): RecipeMatch {
  const idx = indexZips(zips);
  const seen = new Set<string>();
  const missing: string[] = [];
  let found = 0;
  for (const p of partsOf(recipe)) {
    const key = p.crc32.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const hit = crcsOf(p).map((c) => idx.get(c)).find((h) => h && h.entry.size === p.size);
    if (hit) found++; else missing.push(p.name);
  }
  return { recipe, found, needed: seen.size, missing };
}

/** The recipes that at least one part of the zips matches, the best first. */
export function matchRecipes(recipes: ArcadeRecipe[], zips: ZipFile[]): RecipeMatch[] {
  return recipes
    .map((r) => matchRecipe(r, zips))
    .filter((m) => m.found > 0)
    .sort((a, b) => b.found / b.needed - a.found / a.needed || b.found - a.found);
}

/** Message for a recipe that can't be built yet: which parts, and which MAME zips usually hold them. */
export function missingPartsMessage(match: RecipeMatch): string {
  const zips = match.recipe.mame_zips.map((z) => `${z}.zip`).join(", ");
  return `${match.recipe.title}: ${match.missing.length} of ${match.needed} ROM files are missing (${match.missing.join(", ")}). The set is ${zips}; add the ones you haven't dropped.`;
}

/** Build the .rom for a recipe from the owner's zips. Throws with the missing part names when they don't cover it. */
export async function buildArcadeRom(recipe: ArcadeRecipe, zips: ZipFile[]): Promise<Uint8Array> {
  const match = matchRecipe(recipe, zips);
  if (match.missing.length) throw new Error(missingPartsMessage(match));
  const idx = indexZips(zips);
  const cache = new Map<string, Uint8Array>();
  const chunks: Uint8Array[] = [];
  let total = 0;
  const push = (b: Uint8Array) => { chunks.push(b); total += b.length; };
  for (const item of recipe.items) {
    const rep = (item as { repeat?: number }).repeat ?? 1;
    if (item.type === "part") {
      const key = item.crc32.toLowerCase();
      let data = cache.get(key);
      if (!data) {
        const hit = crcsOf(item).map((c) => idx.get(c)).find((h) => h && h.entry.size === item.size)!;
        data = await zipEntryData(hit.zip, hit.entry);
        cache.set(key, data);
      }
      for (let i = 0; i < rep; i++) push(data);
    } else if (item.type === "literal") {
      const b = hexBytes(item.hex);
      for (let i = 0; i < rep; i++) push(b);
    } else {
      push(new Uint8Array(item.size).fill(item.value ?? 0));
    }
  }
  const stream = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { stream.set(c, o); o += c.length; }
  for (const p of recipe.patches ?? []) {
    const b = hexBytes(p.hex);
    if (p.offset + b.length > stream.length) throw new Error(`${recipe.title}: a patch at ${p.offset} lies outside the ROM data.`);
    stream.set(b, p.offset);
  }
  let out = stream;
  if (recipe.variant_byte) {
    if (stream.length > recipe.variant_byte.offset) throw new Error(`${recipe.title}: the ROM data runs into the variant byte.`);
    out = new Uint8Array(recipe.variant_byte.offset + 1);
    out.set(stream);
    out[recipe.variant_byte.offset] = recipe.variant_byte.value;
  }
  if (out.length !== recipe.size) throw new Error(`${recipe.title}: built ${out.length} bytes, the recipe says ${recipe.size}.`);
  return out;
}
