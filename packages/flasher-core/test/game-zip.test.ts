// The cases of the earlier game-zip.ts tests (PR #10), now run against identifyZip, which replaced it.
// Every byte below is made up; no ROM data is used or stored here.
import { describe, it, expect } from "vitest";
import { deflateRawSync } from "node:zlib";
import { crc32 } from "../src/nvs-image.js";
import { readZip } from "../src/arcade-rom.js";
import { findCore } from "../src/core-catalog.js";
import { identifyGame } from "../src/game-detect.js";
import { identifyZip, type ZipIdentity } from "../src/zip-game.js";

/** A minimal zip: each file stored (method 0) or deflated (method 8). */
function makeZip(files: { name: string; data: Uint8Array; deflate?: boolean }[]): Uint8Array {
  const parts: number[][] = [];
  const cd: number[][] = [];
  let offset = 0;
  const le = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff);
  for (const f of files) {
    const name = [...new TextEncoder().encode(f.name)];
    const raw = f.deflate ? new Uint8Array(deflateRawSync(f.data)) : f.data;
    const method = f.deflate ? 8 : 0;
    const crc = crc32(f.data);
    const local = [...le(0x04034b50, 4), ...le(20, 2), ...le(0, 2), ...le(method, 2), ...le(0, 4), ...le(crc, 4), ...le(raw.length, 4), ...le(f.data.length, 4), ...le(name.length, 2), ...le(0, 2), ...name, ...raw];
    cd.push([...le(0x02014b50, 4), ...le(20, 2), ...le(20, 2), ...le(0, 2), ...le(method, 2), ...le(0, 4), ...le(crc, 4), ...le(raw.length, 4), ...le(f.data.length, 4), ...le(name.length, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(offset, 4), ...name]);
    parts.push(local);
    offset += local.length;
  }
  const cdBytes = cd.flat();
  const eocd = [...le(0x06054b50, 4), ...le(0, 2), ...le(0, 2), ...le(files.length, 2), ...le(files.length, 2), ...le(cdBytes.length, 4), ...le(offset, 4), ...le(0, 2)];
  return new Uint8Array([...parts.flat(), ...cdBytes, ...eocd]);
}

const nes = new Uint8Array(16 + 16384 * 2);
nes.set([0x4e, 0x45, 0x53, 0x1a]);
const readme = new TextEncoder().encode("hello");
const zipOf = (...files: Parameters<typeof makeZip>[0]) => [readZip(makeZip(files))];
const cores = (id: ZipIdentity) => (id.kind === "game" && id.identity.kind === "game" ? id.identity.candidates.map((c) => c.core.id) : id.kind);

describe("one game in a zip (PR #10 cases)", () => {
  it("finds the one game file and ignores the rest", async () => {
    const id = await identifyZip("s.zip", zipOf({ name: "readme.txt", data: readme }, { name: "Game (USA).nes", data: nes, deflate: true }));
    expect(id.kind).toBe("game");
    if (id.kind === "game") {
      expect(id.innerName).toBe("Game (USA).nes");
      expect(cores(id)).toEqual(["nes"]);
      expect(Buffer.from(id.data).equals(Buffer.from(nes))).toBe(true);
      expect(identifyGame(id.innerName, id.data).kind).toBe("game");
    }
  });

  it("names the file without its folders and loads two disks of one system together", async () => {
    const id = await identifyZip("s.zip", zipOf({ name: "disks/a.d64", data: new Uint8Array(174848) }, { name: "disks/b.d64", data: new Uint8Array(174848) }), { forCore: findCore("c64")! });
    expect(id.kind).toBe("disks");
    if (id.kind === "disks") expect(id.disks.map((d) => d.storedName)).toEqual(["a.d64", "b.d64"]);
  });

  it("limits to the system that was asked for when the zip has a file for it", async () => {
    const mixed = zipOf({ name: "x.nes", data: nes }, { name: "y.sfc", data: new Uint8Array(64 * 1024) });
    expect((await identifyZip("s.zip", mixed)).kind).toBe("choose");
    const id = await identifyZip("s.zip", mixed, { forCore: findCore("nes")! });
    expect(id.kind === "game" && id.innerName).toBe("x.nes");
    // nothing for that system: still reports what the zip holds, so the caller can say "this is a NES game, not SNES"
    const other = await identifyZip("s.zip", zipOf({ name: "x.nes", data: nes }), { forCore: findCore("snes")! });
    expect(cores(other)).toEqual(["nes"]);
  });

  it("applies size rules (Mac floppies)", async () => {
    const id = await identifyZip("s.zip", zipOf({ name: "a.dsk", data: new Uint8Array(1234) }, { name: "b.dsk", data: new Uint8Array(800 * 1024) }), { forCore: findCore("macplus")! });
    expect(id.kind === "game" && id.innerName).toBe("b.dsk");
  });

  it("skips hidden and macOS fork files, and says what is in a zip with no game", async () => {
    const id = await identifyZip("s.zip", zipOf({ name: "__MACOSX/._x.nes", data: nes }, { name: "notes.txt", data: readme }));
    expect(id.kind === "unknown" && id.reason).toContain("no Retrocade core takes");
  });

  it("rejects a damaged entry", async () => {
    const bytes = makeZip([{ name: "x.nes", data: nes }]);
    bytes[40] ^= 0xff; // inside the stored data
    const id = await identifyZip("s.zip", [readZip(bytes)]);
    expect(id.kind === "unknown" && id.reason).toMatch(/CRC32/);
  });

  it("loads a file named by file name alone (the MCP zip_entry form)", async () => {
    const id = await identifyZip("s.zip", zipOf({ name: "a/x.nes", data: nes }, { name: "b/y.nes", data: nes }), { innerFile: "y.nes" });
    expect(id.kind === "game" && id.innerName).toBe("b/y.nes");
  });
});

describe("zips for the newer systems", () => {
  const atr = new Uint8Array(92160 + 16);
  it("recognises Atari 800XL, Game Boy and Game Gear games", async () => {
    expect(cores(await identifyZip("a.zip", zipOf({ name: "game.atr", data: atr, deflate: true })))).toEqual(["atari800"]);
    expect(cores(await identifyZip("a.zip", zipOf({ name: "prog.xex", data: new Uint8Array(4000) })))).toEqual(["atari800"]);
    expect(cores(await identifyZip("a.zip", zipOf({ name: "tetris.gb", data: new Uint8Array(32768), deflate: true })))).toEqual(["gameboy"]);
    expect(cores(await identifyZip("a.zip", zipOf({ name: "color.gbc", data: new Uint8Array(65536) })))).toEqual(["gameboy"]);
    expect(cores(await identifyZip("a.zip", zipOf({ name: "columns.gg", data: new Uint8Array(32768), deflate: true })))).toEqual(["sega8"]);
  });
  it("loads several Atari disks of one game together", async () => {
    const id = await identifyZip("a.zip", zipOf({ name: "g side 2.atr", data: atr }, { name: "g side 1.atr", data: atr }));
    expect(id.kind === "disks" && id.core.id).toBe("atari800");
    expect(id.kind === "disks" && id.disks[0].innerName).toBe("g side 1.atr");
  });
});
