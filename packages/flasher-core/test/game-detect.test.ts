import { describe, it, expect } from "vitest";
import { identifyGame, needsSystemChoice, snesHeaderOk } from "../src/game-detect.js";

const KB = 1024;
const bytes = (n: number, fill = 0) => new Uint8Array(n).fill(fill);
const withText = (d: Uint8Array, text: string, at = 0) => { for (let i = 0; i < text.length; i++) d[at + i] = text.charCodeAt(i); return d; };
function snesRom(size: number, base = 0x7fc0, copier = false): Uint8Array {
  const body = bytes(size);
  body[base + 0x1c] = 0x34; body[base + 0x1d] = 0x12; // complement 0x1234
  body[base + 0x1e] = 0xcb; body[base + 0x1f] = 0xed; // checksum 0xEDCB
  if (!copier) return body;
  const out = bytes(size + 512); out.set(body, 512); return out;
}
const ids = (r: ReturnType<typeof identifyGame>) => (r.kind === "game" ? r.candidates.map((c) => c.core.id) : r.kind);

describe("identifyGame", () => {
  it("recognises NES and C64 cartridges by header, whatever the name", () => {
    expect(ids(identifyGame("mario.bin", withText(bytes(40 * KB), "NES\x1a")))).toEqual(["nes"]);
    expect(ids(identifyGame("game.crt", withText(bytes(16 * KB), "C64 CARTRIDGE   ")))).toEqual(["c64"]);
    expect(ids(identifyGame("x.g64", withText(bytes(300 * KB), "GCR-1541")))).toEqual(["c64"]);
  });

  it("checks the SNES header, with or without a copier header", () => {
    expect(snesHeaderOk(snesRom(1024 * KB))).toBe(true);
    expect(snesHeaderOk(snesRom(2048 * KB, 0xffc0, true))).toBe(true);
    expect(snesHeaderOk(bytes(1024 * KB))).toBe(false);
    const r = identifyGame("zelda.sfc", snesRom(1024 * KB));
    expect(r.kind === "game" && r.candidates[0].confidence).toBe("certain");
    // a .smc with no valid header is still offered, but only as likely
    const weak = identifyGame("odd.smc", bytes(512 * KB));
    expect(weak.kind === "game" && weak.candidates[0]).toMatchObject({ confidence: "likely" });
  });

  it("uses exact sizes for disk images", () => {
    expect(ids(identifyGame("wb.adf", bytes(901120)))).toEqual(["amiga"]);
    expect(ids(identifyGame("game.d64", bytes(174848)))).toEqual(["c64"]);
    expect(ids(identifyGame("game.nib", bytes(232960)))).toEqual(["apple2"]);
  });

  it("tells a Mac floppy from a TRS-80 disk by size", () => {
    expect(ids(identifyGame("system.dsk", bytes(800 * KB)))).toEqual(["macplus"]);
    expect(ids(identifyGame("ldos.dsk", bytes(89600)))).toEqual(["trs80"]);
    // a .dsk is only a guess at the TRS-80, so the owner confirms first
    expect(needsSystemChoice(identifyGame("ldos.dsk", bytes(89600)))).toBe(true);
  });

  it("never sends an Apple II .dsk to the TRS-80", () => {
    const r = identifyGame("karateka.dsk", bytes(143360));
    expect(r.kind).toBe("unknown");
    if (r.kind === "unknown") expect(r.reason).toMatch(/\.nib/);
    expect(identifyGame("odd.dsk", bytes(100001)).kind).toBe("unknown");
  });

  it("falls back to the extension", () => {
    expect(ids(identifyGame("game.st", bytes(720 * KB)))).toEqual(["atarist"]);
    expect(ids(identifyGame("pitfall.a26", bytes(4 * KB)))).toEqual(["a2600"]);
    expect(ids(identifyGame("dh0.hdf", bytes(10 * KB)))).toEqual(["amiga"]);
  });

  it("refuses 2600 .bin files too big to be cartridges", () => {
    expect(identifyGame("big.bin", bytes(300 * KB)).kind).toBe("unknown");
  });

  it("hands system ROMs to the BIOS installer, not the game loader", () => {
    const tos = bytes(192 * KB); tos[0] = 0x60; tos[2] = 0x01; tos[3] = 0x04;
    const r = identifyGame("tos104.img", tos);
    expect(r.kind).toBe("bios");
    expect(identifyGame("JiffyDOS.bin", bytes(16 * KB)).kind).toBe("bios");
  });

  it("says when it can't tell", () => {
    expect(identifyGame("pacman.zip", bytes(10)).kind).toBe("unknown");
    expect(identifyGame("readme.txt", bytes(10)).kind).toBe("unknown");
    expect(identifyGame("noext", bytes(10)).kind).toBe("unknown");
  });

  it("asks the owner only when two systems are equally likely", () => {
    expect(needsSystemChoice(identifyGame("x.sfc", snesRom(1024 * KB)))).toBe(false);
    expect(needsSystemChoice(identifyGame("x.st", bytes(10)))).toBe(false);
  });
});
