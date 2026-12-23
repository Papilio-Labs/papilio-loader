// sync-arcade-recipes.mjs — copy ArcadeNano's games/<game>/rom-recipe.json files into
// packages/flasher-core/src/data/arcade-recipes.json, keyed by game id (the MAME name).
// Recipes hold part names, sizes and CRC32 only. Run after a recipe changes in ArcadeNano:
//   node scripts/sync-arcade-recipes.mjs <path to the ArcadeNano checkout>
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = process.argv[2];
if (!root) { console.error("usage: node scripts/sync-arcade-recipes.mjs <ArcadeNano checkout>"); process.exit(1); }
const games = path.join(root, "games");
const files = [];
for (const g of readdirSync(games)) {
  const direct = path.join(games, g, "rom-recipe.json");
  if (existsSync(direct)) files.push(direct);
  const variants = path.join(games, g, "variants");
  if (existsSync(variants)) for (const v of readdirSync(variants)) {
    const f = path.join(variants, v, "rom-recipe.json");
    if (existsSync(f)) files.push(f);
  }
}
const out = {};
for (const f of files.sort()) {
  const r = JSON.parse(readFileSync(f, "utf8"));
  if (r.recipe_version !== 1) throw new Error(`${f}: unsupported recipe_version`);
  out[r.rom_file.replace(/\.rom$/, "")] = r;
}
const dest = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "packages", "flasher-core", "src", "data", "arcade-recipes.json");
writeFileSync(dest, JSON.stringify(out, null, 1) + "\n");
console.log(`Wrote ${Object.keys(out).length} recipes (${Object.keys(out).join(", ")}) to ${dest}`);
