import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer as createHttpServer, type Server } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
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
});
