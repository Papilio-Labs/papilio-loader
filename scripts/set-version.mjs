#!/usr/bin/env node
// set-version.mjs — sets the Loader version in every place that carries it.
//
//   node scripts/set-version.mjs 0.5.7
//
// The root package.json is the one source of truth. The web build
// (apps/web/build.mjs) reads it for __LOADER_VERSION__, so the footer on
// papilioworks.com and in the desktop app shows the same number. The other
// copies below exist only because their tools need a literal; this script
// keeps them equal, and apps/desktop/test/version-sync.test.ts fails if they
// drift.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error("Usage: node scripts/set-version.mjs <major.minor.patch>");
  process.exit(1);
}

const changed = [];

function edit(relPath, transform) {
  const file = path.join(root, relPath);
  const before = readFileSync(file, "utf8");
  const after = transform(before);
  if (after !== before) {
    writeFileSync(file, after);
    changed.push(relPath);
  }
}

function setJsonVersion(relPath) {
  edit(relPath, (text) => {
    const json = JSON.parse(text);
    json.version = version;
    return `${JSON.stringify(json, null, 2)}\n`;
  });
}

// 1. Workspace package.json files (root is the source the builds read).
setJsonVersion("package.json");
setJsonVersion("apps/desktop/package.json");
setJsonVersion("apps/web/package.json");

// 2. package-lock.json entries for the root and the two apps.
edit("package-lock.json", (text) => {
  const lock = JSON.parse(text);
  lock.version = version;
  for (const key of ["", "apps/desktop", "apps/web"]) {
    if (lock.packages?.[key]) lock.packages[key].version = version;
  }
  return `${JSON.stringify(lock, null, 2)}\n`;
});

// 3. The MCP server's advertised version.
edit("apps/desktop/src/main/mcp-server.ts", (text) =>
  text.replace(
    /(new McpServer\(\{ name: "papilio-loader", version: ")[^"]*(" \}\))/,
    `$1${version}$2`,
  ),
);

// 4. Cache-busting ?v= on each page's bundle script tag, so browsers fetch
//    the new bundle after a release.
const webDir = path.join(root, "apps/web");
for (const entry of readdirSync(webDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const rel = path.posix.join("apps/web", entry.name, "index.html");
  if (!existsSync(path.join(root, rel))) continue;
  edit(rel, (text) => text.replace(/(\.bundle\.js\?v=)[^"']*/g, `$1${version}`));
}

console.log(`Loader version set to ${version}.`);
console.log(changed.length ? `Changed:\n  ${changed.join("\n  ")}` : "Nothing to change.");
console.log("Rebuild the web bundles (npm run build) before committing.");
