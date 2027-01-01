import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer as createHttpServer, type Server } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { deflateRawSync, gzipSync } from "node:zlib";
import { ARCADE_RECIPES, arcadeGames, crc32, findCore, type ArcadeRecipe } from "@papilio-loader/flasher-core";
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "../src/main/mcp-server.js";
import { WifiLogManager } from "../src/main/wifi-log.js";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

// A fake FPGA-Companion: status page with a PAPILIO_CORE line, /rom-exists and /rom-load.
async function fakeCompanion(coreLine: string, hasKick = true) {
  const uploads: string[] = [];
  const server: Server = createHttpServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      if (url === "/") {
        res.writeHead(200).end(`FPGA Companion - Network Recovery\r\nPAPILIO_APP name=fpga_companion version=v2.2.11\r\n${coreLine}\r\nPAPILIO_FEATURES rom-load type core-info rom-dir rom-exists\r\n`);
      } else if (url.startsWith("/rom-exists")) {
        if (hasKick) res.writeHead(200).end("yes 524288\r\n"); else res.writeHead(404).end("no\r\n");
      } else if (url.startsWith("/rom-load")) {
        uploads.push(url);
        res.writeHead(200).end("ROM upload successful!\r\n");
      } else {
        res.writeHead(404).end("Nothing matches the given URI");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return { uploads, port: address.port };
}

async function connect() {
  const wifiLog = new WifiLogManager(0);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer({ appDataRoot: "unused-test-data", wifiLog });
  const client = new Client({ name: "core-tools-test", version: "1.0.0" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  cleanup.push(async () => { await client.close(); await server.close(); });
  cleanup.push(() => wifiLog.stopCapture());
  return client;
}

async function gameFile(name: string, bytes: Uint8Array) {
  const dir = await mkdtemp(path.join(tmpdir(), "core-tools-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, name);
  await writeFile(file, bytes);
  return file;
}

/** A real zip: made-up bytes only. */
function makeZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const comp = deflateRawSync(f.data);
    const name = Buffer.from(f.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(f.data), 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, comp);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc32(f.data), 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(f.data.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += 30 + name.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...chunks, cdBuf, eocd]));
}
const nes = () => { const d = new Uint8Array(40 * 1024).fill(3); d.set([0x4e, 0x45, 0x53, 0x1a]); return d; };
const hex8 = (n: number) => n.toString(16).padStart(8, "0");

const parse = (r: Awaited<ReturnType<Client["callTool"]>>) => JSON.parse((r.content as Array<{ text: string }>)[0].text);

describe("core MCP tools", () => {
  it("lists the cores", async () => {
    const client = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["list_cores", "get_running_core", "install_core", "load_game"]));
    const cores = parse(await client.callTool({ name: "list_cores", arguments: {} })).cores;
    expect(cores.map((c: { id: string }) => c.id)).toContain("snes");
  });

  it("reads the running core", async () => {
    const board = await fakeCompanion('PAPILIO_CORE id=0x04 name="NanoMig" version="0.2-retrocade"');
    const client = await connect();
    const r = parse(await client.callTool({ name: "get_running_core", arguments: { ip: "127.0.0.1", http_port: board.port } }));
    expect(r.core).toEqual({ id: "amiga", name: "Amiga 500" });
  });

  it("uploads a game into the core's folder when that core runs", async () => {
    const board = await fakeCompanion('PAPILIO_CORE id=0x04 name="NanoMig"');
    const client = await connect();
    const file = await gameFile("Workbench.adf", new Uint8Array(901120));
    const r = parse(await client.callTool({ name: "load_game", arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file } }));
    expect(r.success).toBe(true);
    expect(r.core_installed).toBe(false);
    expect(board.uploads[0]).toBe("/rom-load?name=Workbench.adf&dir=amiga");
  });

  it("uploads names that FPGA-Companion stores as sent (no %28 or +)", async () => {
    const board = await fakeCompanion('PAPILIO_CORE id=0x04 name="NanoMig"');
    const client = await connect();
    const file = await gameFile("Lemmings (1991).adf", new Uint8Array(901120));
    const r = parse(await client.callTool({ name: "load_game", arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file } }));
    expect(r.saved_as).toBe("/roms/amiga/Lemmings_(1991).adf");
    expect(board.uploads[0]).toBe("/rom-load?name=Lemmings_(1991).adf&dir=amiga");
  });

  it("leaves the board alone when another core runs and no switch was allowed", async () => {
    const board = await fakeCompanion('PAPILIO_CORE id=0x02 name="C64Nano"');
    const client = await connect();
    const file = await gameFile("Workbench.adf", new Uint8Array(901120));
    const r = parse(await client.callTool({ name: "load_game", arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file } }));
    expect(r).toMatchObject({ success: false, needs_core_switch: true, running: "Commodore 64" });
    expect(board.uploads).toEqual([]);
  });

  it("asks for core= instead of guessing a .dsk's system", async () => {
    const board = await fakeCompanion('PAPILIO_CORE id=0x02 name="C64Nano"');
    const client = await connect();
    const file = await gameFile("ldos.dsk", new Uint8Array(89600));
    const r = await client.callTool({ name: "load_game", arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file, allow_core_switch: true } });
    expect(r.isError).toBe(true);
    expect(parse(r).error).toMatch(/core=/);
    expect(board.uploads).toEqual([]);
  });

  it("refuses system ROMs as games", async () => {
    const board = await fakeCompanion('PAPILIO_CORE id=0x04 name="NanoMig"');
    const client = await connect();
    const tos = new Uint8Array(192 * 1024); tos[0] = 0x60; tos[2] = 0x01; tos[3] = 0x04;
    const file = await gameFile("tos104.img", tos);
    const r = await client.callTool({ name: "load_game", arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file } });
    expect(r.isError).toBe(true);
    expect(parse(r).error).toMatch(/system ROM/);
  });

  describe("zipped games", () => {
    const run = async (board: { port: number }, file: string, extra: Record<string, unknown> = {}) => {
      const client = await connect();
      const r = await client.callTool({ name: "load_game", arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file, ...extra } });
      return { r, body: parse(r) };
    };

    it("says in list_cores that games can be zipped", async () => {
      const client = await connect();
      const cores = parse(await client.callTool({ name: "list_cores", arguments: {} })).cores as { id: string; note?: string }[];
      expect(cores.find((c) => c.id === "nes")?.note).toMatch(/zipped/);
    });

    it("unpacks a console zip and uploads only the game, named by the file inside", async () => {
      const board = await fakeCompanion('PAPILIO_CORE id=0x07 name="NES"');
      const file = await gameFile("Pack 1.zip", makeZip([{ name: "readme.txt", data: new Uint8Array(20) }, { name: "Mario (World).nes", data: nes() }]));
      const { body } = await run(board, file);
      expect(body).toMatchObject({ success: true, file: "Mario (World).nes", from_zip: "Pack 1.zip", saved_as: "/roms/nes/Mario_(World).nes" });
      expect(board.uploads).toEqual(["/rom-load?name=Mario_(World).nes&dir=nes"]);
    });

    it("lists the games of a collection zip and loads the one named by inner_file", async () => {
      const board = await fakeCompanion('PAPILIO_CORE id=0x07 name="NES"');
      const file = await gameFile("coll.zip", makeZip([{ name: "a.nes", data: nes() }, { name: "b.nes", data: nes() }]));
      const first = await run(board, file);
      expect(first.r.isError).toBe(true);
      expect(first.body).toMatchObject({ needs_inner_file: true, files: [{ inner_file: "a.nes" }, { inner_file: "b.nes" }] });
      expect(board.uploads).toEqual([]);
      const second = await run(board, file, { inner_file: "b.nes" });
      expect(second.body).toMatchObject({ success: true, file: "b.nes" });
      expect(board.uploads).toEqual(["/rom-load?name=b.nes&dir=nes"]);
    });

    it("still takes zip_entry (shipped in v0.5.7), by path or by file name", async () => {
      const board = await fakeCompanion('PAPILIO_CORE id=0x07 name="NES"');
      const file = await gameFile("coll2.zip", makeZip([{ name: "x/a.nes", data: nes() }, { name: "y/b.nes", data: nes() }]));
      const byName = await run(board, file, { zip_entry: "b.nes" });
      expect(byName.body).toMatchObject({ success: true, file: "b.nes" });
      const byPath = await run(board, file, { zip_entry: "x/a.nes" });
      expect(byPath.body).toMatchObject({ success: true, file: "a.nes" });
      expect(board.uploads).toEqual(["/rom-load?name=b.nes&dir=nes", "/rom-load?name=a.nes&dir=nes"]);
      const missing = await run(board, file, { zip_entry: "nope.nes" });
      expect(missing.r.isError).toBe(true);
    });

    it("with core=, loads that system's game from a zip that also holds others", async () => {
      const board = await fakeCompanion('PAPILIO_CORE id=0x07 name="NES"');
      const snesLike = new Uint8Array(64 * 1024);
      const file = await gameFile("mixed.zip", makeZip([{ name: "z.sfc", data: snesLike }, { name: "m.nes", data: nes() }]));
      const { body } = await run(board, file, { core: "nes" });
      expect(body).toMatchObject({ success: true, file: "m.nes" });
    });

    it("loads every disk of a multi-disk zip, Disk 1 inserted last", async () => {
      const board = await fakeCompanion('PAPILIO_CORE id=0x04 name="NanoMig"');
      const adf = (n: number) => new Uint8Array(901120).fill(n);
      const file = await gameFile("game.zip", makeZip([{ name: "Game Disk 2.adf", data: adf(2) }, { name: "Game Disk 1.adf", data: adf(1) }]));
      const { body } = await run(board, file);
      expect(body.success).toBe(true);
      expect(body.other_disks_saved_as).toEqual(["/roms/amiga/Game_Disk_2.adf"]);
      expect(board.uploads).toEqual(["/rom-load?name=Game_Disk_2.adf&dir=amiga&insert=0&run=0", "/rom-load?name=Game_Disk_1.adf&dir=amiga"]);
    });

    it("refuses a zip for another system than core= says", async () => {
      const board = await fakeCompanion('PAPILIO_CORE id=0x07 name="NES"');
      const file = await gameFile("m.zip", makeZip([{ name: "m.nes", data: nes() }]));
      const { r, body } = await run(board, file, { core: "snes" });
      expect(r.isError).toBe(true);
      expect(body.error).toMatch(/Super Nintendo|SNES/);
      expect(board.uploads).toEqual([]);
    });

    it("reports a zip with nothing loadable and a gzipped Amiga disk", async () => {
      const board = await fakeCompanion('PAPILIO_CORE id=0x04 name="NanoMig"');
      const empty = await run(board, await gameFile("docs.zip", makeZip([{ name: "manual.pdf", data: new Uint8Array(10) }])));
      expect(empty.body.error).toMatch(/docs\.zip holds manual\.pdf/);
      const adz = await run(board, await gameFile("Lemmings.adz", new Uint8Array(gzipSync(new Uint8Array(901120)))));
      expect(adz.body).toMatchObject({ success: true, file: "Lemmings.adf", saved_as: "/roms/amiga/Lemmings.adf" });
    });

    it("keeps arcade zips on the arcade path", async () => {
      const game = arcadeGames(findCore("arcade")!)[0];
      const rom = new Uint8Array(2048).fill(9);
      const fake = ARCADE_RECIPES as Record<string, ArcadeRecipe>;
      const saved = fake[game.id];
      fake[game.id] = { recipe_version: 1, game: "fake", title: game.name, rom_file: `${game.id}.rom`, size: 2048, mame_zips: ["fake"], items: [{ type: "part", name: "a.bin", crc32: hex8(crc32(rom)), size: 2048 }] };
      try {
        const board = await fakeCompanion('PAPILIO_CORE id=0x07 name="NES"');
        const file = await gameFile("whatever.zip", makeZip([{ name: "a.bin", data: rom }]));
        const { body } = await run(board, file);
        expect(body).toMatchObject({ success: false, needs_core_switch: true, core: `arcade:${game.id}` });
        expect(board.uploads).toEqual([]);
        const wrong = await run(board, file, { core: "nes" });
        expect(wrong.body.error).toMatch(/arcade game/);
      } finally {
        fake[game.id] = saved;
      }
    });
  });
});
