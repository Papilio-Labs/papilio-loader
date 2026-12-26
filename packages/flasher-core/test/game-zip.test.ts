import { describe, it, expect } from "vitest";
import { deflateRawSync } from "node:zlib";
import { crc32 } from "../src/nvs-image.js";
import { readZip } from "../src/arcade-rom.js";
import { findCore } from "../src/core-catalog.js";
import { identifyGame } from "../src/game-detect.js";
import { listZipGames, extractZipGame, noGameInZipMessage } from "../src/game-zip.js";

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

describe("listZipGames", () => {
  it("finds the one game file and ignores the rest", async () => {
    const zip = readZip(makeZip([{ name: "readme.txt", data: readme }, { name: "Game (USA).nes", data: nes, deflate: true }]));
    const l = listZipGames(zip);
    expect(l.games.map((g) => g.fileName)).toEqual(["Game (USA).nes"]);
    expect(l.games[0].cores.map((c) => c.id)).toEqual(["nes"]);
    expect(l.skipped).toEqual(["readme.txt"]);
    const out = await extractZipGame(zip, l.games[0]);
    expect(out.data).toEqual(nes);
    expect(identifyGame(out.fileName, out.data).kind).toBe("game");
  });

  it("uses the file's own name without folders and lists several candidates", () => {
    const zip = readZip(makeZip([{ name: "disks/a.d64", data: new Uint8Array(174848) }, { name: "disks/b.d64", data: new Uint8Array(174848) }]));
    const l = listZipGames(zip, { only: findCore("c64")! });
    expect(l.games.map((g) => g.fileName)).toEqual(["a.d64", "b.d64"]);
  });

  it("limits to the core that was asked for", () => {
    const zip = readZip(makeZip([{ name: "x.nes", data: nes }]));
    expect(listZipGames(zip, { only: findCore("snes")! }).games).toHaveLength(0);
  });

  it("applies size rules (Mac floppies)", () => {
    const zip = readZip(makeZip([{ name: "a.dsk", data: new Uint8Array(1234) }, { name: "b.dsk", data: new Uint8Array(800 * 1024) }]));
    expect(listZipGames(zip, { only: findCore("macplus")! }).games.map((g) => g.fileName)).toEqual(["b.dsk"]);
  });

  it("skips hidden and macOS fork files, and explains an empty result", () => {
    const zip = readZip(makeZip([{ name: "__MACOSX/._x.nes", data: nes }, { name: "notes.txt", data: readme }]));
    const l = listZipGames(zip);
    expect(l.games).toHaveLength(0);
    expect(noGameInZipMessage("s.zip", l)).toContain("notes.txt");
  });

  it("rejects a damaged entry", async () => {
    const bytes = makeZip([{ name: "x.nes", data: nes }]);
    bytes[40] ^= 0xff; // inside the stored data
    const zip = readZip(bytes);
    await expect(extractZipGame(zip, listZipGames(zip).games[0])).rejects.toThrow(/CRC32/);
  });
});
