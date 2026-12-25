import { describe, it, expect, vi } from "vitest";
import { SYSTEM_ROM_SLOTS, findSlot, checkSystemRom, kickstartChecksumOk, macPlusChecksum, writeFlashOta, loaderCanWrite } from "../src/system-roms.js";
import type { OtaPoster } from "../src/ota.js";

// A fake Kickstart: random body, last word chosen so the end-around-carry sum is 0xFFFFFFFF.
function fakeKickstart(size: number): Uint8Array {
  const d = new Uint8Array(size);
  for (let i = 0; i < size - 4; i++) d[i] = (i * 31 + 7) & 0xff;
  const v = new DataView(d.buffer);
  let total = 0;
  for (let i = 0; i < size - 4; i += 4) { total += v.getUint32(i); if (total > 0xffffffff) total = (total & 0xffffffff) + 1; }
  let last = (0xffffffff - total) >>> 0;
  v.setUint32(size - 4, last);
  return d;
}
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

describe("TRS-80 Model I ROM slot", () => {
  // made-up bytes that only share the first byte (DI, 0xF3) with a real ROM
  const fakeTrs = (size: number, first = 0xf3) => { const d = new Uint8Array(size); for (let i = 0; i < size; i++) d[i] = (i * 7 + 3) & 0xff; d[0] = first; return d; };
  const slot = () => findSlot("trs80")!;
  it("sits at 0x220000, 16 KB, above the 1541 DOS ROMs and clear of everything else", () => {
    expect(slot().addr).toBe(0x220000);
    expect(slot().padTo).toBe(16 * 1024);
    expect(loaderCanWrite(slot().addr)).toBe(true);
  });
  it("pads a 12 KB ROM to 16 KB with 0xFF and keeps the ROM bytes", () => {
    const rom = fakeTrs(12 * 1024);
    const r = checkSystemRom(slot(), rom);
    expect(r.ok).toBe(true);
    expect(r.writes).toHaveLength(1);
    expect(r.writes[0].addr).toBe(0x220000);
    const out = r.writes[0].data;
    expect(out.length).toBe(16 * 1024);
    expect(Array.from(out.subarray(0, 12 * 1024))).toEqual(Array.from(rom));
    expect(out.subarray(12 * 1024).every((b) => b === 0xff)).toBe(true);
  });
  it("pads a 14 KB ROM to 16 KB", () => {
    const out = checkSystemRom(slot(), fakeTrs(14 * 1024)).writes[0].data;
    expect(out.length).toBe(16 * 1024);
    expect(out.subarray(14 * 1024).every((b) => b === 0xff)).toBe(true);
  });
  it("refuses other sizes and a first byte that is not 0xF3", () => {
    expect(checkSystemRom(slot(), fakeTrs(16 * 1024)).errors[0]).toMatch(/Wrong size/);
    expect(checkSystemRom(slot(), fakeTrs(8 * 1024)).ok).toBe(false);
    const bad = checkSystemRom(slot(), fakeTrs(12 * 1024, 0x00));
    expect(bad.ok).toBe(false);
    expect(bad.errors.join()).toMatch(/0xF3/);
    expect(bad.writes).toEqual([]);
  });
  it("does not change what the other slots write", () => {
    const d = new Uint8Array(16 * 1024);
    expect(checkSystemRom(findSlot("c64-cbm")!, d).writes[0].data).toBe(d);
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
