import { describe, it, expect } from "vitest";
// @ts-expect-error plain .mjs build script without type declarations
import { fetchTargets, pickAsset, pickRelease } from "../../../scripts/fetch-cores.mjs";

const rel = (tag: string, date: string, extra: Record<string, unknown> = {}) =>
  ({ tag_name: tag, published_at: date, draft: false, prerelease: false, assets: [], ...extra });

describe("fetch-cores pickRelease", () => {
  it("takes the newest matching, non-draft release", () => {
    const list = [
      rel("v0.9", "2026-12-21T00:00:00Z"),
      rel("v0.2-retrocade", "2026-12-21T00:00:00Z"),
      rel("v0.3-retrocade", "2026-12-22T00:00:00Z", { draft: true }),
      rel("v0.1-retrocade", "2026-12-17T00:00:00Z"),
    ];
    expect(pickRelease(list, "-retrocade$").tag_name).toBe("v0.2-retrocade");
  });

  it("uses a prerelease only when nothing else matches", () => {
    expect(pickRelease([rel("v1-retrocade", "2026-12-20T00:00:00Z", { prerelease: true })], "retrocade").tag_name).toBe("v1-retrocade");
    expect(pickRelease([rel("v1", "2026-12-20T00:00:00Z")], "retrocade")).toBeNull();
  });
});

describe("fetch-cores pickAsset", () => {
  const a = (name: string) => ({ name, size: 1, browser_download_url: `https://x/${name}` });
  it("prefers the .bin over the .fs", () => {
    expect(pickAsset([a("core.fs"), a("core.bin"), a("notes.txt")], "\\.(bin|fs)$").asset.name).toBe("core.bin");
  });
  it("refuses to guess between two bitstreams", () => {
    const r = pickAsset([a("a.bin"), a("b.bin")], "\\.(bin|fs)$");
    expect(r.asset).toBeNull();
    expect(r.matches).toEqual(["a.bin", "b.bin"]);
  });
  it("takes an .fs when there is no .bin", () => {
    expect(pickAsset([a("nanomig_papilio_retrocade.fs")], "\\.(bin|fs)$").asset.name).toBe("nanomig_papilio_retrocade.fs");
  });
});

describe("fetch-cores fetchTargets", () => {
  it("gives the Arcade entry one target per game, with that game's file pattern", () => {
    const cat = { cores: [
      { id: "snes", repo: "o/snes", tagPattern: "x", assetPattern: "snes" },
      { id: "arcade", repo: "o/arcade", tagPattern: "^v0\\.2", assetPattern: "_retrocade\\.bin$", arcade: { games: [
        { id: "pacman", assetPattern: "^pacman_retrocade\\.bin$" }, { id: "galaga", assetPattern: "^galaga_retrocade\\.bin$" } ] } },
    ] };
    const targets = fetchTargets(cat);
    expect(targets.map((t: { id: string }) => t.id)).toEqual(["snes", "arcade:pacman", "arcade:galaga"]);
    expect(targets[1]).toMatchObject({ repo: "o/arcade", tagPattern: "^v0\\.2", assetPattern: "^pacman_retrocade\\.bin$" });
  });
});
