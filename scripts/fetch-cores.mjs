// fetch-cores.mjs — mirror the latest release bitstream of every core in
// packages/flasher-core/src/data/cores.json into
// apps/web/board-recovery/firmware/cores/, with a cores-manifest.json that
// records each core's release, file, size and SHA-256.
//
// Like fetch-latest-firmware.mjs this runs server-side (CI or a dev
// machine): GitHub sends no CORS headers on release files, so the browser
// can't download them itself. The output directory is gitignored.
//
// A core whose release or bitstream can't be found is written to the
// manifest as unavailable, with the reason, so one broken release doesn't
// stop the site from deploying. Set CORES_STRICT=1 to fail instead.
//
//   node scripts/fetch-cores.mjs            download and write the manifest
//   node scripts/fetch-cores.mjs --list     only print what would be fetched

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const catalogPath = path.join(scriptDir, "..", "packages", "flasher-core", "src", "data", "cores.json");
const outDir = path.join(scriptDir, "..", "apps", "web", "board-recovery", "firmware", "cores");

const GOWIN_PREAMBLE = 22;
const MAX_BITSTREAM = 0x200000;

/** Newest published, non-draft release whose tag matches the pattern. Prereleases count only if nothing else matches. */
export function pickRelease(releases, tagPattern) {
  const re = new RegExp(tagPattern);
  const matching = releases
    .filter((r) => !r.draft && re.test(r.tag_name))
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  return matching.find((r) => !r.prerelease) ?? matching[0] ?? null;
}

/** The one release file matching the pattern, preferring .bin over .fs. */
export function pickAsset(assets, assetPattern) {
  const re = new RegExp(assetPattern, "i");
  const matching = assets.filter((a) => re.test(a.name));
  const bins = matching.filter((a) => /\.bin$/i.test(a.name));
  const pool = bins.length ? bins : matching;
  if (pool.length !== 1) return { asset: null, matches: matching.map((a) => a.name) };
  return { asset: pool[0], matches: matching.map((a) => a.name) };
}

/**
 * What to download: one target per core, except the Arcade entry, which has one core file per game
 * (manifest id "arcade:<game>"). Each game's file comes from the same ArcadeNano release.
 */
export function fetchTargets(catalog) {
  const targets = [];
  for (const core of catalog.cores) {
    if (core.arcade) {
      for (const g of core.arcade.games) {
        targets.push({ ...core, id: `arcade:${g.id}`, assetPattern: g.assetPattern });
      }
    } else {
      targets.push(core);
      for (const v of core.variants ?? []) targets.push({ ...core, ...v }); // another build of the same core, with its own releases
    }
  }
  return targets;
}

function looksLikeGowinBin(bytes) {
  if (bytes.length < GOWIN_PREAMBLE + 2 || bytes.length > MAX_BITSTREAM) return false;
  for (let i = 0; i < GOWIN_PREAMBLE; i++) if (bytes[i] !== 0xff) return false;
  return bytes[GOWIN_PREAMBLE] === 0xa5 && bytes[GOWIN_PREAMBLE + 1] === 0xc3;
}

function looksLikeGowinFs(bytes) {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 64));
  return /^(\/\/|[01])/.test(head);
}

async function main() {
  const listOnly = process.argv.includes("--list");
  const strict = process.env.CORES_STRICT === "1";
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "papilio-loader-fetch-cores" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  const results = [];
  const problems = [];
  const releaseLists = new Map(); // one GitHub request per repo, even for the nine arcade games
  if (!listOnly) await mkdir(outDir, { recursive: true });

  for (const core of fetchTargets(catalog)) {
    const fail = (reason) => {
      problems.push(`${core.id}: ${reason}`);
      results.push({ id: core.id, available: false, reason });
      console.warn(`  ${core.id}: ${reason}`);
    };
    if (!releaseLists.has(core.repo)) {
      const resp = await fetch(`https://api.github.com/repos/${core.repo}/releases?per_page=30`, { headers });
      releaseLists.set(core.repo, resp.ok ? await resp.json() : resp.status);
    }
    const list = releaseLists.get(core.repo);
    if (typeof list === "number") { fail(`release list returned HTTP ${list}`); continue; }
    const release = pickRelease(list, core.tagPattern);
    if (!release) { fail(`no release tag matches /${core.tagPattern}/`); continue; }
    const { asset, matches } = pickAsset(release.assets ?? [], core.assetPattern);
    if (!asset) {
      fail(matches.length
        ? `${release.tag_name} has ${matches.length} files matching /${core.assetPattern}/ (${matches.join(", ")}); make the pattern pick one`
        : `${release.tag_name} has no file matching /${core.assetPattern}/`);
      continue;
    }
    const format = /\.fs$/i.test(asset.name) ? "fs" : "bin";
    if (listOnly) {
      console.log(`  ${core.id}: ${release.tag_name} ${asset.name} (${asset.size} bytes, ${format})`);
      results.push({ id: core.id, available: true, release: release.tag_name, fileName: asset.name, format, size: asset.size });
      continue;
    }
    const fileResp = await fetch(asset.browser_download_url);
    if (!fileResp.ok) { fail(`download of ${asset.name} returned HTTP ${fileResp.status}`); continue; }
    const bytes = new Uint8Array(await fileResp.arrayBuffer());
    if (format === "bin" ? !looksLikeGowinBin(bytes) : !looksLikeGowinFs(bytes)) {
      fail(`${asset.name} in ${release.tag_name} is not a Gowin ${format === "bin" ? "binary bitstream" : ".fs file"}`);
      continue;
    }
    const fileName = `${core.id}-${release.tag_name}.${format}`.replace(/[^A-Za-z0-9._-]/g, "_");
    await writeFile(path.join(outDir, fileName), bytes);
    results.push({
      id: core.id,
      available: true,
      release: release.tag_name,
      publishedAt: release.published_at,
      releaseUrl: release.html_url,
      fileName,
      format,
      size: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
    console.log(`  ${core.id}: ${release.tag_name} -> ${fileName} (${bytes.length} bytes)`);
  }

  if (!listOnly) {
    const manifest = { schema: 1, generatedAt: new Date().toISOString(), cores: results };
    await writeFile(path.join(outDir, "cores-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    console.log(`Wrote ${results.filter((r) => r.available).length} of ${results.length} cores + cores-manifest.json to ${outDir}`);
  }
  if (problems.length && strict) {
    console.error(`CORES_STRICT=1 and ${problems.length} core(s) unavailable:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
