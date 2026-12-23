// Every byte below is made up (seeded noise); no ROM data is used or stored here.
import { describe, it, expect } from "vitest";
import { deflateRawSync } from "node:zlib";
import {
  ARCADE_RECIPES,
  CORE_CATALOG,
  arcadeGames,
  arcadeRecipe,
  buildArcadeRom,
  checkRunningArcadeGame,
  crc32,
  findCore,
  identifyArcadeZips,
  identifyGame,
  loadArcadeGame,
  matchRecipe,
  matchRecipes,
  readZip,
  validateCatalog,
  zipEntryData,
  type ArcadeRecipe,
  type BoardAccess,
} from "../src/index.js";

function noise(seed: number, n: number): Uint8Array {
  const out = new Uint8Array(n);
  let x = seed * 2654435761 >>> 0;
  for (let i = 0; i < n; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; out[i] = x >>> 24; }
  return out;
}
const hex8 = (n: number) => n.toString(16).padStart(8, "0");

/** A real zip file's bytes: central directory, local headers, stored or deflated entries. */
function makeZip(files: { name: string; data: Uint8Array; deflate?: boolean }[]): Uint8Array {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const comp = f.deflate ? deflateRawSync(f.data) : Buffer.from(f.data);
    const name = Buffer.from(f.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(f.deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc32(f.data), 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, comp);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(f.deflate ? 8 : 0, 10);
    cd.writeUInt32LE(crc32(f.data), 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(f.data.length, 24);
    cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += 30 + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...chunks, cdBuf, eocd]));
}

const A = noise(1, 4096), B = noise(2, 2048), C = noise(3, 256), D = noise(4, 1024);
const recipe: ArcadeRecipe = {
  recipe_version: 1, game: "fake", title: "Fake", rom_file: "fake.rom", size: 0x4000, mame_zips: ["fake", "extra"],
  items: [
    { type: "part", name: "a.bin", crc32: hex8(crc32(A)), size: 4096 },
    { type: "part", name: "b.bin", crc32: hex8(crc32(B)), size: 2048, repeat: 2 },
    { type: "literal", hex: "aabb", repeat: 2 },
    { type: "fill", size: 8 },
    { type: "part", name: "c.prom", crc32: hex8(crc32(C)), size: 256 },
  ],
  patches: [{ offset: 0, hex: "ff" }],
  variant_byte: { offset: 0x3fff, value: 3 },
};
function expected(): Uint8Array {
  const body = new Uint8Array(0x4000);
  let o = 0;
  const put = (b: Uint8Array) => { body.set(b, o); o += b.length; };
  put(A); put(B); put(B); put(Uint8Array.of(0xaa, 0xbb, 0xaa, 0xbb)); o += 8; put(C);
  body[0] = 0xff; body[0x3fff] = 3;
  return body;
}

describe("readZip / zipEntryData", () => {
  it("lists entries with their CRC32 and reads stored and deflated data", async () => {
    const zip = readZip(makeZip([{ name: "dir/a.bin", data: A, deflate: true }, { name: "b", data: B }]));
    expect(zip.entries.map((e) => e.name)).toEqual(["dir/a.bin", "b"]);
    expect(zip.entries[0].crc32).toBe(crc32(A));
    expect(await zipEntryData(zip, zip.entries[0])).toEqual(A);
    expect(await zipEntryData(zip, zip.entries[1])).toEqual(B);
  });

  it("refuses non-zip bytes and a damaged entry", async () => {
    expect(() => readZip(noise(9, 100))).toThrow(/isn't a zip/);
    const bytes = makeZip([{ name: "a", data: A }]);
    bytes[30 + 1 + 10] ^= 0xff; // flip a data byte
    const zip = readZip(bytes);
    await expect(zipEntryData(zip, zip.entries[0])).rejects.toThrow(/CRC32/);
  });
});

describe("buildArcadeRom", () => {
  it("builds parts, repeats, literals, fill, patches and the variant byte, finding parts by CRC", async () => {
    const z1 = readZip(makeZip([{ name: "renamed/one", data: A, deflate: true }, { name: "x", data: B }]));
    const z2 = readZip(makeZip([{ name: "other", data: C }]));
    expect(await buildArcadeRom(recipe, [z1, z2])).toEqual(expected());
  });

  it("names the missing parts and the zips the set comes in", async () => {
    const z1 = readZip(makeZip([{ name: "one", data: A }]));
    await expect(buildArcadeRom(recipe, [z1])).rejects.toThrow(/b\.bin, c\.prom.*fake\.zip, extra\.zip/);
  });

  it("accepts a part under an alternate CRC and rejects a wrong size", async () => {
    const other = noise(8, 256);
    const alt: ArcadeRecipe = { ...recipe, items: recipe.items.map((i) => i.type === "part" && i.name === "c.prom" ? { ...i, alt: [hex8(crc32(other))] } : i) };
    const zip = readZip(makeZip([{ name: "a", data: A }, { name: "b", data: B }, { name: "c", data: other }]));
    const out = await buildArcadeRom(alt, [zip]);
    expect(out.subarray(4096 + 4096 + 4 + 8, 4096 + 4096 + 4 + 8 + 256)).toEqual(other);
    const wrongSize: ArcadeRecipe = { ...recipe, items: recipe.items.map((i) => i.type === "part" && i.name === "a.bin" ? { ...i, size: 4000 } : i) };
    await expect(buildArcadeRom(wrongSize, [zip])).rejects.toThrow(/missing/);
  });

  it("checks the final size against the recipe", async () => {
    const zip = readZip(makeZip([{ name: "a", data: A }, { name: "b", data: B }, { name: "c", data: C }]));
    await expect(buildArcadeRom({ ...recipe, size: 0x5000 }, [zip])).rejects.toThrow(/built 16384 bytes/);
  });
});

describe("matching", () => {
  it("scores how much of a recipe the zips cover, ignoring file names", () => {
    const zip = readZip(makeZip([{ name: "q", data: A }, { name: "r", data: D }]));
    const m = matchRecipe(recipe, [zip]);
    expect([m.found, m.needed, m.missing]).toEqual([1, 3, ["b.bin", "c.prom"]]);
    expect(matchRecipes([recipe], [readZip(makeZip([{ name: "z", data: D }]))])).toEqual([]);
  });
});

describe("the arcade catalog", () => {
  const arcade = findCore("arcade")!;

  it("validates, with one recipe and one core file pattern per game", () => {
    expect(validateCatalog(CORE_CATALOG)).toEqual([]);
    expect(arcadeGames(arcade).map((g) => g.id)).toEqual(["pacman", "galaga", "galaxian", "invaders", "centiped", "scramble", "amidar", "frogger", "scobra"]);
    expect(arcadeGames(arcade).some((g) => g.id === "dkong")).toBe(false); // Donkey Kong stays off the Cores page
    expect(arcade.preinstall).toBe(false);
    for (const g of arcadeGames(arcade)) expect(new RegExp(g.assetPattern).test(`${g.id === "centiped" ? "centipede" : g.id}_retrocade.bin`)).toBe(true); // ArcadeNano names the Centipede file after its folder
  });

  it("only accepts ArcadeNano releases from v0.2.0 on (older ones lack default=)", () => {
    const re = new RegExp(arcade.tagPattern);
    expect(["v0.1.1", "v0.1.0-dkong", "v0.1.0"].some((t) => re.test(t))).toBe(false);
    expect(["v0.2.0", "v0.10.3", "v0.2.1"].every((t) => re.test(t))).toBe(true);
  });

  it("has self-consistent recipes: sizes add up, CRCs are 8 hex digits, no ROM bytes", () => {
    for (const [id, r] of Object.entries(ARCADE_RECIPES)) {
      expect(r.rom_file).toBe(`${id}.rom`);
      let total = 0;
      for (const i of r.items) {
        const rep = (i as { repeat?: number }).repeat ?? 1;
        if (i.type === "part") { expect(i.crc32).toMatch(/^[0-9a-f]{8}$/); total += i.size * rep; }
        else if (i.type === "literal") total += (i.hex.length / 2) * rep;
        else total += i.size;
      }
      if (r.variant_byte) total = r.variant_byte.offset + 1;
      expect(total, id).toBe(r.size);
    }
  });

  it("tells the running game from the menu name", () => {
    const pac = arcadeGames(arcade)[0];
    expect(checkRunningArcadeGame('PAPILIO_CORE id=0x00 name="Pac-Man" version="1"', pac)).toBe("running");
    expect(checkRunningArcadeGame('PAPILIO_CORE id=0x00 name="Galaga" version="1"', pac)).toBe("other");
    expect(checkRunningArcadeGame("nothing", pac)).toBe("unknown");
  });
});

describe("identifyArcadeZips / identifyGame", () => {
  const arcade = findCore("arcade")!;
  // A made-up copy of the catalog whose recipes point at our noise, so detection can be tested without ROMs.
  const gameA = arcadeGames(arcade)[0];
  const fakeRecipes = ARCADE_RECIPES as Record<string, ArcadeRecipe>;
  const saved = fakeRecipes[gameA.id];

  it("recognises a zip by the CRC32 values in its file list and reports missing parts", () => {
    fakeRecipes[gameA.id] = { ...recipe, rom_file: `${gameA.id}.rom`, title: gameA.name };
    try {
      const full = makeZip([{ name: "x", data: A }, { name: "y", data: B }, { name: "z", data: C }]);
      const id = identifyGame("whatever.zip", full);
      expect(id.kind).toBe("game");
      if (id.kind === "game") {
        expect(id.candidates[0].arcade?.game.id).toBe(gameA.id);
        expect(id.candidates[0].confidence).toBe("certain");
      }
      const partial = identifyArcadeZips([readZip(makeZip([{ name: "x", data: A }, { name: "y", data: B }]))]);
      expect(partial.kind === "game" && partial.candidates[0].confidence).toBe("likely");
      const none = identifyGame("w.zip", makeZip([{ name: "x", data: D }]));
      expect(none.kind).toBe("unknown");
    } finally {
      fakeRecipes[gameA.id] = saved;
    }
  });

  it("says plainly when a file is not a zip", () => {
    const id = identifyGame("pacman.zip", noise(5, 64));
    expect(id.kind === "unknown" && id.reason).toMatch(/isn't a zip/);
  });
});

describe("loadArcadeGame", () => {
  const arcade = findCore("arcade")!;
  const game = arcadeGames(arcade)[0];
  const fakeRecipes = ARCADE_RECIPES as Record<string, ArcadeRecipe>;
  const saved = fakeRecipes[game.id];
  const status = (name?: string) => ["PAPILIO_APP name=fpga_companion version=v2.2.11", name ? `PAPILIO_CORE id=0x00 name="${name}" version="1"` : "", "PAPILIO_FEATURES rom-load rom-exists"].join("\r\n");
  const zip = () => [readZip(makeZip([{ name: "x", data: A }, { name: "y", data: B }, { name: "z", data: C }]))];
  function board(statusText: string, exists: boolean | null) {
    return {
      status: async () => statusText,
      installCore: async () => {},
      romExists: async () => exists,
      upload: async (dir: string, name: string) => `ROM upload successful! -> /roms/${dir}/${name}`,
    } satisfies BoardAccess;
  }
  const withFake = async (fn: () => Promise<void>) => {
    fakeRecipes[game.id] = { ...recipe, rom_file: `${game.id}.rom`, title: game.name };
    try { await fn(); } finally { fakeRecipes[game.id] = saved; }
  };

  it("builds the .rom, switches to the game's own core and uploads to /roms/arcade/<game>.rom", () => withFake(async () => {
    const b = board(status("Galaga"), false);
    const calls: string[] = [];
    b.installCore = async (c) => { calls.push(`install ${c.id}`); };
    const up = b.upload;
    b.upload = async (dir, name, data) => { calls.push(`upload ${dir}/${name} ${data.length}`); expect(data).toEqual(expected()); return up(dir, name, data); };
    const r = await loadArcadeGame({ core: arcade, game, zips: zip(), board: b, confirmCoreSwitch: async () => true });
    expect(calls).toEqual([`install arcade:${game.id}`, `upload arcade/${game.id}.rom 16384`]);
    expect(r).toMatchObject({ coreInstalled: true, uploaded: true, storedName: `${game.id}.rom` });
  }));

  it("does nothing to the board when the owner declines the core switch", () => withFake(async () => {
    const b = board(status("Galaga"), false);
    await expect(loadArcadeGame({ core: arcade, game, zips: zip(), board: b, confirmCoreSwitch: async () => false })).rejects.toThrow(/Nothing was changed/);
  }));

  it("skips the upload when the .rom is already on the card", () => withFake(async () => {
    let uploaded = false;
    const b = board(status(game.xmlName), true);
    b.upload = async () => { uploaded = true; return ""; };
    const r = await loadArcadeGame({ core: arcade, game, zips: zip(), board: b, confirmCoreSwitch: async () => true });
    expect(uploaded).toBe(false);
    expect(r.uploaded).toBe(false);
    expect(r.notes[0]).toMatch(/already on the SD card/);
    const again = await loadArcadeGame({ core: arcade, game, zips: zip(), board: b, confirmCoreSwitch: async () => true, replaceExisting: true });
    expect(uploaded).toBe(true);
    expect(again.uploaded).toBe(true);
  }));

  it("stops before touching the board when ROM files are missing", () => withFake(async () => {
    let touched = false;
    const b = board(status("Galaga"), false);
    b.installCore = async () => { touched = true; };
    const partial = [readZip(makeZip([{ name: "x", data: A }]))];
    await expect(loadArcadeGame({ core: arcade, game, zips: partial, board: b, confirmCoreSwitch: async () => true })).rejects.toThrow(/ROM files are missing/);
    expect(touched).toBe(false);
  }));

  it("sends the file again after a core switch when the first upload drops", () => withFake(async () => {
    const b = board(status("Galaga"), false);
    let n = 0;
    b.upload = async () => { if (++n === 1) throw new Error("fetch failed"); return "ok"; };
    const r = await loadArcadeGame({ core: arcade, game, zips: zip(), board: b, confirmCoreSwitch: async () => true, retryDelayMs: 0 });
    expect([n, r.reply]).toEqual([2, "ok"]);
  }));

  it("has a recipe for every game", () => {
    for (const g of arcadeGames(arcade)) expect(arcadeRecipe(g).rom_file).toBe(`${g.id}.rom`);
  });
});
