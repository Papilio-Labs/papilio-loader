// Every byte below is made up (seeded noise, zeros, fake headers); no ROM data is used or stored here.
import { describe, it, expect, vi } from "vitest";
import { deflateRawSync, gzipSync } from "node:zlib";
import {
  ARCADE_RECIPES,
  arcadeGames,
  crc32,
  findCore,
  gunzipData,
  identifyGzip,
  identifyZip,
  isIgnoredZipFile,
  loadGame,
  readZip,
  zipEntryData,
  needsSystemChoice,
  type ArcadeRecipe,
  type BoardAccess,
  type ZipIdentity,
} from "../src/index.js";

const KB = 1024;
const MB = KB * KB;
function noise(seed: number, n: number): Uint8Array {
  const out = new Uint8Array(n);
  let x = seed * 2654435761 >>> 0;
  for (let i = 0; i < n; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; out[i] = x >>> 24; }
  return out;
}
const hex8 = (n: number) => n.toString(16).padStart(8, "0");
const withText = (d: Uint8Array, text: string, at = 0) => { for (let i = 0; i < text.length; i++) d[at + i] = text.charCodeAt(i); return d; };

interface F {
  name: string;
  data: Uint8Array;
  deflate?: boolean;
  /** Override what the zip's file list says. */
  method?: number;
  flags?: number;
  claimSize?: number;
}
/** A real zip file's bytes: local headers, stored or deflated entries, central directory. */
function makeZip(files: F[], opts: { zip64?: boolean } = {}): Uint8Array {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const comp = f.deflate ? deflateRawSync(f.data) : Buffer.from(f.data);
    const method = f.method ?? (f.deflate ? 8 : 0);
    const name = Buffer.from(f.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(f.flags ?? 0, 6); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(f.data), 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(f.claimSize ?? f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, comp);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(f.flags ?? 0, 8); cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc32(f.data), 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(f.claimSize ?? f.data.length, 24);
    cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += 30 + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(opts.zip64 ? 0xffff : files.length, 8); eocd.writeUInt16LE(opts.zip64 ? 0xffff : files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...chunks, cdBuf, eocd]));
}
const zipOf = (...files: F[]) => [readZip(makeZip(files))];

// Made-up game files
const nesRom = () => withText(noise(1, 40 * KB), "NES\x1a");
function snesRom(size = 64 * KB): Uint8Array {
  const body = new Uint8Array(size);
  body[0x7fc0 + 0x1c] = 0x34; body[0x7fc0 + 0x1d] = 0x12; body[0x7fc0 + 0x1e] = 0xcb; body[0x7fc0 + 0x1f] = 0xed;
  return body;
}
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
const adf = (seed: number) => noise(seed, 901120);

const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
const coreOf = (id: ZipIdentity) => (id.kind === "game" && id.identity.kind === "game" ? id.identity.candidates[0].core.id : id.kind === "disks" ? id.core.id : id.kind);

describe("identifyZip: one game in a zip, for every core", () => {
  const cases: [string, string, () => Uint8Array][] = [
    ["nes", "mario.nes", nesRom],
    ["snes", "zelda.sfc", () => snesRom()],
    ["megadrive", "sonic.md", () => noise(2, 128 * KB)],
    ["c64", "game.d64", () => noise(3, 174848)],
    ["amiga", "wb.adf", () => adf(4)],
    ["atarist", "game.st", () => noise(5, 720 * KB)],
    ["a2600", "pitfall.a26", () => noise(6, 4 * KB)],
    ["pce", "bonk.pce", () => noise(7, 256 * KB)],
    ["apple2", "disk.nib", () => noise(8, 232960)],
    ["macplus", "system.dsk", () => noise(9, 800 * KB)],
  ];
  for (const deflate of [false, true]) {
    for (const [core, name, make] of cases) {
      it(`${deflate ? "deflated" : "stored"} ${name} goes to ${core}`, async () => {
        const data = make();
        const id = await identifyZip("pack.zip", zipOf({ name, data, deflate }));
        expect(coreOf(id)).toBe(core);
        if (id.kind === "game") {
          expect(id.innerName).toBe(name);
          expect(id.storedName).toBe(name);
          expect(same(id.data, data)).toBe(true);
        }
      });
    }
  }

  it("saves the game under the inner base name made SD-safe, not the zip's name", async () => {
    const id = await identifyZip("Collection (2026).zip", zipOf({ name: "roms/Super Mario Bros. (World).nes", data: nesRom(), deflate: true }));
    expect(id.kind === "game" && id.storedName).toBe("Super_Mario_Bros._(World).nes");
  });

  it("runs the header checks on the unpacked file", async () => {
    // an NES header makes a .bin an NES game, not a 2600 cartridge
    const nes = await identifyZip("a.zip", zipOf({ name: "mario.bin", data: nesRom(), deflate: true }));
    expect(nes.kind === "game" && nes.identity.kind === "game" && nes.identity.candidates.map((c) => [c.core.id, c.confidence])).toEqual([["nes", "certain"]]);
    const good = await identifyZip("a.zip", zipOf({ name: "z.sfc", data: snesRom(), deflate: true }));
    expect(good.kind === "game" && good.identity.kind === "game" && good.identity.candidates[0].confidence).toBe("certain");
    const weak = await identifyZip("a.zip", zipOf({ name: "z.smc", data: new Uint8Array(64 * KB), deflate: true }));
    expect(weak.kind === "game" && weak.identity.kind === "game" && weak.identity.candidates[0].confidence).toBe("likely");
  });

  it("leaves a .dsk system choice to the owner like a loose file", async () => {
    const id = await identifyZip("a.zip", zipOf({ name: "ldos.dsk", data: new Uint8Array(89600), deflate: true }));
    expect(id.kind === "game" && id.identity.kind === "game" && needsSystemChoice(id.identity)).toBe(true);
  });

  it("reports a zipped Kickstart as a system ROM, not a game", async () => {
    const id = await identifyZip("kick.zip", zipOf({ name: "kick31.rom", data: kick(512 * KB, 40, 63), deflate: true }));
    expect(id.kind).toBe("bios");
    if (id.kind === "bios") { expect(id.rom.slotIds).toEqual(["ks31"]); expect(id.innerName).toBe("kick31.rom"); }
    // even when it is named .bin, which the 2600 core would otherwise claim
    expect((await identifyZip("kick.zip", zipOf({ name: "amiga-os.bin", data: kick(512 * KB, 40, 63) }))).kind).toBe("bios");
  });

  it("gives the Apple II .dsk convert message", async () => {
    const id = await identifyZip("a.zip", zipOf({ name: "karateka.dsk", data: noise(10, 143360), deflate: true }));
    expect(id.kind).toBe("unknown");
    if (id.kind === "unknown") expect(id.reason).toMatch(/convert it to \.nib/);
  });

  it("ignores readmes, art, dot files, folders and __MACOSX", async () => {
    const rom = nesRom();
    const id = await identifyZip("a.zip", zipOf(
      { name: "README.txt", data: noise(11, 100) },
      { name: "__MACOSX/._mario.nes", data: noise(12, 100) },
      { name: ".DS_Store", data: noise(13, 100) },
      { name: "cover.png", data: noise(14, 100) },
      { name: "game/mario.nes", data: rom, deflate: true },
    ));
    expect(id.kind === "game" && id.innerName).toBe("game/mario.nes");
    expect(["README.txt", "__MACOSX/._mario.nes", ".DS_Store", "cover.png", "readme.md", "docs/Read Me"].map(isIgnoredZipFile)).toEqual([true, true, true, true, true, true]);
    expect(isIgnoredZipFile("Sonic.md")).toBe(false);
  });
});

describe("identifyZip: several files", () => {
  it("loads the disks of one game together, in natural order", async () => {
    const id = await identifyZip("big-game.zip", zipOf(
      { name: "Game Disk 10.adf", data: adf(20), deflate: true },
      { name: "Game Disk 2.adf", data: adf(21), deflate: true },
      { name: "Game Disk 1.adf", data: adf(22), deflate: true },
      { name: "Game Disk 9.adf", data: adf(23), deflate: true },
      { name: "readme.txt", data: noise(24, 50) },
    ));
    expect(id.kind).toBe("disks");
    if (id.kind === "disks") {
      expect(id.core.id).toBe("amiga");
      expect(id.disks.map((d) => d.innerName)).toEqual(["Game Disk 1.adf", "Game Disk 2.adf", "Game Disk 9.adf", "Game Disk 10.adf"]);
      expect(same(id.disks[0].data, adf(22))).toBe(true);
      expect(id.disks[0].storedName).toBe("Game_Disk_1.adf");
    }
  });

  it("loads C64 disks of one game too", async () => {
    const id = await identifyZip("g.zip", zipOf({ name: "g-side2.d64", data: noise(30, 174848) }, { name: "g-side1.d64", data: noise(31, 174848) }));
    expect(id.kind === "disks" && id.core.id).toBe("c64");
    expect(id.kind === "disks" && id.disks[0].innerName).toBe("g-side1.d64");
  });

  it("waits for a pick when a collection holds games for different systems", async () => {
    const zip = zipOf({ name: "mario.nes", data: nesRom(), deflate: true }, { name: "zelda.sfc", data: snesRom(), deflate: true });
    const id = await identifyZip("collection.zip", zip);
    expect(id.kind).toBe("choose");
    if (id.kind === "choose") {
      expect(id.options.map((o) => [o.entry, o.coreIds])).toEqual([["mario.nes", ["nes"]], ["zelda.sfc", ["snes"]]]);
    }
    const picked = await identifyZip("collection.zip", zip, { innerFile: "zelda.sfc" });
    expect(coreOf(picked)).toBe("snes");
  });

  it("waits for a pick when a zip holds several cartridges of one system", async () => {
    const id = await identifyZip("nes-pack.zip", zipOf({ name: "a.nes", data: nesRom() }, { name: "b.nes", data: withText(noise(40, 40 * KB), "NES\x1a") }));
    expect(id.kind).toBe("choose");
  });

  it("names a file that is not in the zip", async () => {
    const id = await identifyZip("a.zip", zipOf({ name: "a.nes", data: nesRom() }), { innerFile: "nope.nes" });
    expect(id.kind === "unknown" && id.reason).toMatch(/no file called nope\.nes/);
  });

  it("names what a zip holds when nothing loads", async () => {
    const id = await identifyZip("docs.zip", zipOf({ name: "manual.pdf", data: noise(41, 100) }, { name: "tool.exe", data: noise(42, 100) }));
    expect(id.kind).toBe("unknown");
    if (id.kind === "unknown") expect(id.reason).toMatch(/docs\.zip holds tool\.exe/);
  });
});

describe("identifyZip: MAME zips", () => {
  const arcade = findCore("arcade")!;
  const game = arcadeGames(arcade)[0];
  const fake = ARCADE_RECIPES as Record<string, ArcadeRecipe>;
  const saved = fake[game.id];
  const A = noise(50, 4096), B = noise(51, 2048);

  it("sends a MAME zip with .bin parts to arcade, not to the 2600", async () => {
    fake[game.id] = {
      recipe_version: 1, game: "fake", title: game.name, rom_file: `${game.id}.rom`, size: 6144, mame_zips: ["fake"],
      items: [{ type: "part", name: "a.bin", crc32: hex8(crc32(A)), size: 4096 }, { type: "part", name: "b.bin", crc32: hex8(crc32(B)), size: 2048 }],
    };
    try {
      const id = await identifyZip("whatever.zip", zipOf({ name: "game.1a.bin", data: A, deflate: true }, { name: "game.1b.bin", data: B, deflate: true }));
      expect(id.kind).toBe("arcade");
      if (id.kind === "arcade" && id.identity.kind === "game") expect(id.identity.candidates[0].arcade?.game.id).toBe(game.id);
    } finally {
      fake[game.id] = saved;
    }
  });

  it("does not take an unknown MAME set as a 2600 cartridge", async () => {
    const id = await identifyZip("mystery.zip", zipOf(
      { name: "mystery.1a.bin", data: noise(52, 4096) }, { name: "mystery.2b", data: noise(53, 4096) }, { name: "mystery.prom", data: noise(54, 256) },
    ));
    expect(id.kind).toBe("unknown");
    if (id.kind === "unknown") expect(id.reason).toMatch(/MAME arcade set/);
    // several .bin files and nothing else: listed, never loaded unconfirmed
    const many = await identifyZip("mystery.zip", zipOf({ name: "a.bin", data: noise(55, 4096) }, { name: "b.bin", data: noise(56, 4096) }));
    expect(many.kind).toBe("choose");
  });

  it("does not match arcade when a pick names the file", async () => {
    const id = await identifyZip("m.zip", zipOf({ name: "a.bin", data: noise(57, 4096) }, { name: "b.bin", data: noise(58, 4096) }), { innerFile: "a.bin" });
    expect(coreOf(id)).toBe("a2600");
  });
});

describe("identifyZip: errors", () => {
  const why = async (zips: Parameters<typeof identifyZip>[1], opts?: Parameters<typeof identifyZip>[2]) => {
    const id = await identifyZip("bad.zip", zips, opts);
    expect(id.kind).toBe("unknown");
    return id.kind === "unknown" ? id.reason : "";
  };

  it("says a file is not a zip", () => {
    expect(() => readZip(noise(60, 200))).toThrow(/isn't a zip/);
  });

  it("says a zip is cut short", () => {
    const whole = makeZip([{ name: "a.nes", data: nesRom(), deflate: true }]);
    expect(() => readZip(whole.subarray(0, whole.length - 60))).toThrow(/cut short/);
    // a directory that points past the end
    const bad = whole.slice(); new DataView(bad.buffer).setUint32(bad.length - 6, 0x7fffff00, true);
    expect(() => readZip(bad)).toThrow(/cut short/);
  });

  it("refuses zip64", async () => {
    expect(() => readZip(makeZip([{ name: "a.nes", data: nesRom() }], { zip64: true }))).toThrow(/Zip64/);
    expect(() => readZip(makeZip([{ name: "a.nes", data: nesRom(), claimSize: 0xffffffff }]))).toThrow(/Zip64/);
  });

  it("refuses an encrypted file", async () => {
    expect(await why(zipOf({ name: "a.nes", data: nesRom(), flags: 1 }))).toMatch(/password-protected/);
  });

  it("refuses LZMA and other methods", async () => {
    const reason = await why(zipOf({ name: "a.nes", data: nesRom(), method: 14 }));
    expect(reason).toMatch(/LZMA/);
    expect(reason).toMatch(/a\.nes/);
    expect(await why(zipOf({ name: "a.nes", data: nesRom(), method: 12 }))).toMatch(/bzip2/);
  });

  it("refuses a file over 64 MB and a zip over 256 MB, from the file list alone", async () => {
    const big = await why(zipOf({ name: "disk.hdf", data: new Uint8Array(16), claimSize: 65 * MB }));
    expect(big).toMatch(/65 MB/);
    expect(big).toMatch(/Unzip this one first and drop the image itself/);
    const total = await why(zipOf({ name: "a.adf", data: new Uint8Array(16), claimSize: 60 * MB }, { name: "b.adf", data: new Uint8Array(16), claimSize: 60 * MB },
      { name: "c.adf", data: new Uint8Array(16), claimSize: 60 * MB }, { name: "d.adf", data: new Uint8Array(16), claimSize: 60 * MB }, { name: "e.adf", data: new Uint8Array(16), claimSize: 60 * MB }));
    expect(total).toMatch(/300 MB.*256 MB/);
    expect(total).toMatch(/Unzip this one first/);
  });

  it("keeps each type's own size limit", async () => {
    expect(await why(zipOf({ name: "big.bin", data: new Uint8Array(16), claimSize: 300 * KB }))).toMatch(/holds big\.bin|wrong size/);
  });

  it("stops unpacking as soon as a file passes the size the zip claims (zip bomb)", async () => {
    const data = new Uint8Array(16 * MB); // deflates to a few KB
    const zips = zipOf({ name: "bomb.nes", data, deflate: true, claimSize: 1000 });
    const reason = await why(zips);
    expect(reason).toMatch(/unpacks to more than the 1000 bytes/);
    // the guard cancels the stream instead of reading it all: the call returns quickly
    const t = Date.now();
    await expect(zipEntryData(zips[0], zips[0].entries[0])).rejects.toThrow(/more than/);
    expect(Date.now() - t).toBeLessThan(2000);
  });

  it("says an empty zip is empty", async () => {
    expect(await why([readZip(makeZip([]))])).toMatch(/empty/);
  });

  it("asks to unzip a zip inside a zip first", async () => {
    const inner = makeZip([{ name: "a.nes", data: nesRom() }]);
    expect(await why(zipOf({ name: "inner.zip", data: inner }))).toMatch(/another archive \(inner\.zip\)/);
  });

  it("refuses several zips that aren't one arcade set", async () => {
    const z = readZip(makeZip([{ name: "a.nes", data: nesRom() }]));
    expect(await why([z, z])).toMatch(/one zip at a time/);
  });
});

describe(".gz and .adz", () => {
  it("unpacks an Amiga .adz to its .adf and identifies it", async () => {
    const data = adf(70);
    const id = await identifyGzip("Workbench (1.3).adz", new Uint8Array(gzipSync(data)));
    expect(id.kind).toBe("game");
    if (id.kind === "game") {
      expect(id.innerName).toBe("Workbench (1.3).adf");
      expect(id.storedName).toBe("Workbench_(1.3).adf");
      expect(same(id.data, data)).toBe(true);
      expect(id.identity.kind === "game" && id.identity.candidates[0].core.id).toBe("amiga");
    }
  });
  it("keeps the inner extension of a .gz and refuses what is not gzip", async () => {
    const id = await identifyGzip("game.d64.gz", new Uint8Array(gzipSync(noise(71, 174848))));
    expect(id.kind === "game" && id.innerName).toBe("game.d64");
    const bad = await identifyGzip("x.adz", noise(72, 100));
    expect(bad.kind === "unknown" && bad.reason).toMatch(/isn't a gzip/);
  });
  it("stops a gzip that unpacks past its own size, and one over the cap", async () => {
    const g = new Uint8Array(gzipSync(new Uint8Array(4 * MB)));
    const lying = g.slice(); new DataView(lying.buffer).setUint32(lying.length - 4, 100, true);
    await expect(gunzipData(lying, "x.adz")).rejects.toThrow(/more than/);
    const over = new Uint8Array(gzipSync(new Uint8Array(2 * MB)));
    await expect(gunzipData(over, "x.adz", MB)).rejects.toThrow(/more than the/);
  });
});

describe("loadGame: several disks", () => {
  const status = (features: string) =>
    ["FPGA Companion - Network Recovery", "PAPILIO_APP name=fpga_companion version=v2.2.11", 'PAPILIO_CORE id=0x04 name="NanoMig"', `PAPILIO_FEATURES ${features}`].join("\r\n");
  const amiga = findCore("amiga")!;
  function board(statusText: string, order: string[] = []) {
    return {
      status: vi.fn(async () => statusText),
      installCore: vi.fn(async () => { order.push("install"); }),
      romExists: vi.fn(async () => true),
      upload: vi.fn(async (dir: string, name: string, _d: Uint8Array, o?: { insert?: boolean }) => { order.push(`${name}${o?.insert === false ? " insert=0" : ""}`); return `ok ${dir}/${name}`; }),
    } satisfies BoardAccess;
  }
  const d1 = new Uint8Array(8), d2 = new Uint8Array(8), d3 = new Uint8Array(8);

  it("saves Disk 2.. with insert=0 and inserts Disk 1 last", async () => {
    const order: string[] = [];
    const b = board(status("rom-load type rom-dir"), order);
    const r = await loadGame({
      core: amiga, fileName: "Game Disk 1.adf", data: d1, extraDisks: [{ fileName: "Game Disk 2.adf", data: d2 }, { fileName: "Game Disk 3.adf", data: d3 }],
      board: b, confirmCoreSwitch: async () => true,
    });
    expect(order).toEqual(["Game_Disk_2.adf insert=0", "Game_Disk_3.adf insert=0", "Game_Disk_1.adf"]);
    expect(b.upload).toHaveBeenLastCalledWith("amiga", "Game_Disk_1.adf", d1);
    expect(b.upload).toHaveBeenCalledWith("amiga", "Game_Disk_2.adf", d2, { insert: false });
    expect(r.storedName).toBe("Game_Disk_1.adf");
    expect(r.extraStored).toEqual(["Game_Disk_2.adf", "Game_Disk_3.adf"]);
    expect(r.notes.join(" ")).toMatch(/Disks 2 to 3 are in \/roms\/amiga\//);
  });

  it("loads Disk 1 only, with a note, when Companion has no per-core folders", async () => {
    const b = board(status("rom-load type"));
    const r = await loadGame({ core: amiga, fileName: "g1.adf", data: d1, extraDisks: [{ fileName: "g2.adf", data: d2 }], board: b, confirmCoreSwitch: async () => true });
    expect(b.upload).toHaveBeenCalledTimes(1);
    expect(b.upload).toHaveBeenCalledWith("amiga", "g1.adf", d1);
    expect(r.extraStored).toBeUndefined();
    expect(r.notes.join(" ")).toMatch(/only Disk 1/);
  });

  it("still checks the BIOS and switches the core before any upload", async () => {
    const order: string[] = [];
    const b = board(status("rom-load rom-dir").replace("NanoMig", "C64Nano").replace("id=0x04", "id=0x02"), order);
    await loadGame({ core: amiga, fileName: "g1.adf", data: d1, extraDisks: [{ fileName: "g2.adf", data: d2 }], board: b, confirmCoreSwitch: async () => true, retryDelayMs: 0 });
    expect(order).toEqual(["install", "g2.adf insert=0", "g1.adf"]);

    const trs80 = findCore("trs80")!;
    const noBios = { ...board(status("rom-load rom-dir"), []), romExists: vi.fn(async () => false) };
    await expect(loadGame({ core: trs80, fileName: "a.dsk", data: d1, extraDisks: [{ fileName: "b.dsk", data: d2 }], board: noBios, confirmCoreSwitch: async () => true }))
      .rejects.toMatchObject({ reason: "bios-missing" });
    expect(noBios.upload).not.toHaveBeenCalled();
    expect(noBios.installCore).not.toHaveBeenCalled();
  });

  it("sends the first upload again after a core switch when it fails", async () => {
    const b = board(status("rom-load rom-dir").replace("NanoMig", "C64Nano").replace("id=0x04", "id=0x02"));
    b.upload.mockRejectedValueOnce(new Error("fetch failed"));
    await loadGame({ core: amiga, fileName: "g1.adf", data: d1, extraDisks: [{ fileName: "g2.adf", data: d2 }], board: b, confirmCoreSwitch: async () => true, retryDelayMs: 0 });
    expect(b.upload).toHaveBeenCalledTimes(3);
  });
});
