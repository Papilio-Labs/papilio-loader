import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer as createHttpServer, type Server } from "node:http";
import { createSocket } from "node:dgram";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { chunkKeys, romUploadName, romUploadTimeoutMs } from "../src/main/board-tools.js";
import { createServer } from "../src/main/mcp-server.js";
import { WifiLogManager } from "../src/main/wifi-log.js";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

// A fake Companion: POST /type records the body and answers like the
// firmware, and also "logs" the OSD's reaction over UDP to the capture port.
async function fakeBoard(options: { typeStatus?: number; logPort?: () => number } = {}) {
  const bodies: string[] = [];
  const udp = createSocket("udp4");
  cleanup.push(() => udp.close());
  const server: Server = createHttpServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      if (req.url !== "/type" || options.typeStatus === 404) {
        res.writeHead(404).end("Nothing matches the given URI");
        return;
      }
      bodies.push(body);
      const logPort = options.logPort?.();
      if (logPort) {
        udp.send(Buffer.from(`I (100) net_recovery: NETKBD: ${body}\r\n\x1b[1;33mMNU: drawing 'Main' [title selected]\x1b[0m\r\nunrelated line\r\n`), logPort, "127.0.0.1");
      }
      res.writeHead(200, { "Content-Type": "text/plain" }).end(body.includes("{bogus}") ? "Typed, but ignored unknown token {bogus}.\r\n" : "Typed.\r\n");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return { bodies, port: address.port };
}

// A fake Companion /rom-load: records the URL and body size, and can mimic
// the old firmware's 1 MB cap.
async function fakeRomBoard(options: { oldCap?: boolean } = {}) {
  const uploads: Array<{ url: string; bytes: number }> = [];
  const server: Server = createHttpServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => { chunks.push(chunk); });
    req.on("end", () => {
      const bytes = Buffer.concat(chunks).byteLength;
      if (!req.url?.startsWith("/rom-load")) {
        res.writeHead(404).end("Nothing matches the given URI");
        return;
      }
      if (options.oldCap && bytes > 1024 * 1024) {
        res.writeHead(400).end("Data too large (max 1 MB)");
        return;
      }
      uploads.push({ url: req.url, bytes });
      res.writeHead(200, { "Content-Type": "text/plain" }).end(`ROM upload successful! ${bytes} bytes -> /sd/roms/x\r\nCartridge inserted.\r\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return { uploads, port: address.port };
}

async function tempFile(name: string, bytes: number): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "rom-upload-"));
  cleanup.push(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, name);
  await writeFile(file, Buffer.alloc(bytes, 0x5a));
  return file;
}

async function connect(wifiLog: WifiLogManager) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer({ appDataRoot: "unused-test-data", wifiLog });
  const client = new Client({ name: "board-tools-test", version: "1.0.0" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  cleanup.push(async () => { await client.close(); await server.close(); });
  cleanup.push(() => wifiLog.stopCapture());
  return client;
}

function parse(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(content[0].text);
}

describe("chunkKeys", () => {
  it("never splits a {token} across /type requests", () => {
    const keys = "A".repeat(250) + "{select}" + "B".repeat(10);
    const chunks = chunkKeys(keys);
    expect(chunks.join("")).toBe(keys);
    expect(chunks.every((chunk) => Buffer.byteLength(chunk) <= 255)).toBe(true);
    expect(chunks[1].startsWith("{select}")).toBe(true);
  });
});

describe("board MCP tools", () => {
  it("advertises the WiFi log and keyboard tools", async () => {
    const client = await connect(new WifiLogManager(0));
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining([
      "wifi_log_start", "wifi_log_stop", "wifi_log_read", "wifi_log_wait", "board_send_keys", "board_osd", "upload_rom",
    ]));
  });

  it("board_osd sends the token and returns the OSD log lines from the settle window", async () => {
    const wifiLog = new WifiLogManager(0);
    const client = await connect(wifiLog);
    const board = await fakeBoard({ logPort: () => wifiLog.state().port ?? 0 });
    const result = await client.callTool({
      name: "board_osd",
      arguments: { ip: "127.0.0.1", http_port: board.port, action: "down", repeat: 2, settle_ms: 200 },
    });
    expect(result.isError).not.toBe(true);
    const body = parse(result);
    expect(board.bodies).toEqual(["{down}{down}"]);
    expect(body.log.lines.some((line: string) => line.includes("MNU: drawing 'Main' [title selected]"))).toBe(true);
    expect(body.log.lines.some((line: string) => line.includes("unrelated"))).toBe(false);
    expect(body.log.lines_hidden_by_filter).toBe(1);
  });

  it("board_send_keys passes text through and surfaces firmware warnings", async () => {
    const wifiLog = new WifiLogManager(0);
    const client = await connect(wifiLog);
    const board = await fakeBoard();
    const body = parse(await client.callTool({
      name: "board_send_keys",
      arguments: { ip: "127.0.0.1", http_port: board.port, keys: 'LOAD"*",8,1{enter}{bogus}', settle_ms: 0 },
    }));
    expect(board.bodies).toEqual(['LOAD"*",8,1{enter}{bogus}']);
    expect(body.warnings).toEqual([expect.stringContaining("{bogus}")]);
  });

  it("explains a board whose firmware has no /type endpoint", async () => {
    const client = await connect(new WifiLogManager(0));
    const board = await fakeBoard({ typeStatus: 404 });
    const result = await client.callTool({
      name: "board_send_keys",
      arguments: { ip: "127.0.0.1", http_port: board.port, keys: "{show}", settle_ms: 0 },
    });
    expect(result.isError).toBe(true);
    expect(parse(result).error).toContain("no POST /type endpoint");
  });

  it("wifi_log_read and wifi_log_wait expose captured lines", async () => {
    const wifiLog = new WifiLogManager(0);
    const client = await connect(wifiLog);
    expect(parse(await client.callTool({ name: "wifi_log_start", arguments: {} })).success).toBe(true);
    const port = wifiLog.state().port!;
    const waiting = client.callTool({ name: "wifi_log_wait", arguments: { pattern: "papilio_app", timeout_ms: 5000 } });
    const sender = createSocket("udp4");
    cleanup.push(() => sender.close());
    await new Promise((resolve) => setTimeout(resolve, 50));
    sender.send(Buffer.from("boot banner\nPAPILIO_APP name=fpga_companion version=v2.2.6\n"), port, "127.0.0.1");
    const waited = parse(await waiting);
    expect(waited.matched).toBe(true);
    expect(waited.line).toContain("PAPILIO_APP");
    expect(waited.context).toHaveLength(2);

    const read = parse(await client.callTool({ name: "wifi_log_read", arguments: { since_seq: 0, grep: "banner" } }));
    expect(read.lines).toEqual([expect.stringMatching(/^#1 .* 127\.0\.0\.1 {2}boot banner$/)]);
    expect(read.sources).toEqual([expect.objectContaining({ ip: "127.0.0.1" })]);

    const bad = await client.callTool({ name: "wifi_log_read", arguments: { grep: "(" } });
    expect(bad.isError).toBe(true);
  });
});

describe("upload_rom", () => {
  it("checks the SD-card file name like the firmware does", () => {
    expect(romUploadName("C:/roms/Super Game.sfc")).toBe("Super Game.sfc");
    expect(romUploadName("/tmp/x.bin", "game.a26")).toBe("game.a26");
    expect(() => romUploadName("/tmp/noext")).toThrow(/extension/);
    expect(() => romUploadName("/tmp/x.bin", "../x.bin")).toThrow();
    expect(() => romUploadName("/tmp/x.bin", "a/b.bin")).toThrow();
  });

  it("gives big files more time", () => {
    expect(romUploadTimeoutMs(4 * 1024 * 1024)).toBeGreaterThan(romUploadTimeoutMs(16 * 1024));
  });

  it("uploads a file larger than 1 MB with the query options", async () => {
    const client = await connect(new WifiLogManager(0));
    const board = await fakeRomBoard();
    const file = await tempFile("big.sfc", 4 * 1024 * 1024);
    const body = parse(await client.callTool({
      name: "upload_rom",
      arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file, location: "root", insert: false, settle_ms: 0 },
    }));
    expect(body.success).toBe(true);
    expect(body.bytes).toBe(4 * 1024 * 1024);
    expect(board.uploads).toEqual([{ url: "/rom-load?name=big.sfc&location=root&insert=0", bytes: 4 * 1024 * 1024 }]);
  });

  it("explains a board that still has the 1 MB cap", async () => {
    const client = await connect(new WifiLogManager(0));
    const board = await fakeRomBoard({ oldCap: true });
    const file = await tempFile("big.sfc", 1024 * 1024 + 1);
    const result = await client.callTool({
      name: "upload_rom",
      arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file, settle_ms: 0 },
    });
    expect(result.isError).toBe(true);
    expect(parse(result).error).toContain("old 1 MB ROM upload cap");
  });

  it("explains a board without /rom-load (resident loader)", async () => {
    const client = await connect(new WifiLogManager(0));
    const board = await fakeBoard();
    const file = await tempFile("game.a26", 4096);
    const result = await client.callTool({
      name: "upload_rom",
      arguments: { ip: "127.0.0.1", http_port: board.port, file_path: file, settle_ms: 0 },
    });
    expect(result.isError).toBe(true);
    expect(parse(result).error).toContain("no POST /rom-load endpoint");
  });
});
