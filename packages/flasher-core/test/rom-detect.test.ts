import { describe, it, expect } from "vitest";
import { identifyRom, planRomFolder, type ScannedFile } from "../src/rom-detect.js";
import { macPlusChecksum } from "../src/system-roms.js";

function kick(size: number, major: number, rev: number): Uint8Array {
  const d = new Uint8Array(size);
  for (let i = 0; i < size - 4; i++) d[i] = (i * 31 + 7) & 0xff;
  const v = new DataView(d.buffer);
  v.setUint16(12, major); v.setUint16(14, rev);
  let t = 0;
  for (let i = 0; i < size - 4; i += 4) { t += v.getUint32(i); if (t > 0xffffffff) t = (t & 0xffffffff) + 1; }
  v.setUint32(size - 4, (0xffffffff - t) >>> 0);
  return d;
}
function mac(sum?: number): Uint8Array {
  const d = new Uint8Array(128 * 1024);
  const v = new DataView(d.buffer);
  const n = (d.length - 4) / 2;
  if (sum === undefined) {
    for (let i = 4; i < d.length; i++) d[i] = (i * 13) & 0xff;
    v.setUint32(0, macPlusChecksum(d).computed);
  } else {
    // body of 16 bit words that add up to exactly `sum`
    const base = Math.floor(sum / n), rem = sum - base * n;
    for (let k = 0; k < n; k++) v.setUint16(4 + 2 * k, base + (k < rem ? 1 : 0));
    v.setUint32(0, sum);
  }
  return d;
}
function tos(version: number, size = 192 * 1024): Uint8Array { const d = new Uint8Array(size); d[0] = 0x60; d[1] = 0x2e; new DataView(d.buffer).setUint16(2, version); return d; }

describe("identifyRom", () => {
  it("tells Kickstart versions apart by content, not name", () => {
    expect(identifyRom("whatever.bin", kick(512 * 1024, 40, 63))?.slotIds).toEqual(["ks31"]);
    expect(identifyRom("x", kick(256 * 1024, 34, 5))?.slotIds).toEqual(["ks13"]);
    expect(identifyRom("x", kick(512 * 1024, 34, 5))?.slotIds).toEqual(["ks13"]);
    expect(identifyRom("x", kick(512 * 1024, 47, 111))?.slotIds).toEqual(["ks32"]);
    const k2 = identifyRom("x", kick(512 * 1024, 37, 175))!;
    expect(k2.slotIds).toEqual([]); expect(k2.label).toMatch(/2\.04/);
  });
  it("flags encrypted ROMs and corrupt Kickstarts", () => {
    const enc = new Uint8Array(512 * 1024); enc.set(new TextEncoder().encode("AMIROMTYPE1"));
    expect(identifyRom("kick.rom", enc)?.note).toMatch(/Encrypted|encrypted/);
    const bad = kick(512 * 1024, 40, 63); bad[100] ^= 1;
    expect(identifyRom("kick.rom", bad)).toBeNull();
  });
  it("recognises Mac Plus ROM v3 and TOS versions", () => {
    expect(identifyRom("a.bin", mac(0x4d1f8172))?.slotIds).toEqual(["mac"]);
    expect(identifyRom("a.bin", mac())?.slotIds).toEqual([]);   // valid checksum but unknown ROM
    expect(identifyRom("t.img", tos(0x0104))?.slotIds).toEqual(["tos-st"]);
    expect(identifyRom("t.img", tos(0x0162))?.slotIds).toEqual(["tos-ste"]);
    expect(identifyRom("t.img", tos(0x0206, 256 * 1024))?.slotIds).toEqual(["tos-st2", "tos-ste2"]);
  });
  it("matches EmuTOS and DOS ROMs", () => {
    const emu = new Uint8Array(256 * 1024); emu.set(new TextEncoder().encode("EmuTOS"), 1000);
    expect(identifyRom("etos256us.img", emu)?.slotIds).toEqual(["tos-st", "tos-ste"]);
    expect(identifyRom("dolphin2.bin", new Uint8Array(32 * 1024))?.slotIds).toEqual(["c64-dolphin"]);
    expect(identifyRom("JiffyDOS_1541.bin", new Uint8Array(16 * 1024))?.slotIds).toEqual(["c64-jiffy"]);
    expect(identifyRom("random16k.bin", new Uint8Array(16 * 1024))).toBeNull();
  });
  it("matches a TRS-80 Model I ROM by size and the DI first byte", () => {
    const rom = new Uint8Array(12 * 1024); rom[0] = 0xf3;
    expect(identifyRom("level2.rom", rom)?.slotIds).toEqual(["trs80"]);
    expect(identifyRom("x.bin", rom)?.confidence).toBe("guess");
    expect(identifyRom("trs80_l2.rom", rom)?.confidence).toBe("likely");
    expect(identifyRom("level2.rom", new Uint8Array(12 * 1024))).toBeNull();
    const big = new Uint8Array(14 * 1024); big[0] = 0xf3;
    expect(identifyRom("level2.rom", big)?.slotIds).toEqual(["trs80"]);
  });
});

describe("planRomFolder", () => {
  it("assigns a mixed folder, reports duplicates, unused and missing slots", () => {
    const files: ScannedFile[] = [
      { path: "roms/old/kick31-copy.rom", data: kick(512 * 1024, 40, 63) },
      { path: "roms/kick31.rom", data: kick(512 * 1024, 40, 63) },
      { path: "roms/kick13.rom", data: kick(256 * 1024, 34, 5) },
      { path: "roms/kick204.rom", data: kick(512 * 1024, 37, 175) },
      { path: "roms/plusrom.bin", data: mac(0x4d1f8172) },
      { path: "roms/tos104.img", data: tos(0x0104) },
    ];
    const plan = planRomFolder(files);
    const ids = plan.assignments.map((a) => a.slot.id);
    expect(ids).toEqual(["ks31", "ks13", "mac", "tos-st"]);
    expect(plan.assignments[0].alsoFound).toEqual(["roms/old/kick31-copy.rom"]);
    expect(plan.notUsed.map((n) => n.path)).toEqual(["roms/kick204.rom"]);
    expect(plan.missing.map((m) => m.id)).toContain("ks32");
    expect(plan.assignments.find((a) => a.slot.id === "ks13")!.check.writes.length).toBe(2);
  });
});
