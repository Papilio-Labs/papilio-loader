import { describe, it, expect } from "vitest";
import {
  FlashReadError, checkFlashSlots, flashRegions, missingSlots, readFlashOta, slotSpan, writesAlreadyInFlash,
  type FlashReader,
} from "../src/flash-check.js";
import { findSlot, macPlusChecksum } from "../src/system-roms.js";
import { fakeKickstart as kick } from "./fake-kickstart.js";

const KB = 1024;

function macV3(): Uint8Array {
  const d = new Uint8Array(128 * KB);
  const v = new DataView(d.buffer);
  const sum = 0x4d1f8172, n = (d.length - 4) / 2;
  const base = Math.floor(sum / n), rem = sum - base * n;
  for (let k = 0; k < n; k++) v.setUint16(4 + 2 * k, base + (k < rem ? 1 : 0));
  v.setUint32(0, sum);
  expect(macPlusChecksum(d).computed).toBe(sum);
  return d;
}
function tos(version: number, size = 192 * KB): Uint8Array {
  const d = new Uint8Array(size); d[0] = 0x60; d[1] = 0x2e; new DataView(d.buffer).setUint16(2, version); return d;
}

/** An 8 MB erased flash chip with a reader like the loader's (optionally refusing below a floor, as v0.1.4 does below 0x200000). */
function fakeBoard(floor = 0x100000) {
  const flash = new Uint8Array(8 * 1024 * KB).fill(0xff);
  const calls: { addr: number; len: number; bridgeCurrent: boolean }[] = [];
  const read: FlashReader = async (addr, len, opts) => {
    calls.push({ addr, len, bridgeCurrent: opts.bridgeCurrent });
    if (addr < floor) throw new FlashReadError("HTTP 400: addr must be >= 0x200000 (data area) and len 1..0x200000", 400);
    return flash.slice(addr, addr + len);
  };
  return { flash, calls, read };
}

describe("flashRegions", () => {
  it("covers every slot in three reads that load the bridge once", () => {
    const r = flashRegions();
    expect(r.map((x) => [x.addr, x.len])).toEqual([[0x100000, 0x120000], [0x400000, 0xa0000], [0x700000, 0x100000]]);
    expect(slotSpan(findSlot("ks13")!)).toBe(512 * KB);
  });
});

describe("checkFlashSlots", () => {
  it("reports a blank board as all empty", async () => {
    const b = fakeBoard();
    const res = await checkFlashSlots(b.read);
    expect(res.slots.every((s) => s.status === "empty")).toBe(true);
    expect(missingSlots(res)).toHaveLength(res.slots.length);
    expect(b.calls.map((c) => c.bridgeCurrent)).toEqual([false, true, true]);
  });

  it("names installed ROMs and flags wrong, damaged and unnamed ones", async () => {
    const b = fakeBoard();
    b.flash.set(kick(512 * KB, 40, 63), 0x400000);                 // ks31: right
    const k13 = kick(256 * KB, 34, 5);
    b.flash.set(k13, 0x700000); b.flash.set(k13, 0x740000);         // ks13: 256 KB, two copies
    b.flash.set(kick(512 * KB, 40, 63), 0x780000);                 // ks32 slot holds a 3.1: wrong
    b.flash.set(macV3(), 0x480000);                                 // mac: right
    b.flash.set(tos(0x0104), 0x100000);                             // tos-st: 192 KB TOS 1.04
    const junk = new Uint8Array(192 * KB).map((_, i) => (i * 7) & 0xff); junk[0] = 0x12;
    b.flash.set(junk, 0x140000);                                    // tos-ste: junk
    b.flash.set(new Uint8Array(32 * KB).fill(0x42), 0x200000);      // c64 dolphin: can't be named
    const res = await checkFlashSlots(b.read);
    const by = Object.fromEntries(res.slots.map((s) => [s.slot.id, s]));
    expect(by.ks31.status).toBe("installed"); expect(by.ks31.detail).toMatch(/3\.1/);
    expect(by.ks13.status).toBe("installed"); expect(by.ks13.detail).toMatch(/1\.3/);
    expect(by.ks32.status).toBe("wrong"); expect(by.ks32.detail).toMatch(/Kickstart 3\.1 slot/);
    expect(by.mac.status).toBe("installed");
    expect(by["tos-st"].status).toBe("installed"); expect(by["tos-st"].detail).toBe("TOS 1.04");
    expect(by["tos-ste"].status).toBe("damaged");
    expect(by["c64-dolphin"].status).toBe("present");
    expect(by["c64-cbm"].status).toBe("empty");
    expect(missingSlots(res).map((s) => s.slot.id)).toContain("ks32");
  });

  it("calls a 256 KB Kickstart 1.3 damaged when its second copy is blank or different", async () => {
    const k13 = kick(256 * KB, 34, 5);
    const ks13 = async (second?: Uint8Array) => {
      const b = fakeBoard();
      b.flash.set(k13, 0x700000);
      if (second) b.flash.set(second, 0x740000);
      return (await checkFlashSlots(b.read)).slots.find((s) => s.slot.id === "ks13")!;
    };
    // Blank flash adds nothing to the checksum, so the pair would also pass as one 512 KB ROM.
    expect(await ks13()).toMatchObject({ status: "damaged", detail: expect.stringMatching(/1\.3.*second copy at 0x740000/) });
    expect((await ks13(new Uint8Array(256 * KB).fill(7))).status).toBe("damaged");
    expect((await ks13(k13)).status).toBe("installed");
  });

  it("accepts a 512 KB Kickstart 1.3 (HDD boot), which has no second copy", async () => {
    const b = fakeBoard();
    b.flash.set(kick(512 * KB, 34, 5), 0x700000);
    const res = await checkFlashSlots(b.read);
    expect(res.slots.find((s) => s.slot.id === "ks13")?.status).toBe("installed");
  });

  it("checks everything an older loader allows and marks the TOS slots unreadable", async () => {
    const b = fakeBoard(0x200000);
    b.flash.set(kick(512 * KB, 40, 63), 0x400000);
    const res = await checkFlashSlots(b.read);
    const by = Object.fromEntries(res.slots.map((s) => [s.slot.id, s]));
    for (const id of ["tos-st", "tos-ste", "tos-st2", "tos-ste2"]) {
      expect(by[id].status).toBe("unreadable");
      expect(by[id].detail).toMatch(/v0\.1\.5/);
    }
    expect(by["c64-dolphin"].status).toBe("empty");
    expect(by.ks31.status).toBe("installed");
    // the first successful read loads the bridge; the refused ones never did
    const firstOk = b.calls.findIndex((c) => c.addr >= 0x200000);
    expect(b.calls[firstOk].bridgeCurrent).toBe(false);
    expect(b.calls.slice(firstOk + 1).every((c) => c.bridgeCurrent)).toBe(true);
  });

  it("retries a dropped read once, then gives up", async () => {
    const b = fakeBoard();
    let fails = 1;
    const flaky: FlashReader = async (a, l, o) => { if (fails-- > 0) throw new Error("network"); return b.read(a, l, o); };
    expect((await checkFlashSlots(flaky)).slots).toHaveLength(12);
    const dead: FlashReader = async () => { throw new Error("network"); };
    await expect(checkFlashSlots(dead)).rejects.toThrow("network");
  });

  it("tells whether a planned install is already in flash", async () => {
    const b = fakeBoard();
    const k = kick(512 * KB, 40, 63);
    b.flash.set(k, 0x400000);
    const res = await checkFlashSlots(b.read);
    expect(writesAlreadyInFlash([{ addr: 0x400000, data: k }], res)).toBe(true);
    expect(writesAlreadyInFlash([{ addr: 0x780000, data: k }], res)).toBe(false);
    expect(writesAlreadyInFlash([], res)).toBe(false);
  });
});

describe("readFlashOta", () => {
  it("asks the loader for the range and keeps the HTTP status on errors", async () => {
    const urls: string[] = [];
    const ok = (async (url: string) => { urls.push(url); return new Response(new Uint8Array(16)); }) as unknown as typeof fetch;
    expect(await readFlashOta("10.0.0.5", 0x400000, 16, { fetchImpl: ok, bridgeCurrent: true, reset: false })).toHaveLength(16);
    expect(urls[0]).toBe("http://10.0.0.5:3232/fpga-flash-read?addr=0x400000&len=0x10&bridge=current&reset=0");
    const bad = (async () => new Response("addr must be >= 0x200000", { status: 400 })) as unknown as typeof fetch;
    await expect(readFlashOta("10.0.0.5", 0x100000, 16, { fetchImpl: bad })).rejects.toMatchObject({ status: 400 });
    const short = (async () => new Response(new Uint8Array(4))) as unknown as typeof fetch;
    await expect(readFlashOta("10.0.0.5", 0x400000, 16, { fetchImpl: short })).rejects.toThrow(/Short read/);
  });
});
