// Fails when any copy of the Loader version drifts from the root package.json.
// Fix a failure with: node scripts/set-version.mjs <version>
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");
const versionOf = (rel: string) => JSON.parse(read(rel)).version as string;

const rootVersion = versionOf("package.json");

describe("Loader version stays in sync", () => {
  it("desktop and web packages match the root package.json", () => {
    expect(versionOf("apps/desktop/package.json")).toBe(rootVersion);
    expect(versionOf("apps/web/package.json")).toBe(rootVersion);
  });

  it("package-lock.json matches for the root and both apps", () => {
    const lock = JSON.parse(read("package-lock.json"));
    expect(lock.version).toBe(rootVersion);
    expect(lock.packages[""].version).toBe(rootVersion);
    expect(lock.packages["apps/desktop"].version).toBe(rootVersion);
    expect(lock.packages["apps/web"].version).toBe(rootVersion);
  });

  it("the MCP server advertises the root version", () => {
    const source = read("apps/desktop/src/main/mcp-server.ts");
    const match = source.match(/new McpServer\(\{ name: "papilio-loader", version: "([^"]*)" \}\)/);
    expect(match?.[1]).toBe(rootVersion);
  });

  it("the web build takes __LOADER_VERSION__ from the root package.json", () => {
    const build = read("apps/web/build.mjs");
    expect(build).toContain('new URL("../../package.json", import.meta.url)');
  });

  it("the loader page's bundle tag carries the root version", () => {
    expect(read("apps/web/loader/index.html")).toContain(`loader.bundle.js?v=${rootVersion}`);
  });
});
