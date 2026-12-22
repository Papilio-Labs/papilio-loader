import { describe, it, expect } from "vitest";
import {
  CORE_CATALOG,
  checkRunningCore,
  findCore,
  gameExtensions,
  matchRunningCore,
  parseCompanionFeatures,
  parseRunningCore,
  validateCatalog,
  type CoreCatalog,
} from "../src/core-catalog.js";
import { SYSTEM_ROM_SLOTS } from "../src/system-roms.js";

const STATUS_OLD = [
  "FPGA Companion - Network Recovery",
  "PAPILIO_APP name=fpga_companion version=v2.2.10",
  "PAPILIO_FEATURES rom-load type",
].join("\r\n");

const status = (core: string) => [
  "FPGA Companion - Network Recovery",
  "PAPILIO_APP name=fpga_companion version=v2.2.11",
  core,
  "PAPILIO_FEATURES rom-load type core-info rom-dir",
].join("\r\n");

describe("cores.json", () => {
  it("has no mistakes a hand edit could make", () => {
    expect(validateCatalog(CORE_CATALOG)).toEqual([]);
  });

  it("names only flash slots the BIOS installer knows", () => {
    const slots = new Set(SYSTEM_ROM_SLOTS.map((s) => s.id));
    for (const core of CORE_CATALOG.cores) {
      for (const b of core.bios) if (b.store !== "sd") expect(slots.has(b.slot), `${core.id} ${b.slot}`).toBe(true);
    }
  });

  it("gives every core a Companion identity that can be told apart", () => {
    const seen = new Set<string>();
    for (const c of CORE_CATALOG.cores) {
      const key = c.companion.xmlName ? `xml:${c.companion.xmlName.toLowerCase()}` : `id:${c.companion.coreId}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
    }
  });

  it("lists game extensions in lower case without dots", () => {
    expect(gameExtensions(findCore("c64")!)).toEqual(["d64", "g64", "crt", "prg", "tap"]);
  });

  it("catches a broken entry", () => {
    const bad: CoreCatalog = {
      schema: 1,
      cores: [{ ...findCore("snes")!, id: "Bad Id", romDir: "../x", tagPattern: "(", games: [{ ext: [".SFC"], kind: "cartridge", label: "x" }],
        bios: [{ slot: "x", store: "sd", required: true, free: false }] }],
    };
    expect(validateCatalog(bad).length).toBe(5);
  });
});

describe("parseRunningCore", () => {
  it("reads the PAPILIO_CORE line", () => {
    expect(parseRunningCore(status("PAPILIO_CORE id=0x04 name=NanoMig version=0.2-retrocade"))).toEqual({
      coreId: 4, name: "NanoMig", version: "0.2-retrocade",
    });
  });

  it("drops placeholder versions and names", () => {
    expect(parseRunningCore(status("PAPILIO_CORE id=7 name=unknown version=0"))).toEqual({ coreId: 7, name: undefined, version: undefined });
    expect(parseRunningCore(status('PAPILIO_CORE id=0 name="NanoAppleIIe" version=unset'))?.name).toBe("NanoAppleIIe");
  });

  it("returns null for Companion builds without the line, or a bad id", () => {
    expect(parseRunningCore(STATUS_OLD)).toBeNull();
    expect(parseRunningCore(status("PAPILIO_CORE id=999 name=X"))).toBeNull();
    expect(parseRunningCore(status("PAPILIO_CORE name=X"))).toBeNull();
  });

  it("reads the features line", () => {
    expect(parseCompanionFeatures(STATUS_OLD)).toEqual(["rom-load", "type"]);
    expect(parseCompanionFeatures("nothing")).toEqual([]);
  });
});

describe("matchRunningCore", () => {
  it("tells core-ID-0 cores apart by their XML name", () => {
    expect(matchRunningCore({ coreId: 0, name: "NanoMac" })?.id).toBe("macplus");
    expect(matchRunningCore({ coreId: 0, name: "trs80nano" })?.id).toBe("trs80");
    expect(matchRunningCore({ coreId: 0, name: "SomethingNew" })).toBeUndefined();
    expect(matchRunningCore({ coreId: 0 })).toBeUndefined();
  });

  it("uses the core ID for built-in menu cores", () => {
    expect(matchRunningCore({ coreId: 7 })?.id).toBe("nes");
    expect(matchRunningCore({ coreId: 2 })?.id).toBe("c64");
  });
});

describe("checkRunningCore", () => {
  const snes = findCore("snes")!;
  it("says running when Companion names the wanted core", () => {
    expect(checkRunningCore(status("PAPILIO_CORE id=0 name=SNES version=1.0"), snes)).toMatchObject({ state: "running", version: "1.0" });
  });

  it("says other when another core runs", () => {
    const r = checkRunningCore(status("PAPILIO_CORE id=2 name=C64Nano"), snes);
    expect(r.state).toBe("other");
    if (r.state === "other") expect(r.core?.id).toBe("c64");
  });

  it("falls back to what this Loader last wrote on older Companion builds", () => {
    expect(checkRunningCore(STATUS_OLD, snes, "snes").state).toBe("running");
    expect(checkRunningCore(STATUS_OLD, snes, "nes").state).toBe("other");
    expect(checkRunningCore(STATUS_OLD, snes).state).toBe("unknown");
  });
});

import { pickCoreRelease } from "../src/core-catalog.js";
describe("pickCoreRelease", () => {
  const a = (name: string) => ({ name, size: 100, browser_download_url: `https://x/${name}` });
  it("picks the newest matching release and its .bin", () => {
    const r = pickCoreRelease(findCore("amiga")!, [
      { tag_name: "v0.9", published_at: "2026-12-21T00:00:00Z", assets: [a("x.bin")] },
      { tag_name: "v0.2-retrocade", published_at: "2026-12-21T00:00:00Z", assets: [a("nanomig.fs"), a("nanomig.bin")] },
      { tag_name: "v0.1-retrocade", published_at: "2026-12-17T00:00:00Z", assets: [a("old.bin")] },
    ]);
    expect(r.release).toMatchObject({ available: true, release: "v0.2-retrocade", fileName: "nanomig.bin", format: "bin" });
    expect(r.url).toBe("https://x/nanomig.bin");
  });
  it("says why when nothing fits", () => {
    expect(pickCoreRelease(findCore("amiga")!, []).release.reason).toMatch(/no release/);
    expect(pickCoreRelease(findCore("amiga")!, [{ tag_name: "v1-retrocade", published_at: "2026-12-21T00:00:00Z", assets: [a("a.bin"), a("b.bin")] }]).release.available).toBe(false);
  });
});
