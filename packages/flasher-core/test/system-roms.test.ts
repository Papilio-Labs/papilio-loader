import { describe, it, expect, vi } from "vitest";
import { SYSTEM_ROM_SLOTS, findSlot, checkSystemRom, kickstartChecksumOk, macPlusChecksum, writeFlashOta, loaderCanWrite } from "../src/system-roms.js";
import type { OtaPoster } from "../src/ota.js";
import { fakeKickstart } from "./fake-kickstart.js";

function fakeMacRom(): Uint8Array {
  const d = new Uint8Array(128 * 1024);
  for (let i = 4; i < d.length; i++) d[i] = (i * 13) & 0xff;
  new DataView(d.buffer).setUint32(0, macPlusChecksum(d).computed);
  return d;
}

describe("slot table", () => {
  it("uses unique ids and no overlapping ranges", () => {
    const ids = new Set(SYSTEM_ROM_SLOTS.map((s) => s.id));
    expect(ids.size).toBe(SYSTEM_ROM_SLOTS.length);
    const ranges: [number, number, string][] = [];
    for (const s of SYSTEM_ROM_SLOTS) {
      for (const size of s.sizes) {
        ranges.push([s.addr, s.addr + size, s.id + ":" + size]);
        for (const a of s.copies?.[size] ?? []) ranges.push([a, a + size, s.id + ":copy"]);
      }
    }
    // overlap is only allowed between alternative sizes of the same slot
    for (const a of ranges) for (const b of ranges) {
      if (a === b) continue;
      if (a[2].split(":")[0] === b[2].split(":")[0]) continue;
      expect(a[1] <= b[0] || b[1] <= a[0], `${a[2]} overlaps ${b[2]}`).toBe(true);
    }
  });
  it("keeps every slot 4 KB aligned inside the 8 MB flash and above the bitstream", () => {
    for (const s of SYSTEM_ROM_SLOTS) {
      expect(s.addr % 0x1000).toBe(0);
      expect(s.addr).toBeGreaterThanOrEqual(0x100000);
      expect(s.addr + Math.max(...s.sizes)).toBeLessThanOrEqual(0x800000);
    }
  });
});

describe("kickstartChecksumOk", () => {
  it("accepts valid ROMs whatever their contents, and rejects a changed byte", () => {
    for (let seed = 0; seed < 32; seed++) {
      for (const size of [256 * 1024, 512 * 1024]) {
        const rom = fakeKickstart(size, 40, 63, seed);
        expect(kickstartChecksumOk(rom), `seed ${seed}, ${size} bytes`).toBe(true);
        rom[1000] ^= 0x80;
        expect(kickstartChecksumOk(rom), `seed ${seed}, ${size} bytes, one bit changed`).toBe(false);
      }
    }
  });
});

describe("checkSystemRom", () => {
  it("accepts a valid Kickstart and writes 256 KB 1.3 twice", () => {
    const ks = findSlot("ks13")!;
    const r = checkSystemRom(ks, fakeKickstart(256 * 1024));
    expect(r.ok).toBe(true);
    expect(r.writes.map((w) => w.addr)).toEqual([0x700000, 0x740000]);
    expect(checkSystemRom(ks, fakeKickstart(512 * 1024)).writes.map((w) => w.addr)).toEqual([0x700000]);
  });
  it("rejects a bad checksum, wrong size and encrypted ROMs", () => {
    const ks = findSlot("ks31")!;
    const bad = fakeKickstart(512 * 1024); bad[100] ^= 1;
    expect(checkSystemRom(ks, bad).ok).toBe(false);
    expect(checkSystemRom(ks, new Uint8Array(1000)).errors[0]).toMatch(/Wrong size/);
    const enc = new Uint8Array(512 * 1024); enc.set(new TextEncoder().encode("AMIROMTYPE1"));
    expect(checkSystemRom(ks, enc).errors.join()).toMatch(/encrypted/);
  });
  it("checks the Mac Plus ROM checksum", () => {
    const mac = findSlot("mac")!;
    expect(checkSystemRom(mac, fakeMacRom()).ok).toBe(true);
    const bad = fakeMacRom(); bad[500] ^= 0xff;
    expect(checkSystemRom(mac, bad).ok).toBe(false);
  });
  it("accepts TOS and DOS ROMs by size only", () => {
    expect(checkSystemRom(findSlot("tos-st")!, new Uint8Array(192 * 1024)).ok).toBe(true);
    expect(checkSystemRom(findSlot("c64-dolphin")!, new Uint8Array(16 * 1024)).ok).toBe(false);
    expect(checkSystemRom(findSlot("c64-cbm")!, new Uint8Array(16 * 1024)).ok).toBe(true);
  });
});

describe("loader helpers", () => {
  it("builds the write URL and refuses unaligned addresses", async () => {
    const post = vi.fn(async () => "Wrote 1 bytes, verified.");
    const poster: OtaPoster = { post };
    await writeFlashOta(poster, "10.0.4.9", 0x400000, new Uint8Array(1), () => {});
    expect(post.mock.calls[0][0]).toBe("http://10.0.4.9:3232/fpga-flash-write?addr=0x400000");
    await writeFlashOta(poster, "10.0.4.9", 0x740000, new Uint8Array(1), () => {}, { reset: false });
    expect(post.mock.calls[1][0]).toBe("http://10.0.4.9:3232/fpga-flash-write?addr=0x740000&reset=0");
    await expect(writeFlashOta(poster, "10.0.4.9", 0x400100, new Uint8Array(1), () => {})).rejects.toThrow(/aligned/);
  });
  it("knows the current loader floor", () => {
    expect(loaderCanWrite(0x100000)).toBe(false);
    expect(loaderCanWrite(0x200000)).toBe(true);
  });
});
