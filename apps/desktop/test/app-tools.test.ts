import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { afterEach, describe, expect, it } from "vitest";
import { AppSessionManager, PortBusyError, type AppTransport, type AppTransportFactory } from "../src/main/app-session.js";
import { buildArgs, generatedToolNames, sanitizeToolName } from "../src/main/app-tools.js";
import { createServer, releaseSessionAroundResetTools } from "../src/main/mcp-server.js";
import { WifiLogManager } from "../src/main/wifi-log.js";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

type Cmd = { module: string; command: string; help: string; readOnly: boolean; args: Array<{ name: string; type: string; required: boolean; help: string }>; hidden?: boolean };

// A fake Papilio OS app: speaks the "@papilio {json}" protocol the firmware speaks (papilio_os 0.4.0).
function fakeDevice(options: { silent?: boolean; pageSize?: number; extra?: Cmd[]; failList?: boolean; failListTimes?: number } = {}) {
  const commands: Cmd[] = [
    { module: "sys", command: "info", help: "Firmware info", readOnly: true, args: [] },
    { module: "sys", command: "pause", help: "Pause", readOnly: false, args: [] },
    { module: "sys", command: "resume", help: "Resume", readOnly: false, args: [] },
    { module: "sys", command: "continue", help: "Continue", readOnly: false, args: [] },
    { module: "sys", command: "breakpoints", help: "Breakpoints", readOnly: false, args: [{ name: "state", type: "flag", required: false, help: "on or off" }] },
    { module: "wb", command: "read", help: "Read a bus address", readOnly: true, args: [{ name: "addr", type: "int", required: true, help: "Address" }, { name: "width", type: "int", required: false, help: "Bits" }] },
    { module: "wb", command: "write", help: "Write a bus address", readOnly: false, args: [{ name: "addr", type: "int", required: true, help: "Address" }, { name: "value", type: "int", required: true, help: "Value" }, { name: "width", type: "int", required: false, help: "Bits" }] },
    { module: "wb", command: "dump", help: "Dump", readOnly: true, args: [{ name: "addr", type: "int", required: true, help: "A" }, { name: "count", type: "int", required: true, help: "N" }] },
    { module: "rgbled", command: "setrgb", help: "Set LED color (R G B)", readOnly: false, args: [{ name: "r", type: "int", required: true, help: "Red" }, { name: "g", type: "int", required: true, help: "Green" }, { name: "b", type: "int", required: true, help: "Blue" }] },
    { module: "rgbled", command: "tutorial", help: "Interactive", readOnly: false, args: [], hidden: true },
    ...(options.extra ?? []),
  ];
  const memory = new Map<number, number>();
  const calls: string[] = [];
  let paused = false;
  let breakpoints = false;
  const state = { writes: 0, closed: false, opens: 0 };
  let emit: (text: string) => void = () => undefined;
  let onClose: () => void = () => undefined;

  const reply = (obj: unknown) => emit(`@papilio ${JSON.stringify(obj)}\n`);
  const handle = (line: string) => {
    if (!line.startsWith("@papilio ")) return;
    const req = JSON.parse(line.slice(9));
    if (options.silent) return;
    if (req.op === "hello") return reply({ id: req.id, ok: true, protocol: 1, os: "0.4.0", build: "test", readOnly: false, commands: commands.length, paused, breakpoints, uptimeMs: 1 });
    if (req.op === "list") {
      if (options.failList || (options.failListTimes ?? 0) > 0) { if (options.failListTimes) options.failListTimes--; return reply({ id: req.id, ok: false, status: "busy" }); }
      const visible = commands.filter((c) => !c.hidden);
      const from = req.from ?? 0;
      const size = options.pageSize ?? 100;
      const page = visible.slice(from, from + size).map(({ hidden: _h, ...c }) => c);
      return reply({ id: req.id, ok: true, commands: page, ...(from + size < visible.length ? { next: from + size } : {}) });
    }
    if (req.op === "call") {
      const text = req.line ?? [req.module, req.command, ...(req.args ?? [])].join(" ").trim();
      calls.push(text);
      const [m, c, ...a] = text.split(/\s+/);
      const cmd = commands.find((x) => x.module === m && x.command === c);
      if (!cmd) return reply({ id: req.id, ok: false, status: "unknown", output: "" });
      if (cmd.hidden) return reply({ id: req.id, ok: false, status: "hidden", output: "" });
      const ok = (output: string) => reply({ id: req.id, ok: true, status: "ok", output });
      if (m === "wb" && c === "read") { const v = memory.get(Number(a[0])) ?? 0; return ok(`0x${Number(a[0]).toString(16).toUpperCase().padStart(4, "0")} [${a[1] ?? 8}] = 0x${v.toString(16).toUpperCase().padStart(2, "0")} (${v})\n`); }
      if (m === "wb" && c === "write" && Number(a[1]) > 255) return ok("Error: value 0x" + Number(a[1]).toString(16).toUpperCase() + " does not fit in 8 bits\n");
      if (m === "wb" && c === "write") { memory.set(Number(a[0]), Number(a[1])); state.writes++; return ok(`0x${Number(a[0]).toString(16).toUpperCase().padStart(4, "0")} [8] <= 0x${Number(a[1]).toString(16).toUpperCase()}\n`); }
      if (m === "wb" && c === "dump") return ok("0x0000: 00 01 02\n");
      if (m === "rgbled") return ok(`LED set to ${a.join(",")}\n`);
      if (m === "sys" && c === "pause") { paused = true; return ok("Paused\n"); }
      if (m === "sys" && (c === "resume" || c === "continue")) { paused = false; return ok("Resumed\n"); }
      if (m === "sys" && c === "breakpoints") { if (a[0]) breakpoints = a[0] === "on"; return ok(`Breakpoints: ${breakpoints ? "on" : "off"}\n`); }
      return ok("done\n");
    }
    reply({ id: req.id, ok: false, status: "bad_request" });
  };

  const factory: AppTransportFactory = async () => {
    state.opens++;
    state.closed = false;
    const transport: AppTransport = {
      write: async (text) => { for (const line of text.split("\n")) if (line) setImmediate(() => handle(line)); },
      close: async () => { state.closed = true; },
      onData: (cb) => { emit = cb; },
      onClose: (cb) => { onClose = () => cb(); },
    };
    return transport;
  };
  return { factory, commands, calls, state, print: (text: string) => emit(text), event: (obj: unknown) => emit(`@papilio ${JSON.stringify(obj)}\n`), drop: () => onClose() };
}

function managerFor(device: ReturnType<typeof fakeDevice>, extra: Partial<ConstructorParameters<typeof AppSessionManager>[0]> = {}) {
  return new AppSessionManager({
    selectPort: async (explicit) => ({ path: explicit ?? "COM-TEST" }),
    findSameBoard: async (path) => ({ path }),
    factory: device.factory,
    helloTimeoutMs: 300,
    ...extra,
  });
}

async function connect(manager: AppSessionManager) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer({ appDataRoot: "unused-test-data", wifiLog: new WifiLogManager(0), appSessions: manager });
  const client = new Client({ name: "app-tools-test", version: "1.0.0" });
  let listChanged = 0;
  client.setNotificationHandler(ToolListChangedNotificationSchema, () => { listChanged++; });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  cleanup.push(async () => { await manager.disconnect(); await client.close(); await server.close(); });
  return { client, changes: () => listChanged };
}

function body(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as Array<{ type: string; text: string }>;
  return content[0].text;
}
const json = (result: Awaited<ReturnType<Client["callTool"]>>) => JSON.parse(body(result));
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

describe("tool names", () => {
  it("builds names from module and command and avoids existing ones", () => {
    expect(sanitizeToolName("rgb-led", "set rgb")).toBe("rgb_led_set_rgb");
    const cmds = [
      { module: "board", command: "osd", help: "", readOnly: true, args: [] },
      { module: "app", command: "x", help: "", readOnly: true, args: [] },
      { module: "wb", command: "read", help: "", readOnly: true, args: [] },
      { module: "demo", command: "go", help: "", readOnly: true, args: [] },
    ];
    const names = generatedToolNames(cmds, new Set(["board_osd", "flash_device"]));
    expect([...names.values()]).toEqual(["board_osd_cmd", "app_x_cmd", "wb_read", "demo_go"]);
  });
  it("orders arguments by spec and refuses a gap", () => {
    const cmd = { module: "wb", command: "read", help: "", readOnly: true, args: [{ name: "addr", type: "int" as const, required: true, help: "" }, { name: "width", type: "int" as const, required: false, help: "" }, { name: "x", type: "string" as const, required: false, help: "" }] };
    expect(buildArgs(cmd, { addr: 16, width: 8 })).toEqual(["16", "8"]);
    expect(() => buildArgs(cmd, { width: 8 })).toThrow(/addr/);
    expect(() => buildArgs(cmd, { addr: 1, x: "y" })).toThrow(/width/);
  });
});

describe("app session tools", () => {
  it("connects, lists the app's commands across pages and generates one tool per visible command", async () => {
    const device = fakeDevice({ pageSize: 3 });
    const manager = managerFor(device);
    const { client, changes } = await connect(manager);
    expect((await client.listTools()).tools.some((t) => t.name === "rgbled_setrgb")).toBe(false);

    const status = json(await client.callTool({ name: "app_connect", arguments: {} }));
    expect(status).toMatchObject({ connected: true, firmware: "papilio-os", commandCount: 9 });
    await tick();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("rgbled_setrgb");
    expect(names).toContain("wb_read");
    expect(names).toContain("sys_pause");
    expect(names).not.toContain("rgbled_tutorial");   // hidden commands are never listed
    expect(changes()).toBeGreaterThan(0);              // tools/list_changed was sent
    // existing tools are untouched
    expect(names).toContain("flash_device");
    expect(names).toContain("board_osd");
    const led = (await client.listTools()).tools.find((t) => t.name === "rgbled_setrgb");
    expect(led?.annotations?.readOnlyHint).toBe(false);
    expect((await client.listTools()).tools.find((t) => t.name === "wb_read")?.annotations?.readOnlyHint).toBe(true);
  });

  it("turns the LED purple through the generated tool and through app_call / app_raw", async () => {
    const device = fakeDevice();
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    await tick();
    expect(body(await client.callTool({ name: "rgbled_setrgb", arguments: { r: 25, g: 0, b: 25 } }))).toContain("LED set to 25,0,25");
    await client.callTool({ name: "app_call", arguments: { module: "rgbled", command: "setrgb", args: [25, 0, 25] } });
    await client.callTool({ name: "app_raw", arguments: { line: "rgbled setrgb 25 0 25" } });
    expect(device.calls).toEqual(["rgbled setrgb 25 0 25", "rgbled setrgb 25 0 25", "rgbled setrgb 25 0 25"]);
  });

  it("sends an argument with spaces as a whole line, and refuses line breaks", async () => {
    const device = fakeDevice({ extra: [{ module: "hdmi", command: "text", help: "Write text", readOnly: false, args: [{ name: "message", type: "string", required: true, help: "Text" }] }] });
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    await tick();
    const ok = await client.callTool({ name: "hdmi_text", arguments: { message: "Hello from Claude" } });
    expect(ok.isError).toBeFalsy();
    expect(device.calls).toContain("hdmi text Hello from Claude");
    const bad = await client.callTool({ name: "hdmi_text", arguments: { message: "a\nb" } });
    expect(bad.isError).toBe(true);
  });

  it("reads and writes the bus with wishbone_*", async () => {
    const device = fakeDevice();
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    await client.callTool({ name: "wishbone_write", arguments: { address: 0x2000, value: 0xa5 } });
    expect(device.calls[0]).toBe("wb write 0x2000 0xa5");
    expect(json(await client.callTool({ name: "wishbone_read", arguments: { address: "0x2000" } }))).toMatchObject({ address: "0x2000", value: 0xa5, width: 8 });
    expect(body(await client.callTool({ name: "wishbone_dump", arguments: { address: 0, count: 3 } }))).toContain("0x0000: 00 01 02");
    const tools = (await client.listTools()).tools;
    expect(tools.find((t) => t.name === "wishbone_write")?.annotations?.readOnlyHint).toBe(false);
    expect(tools.find((t) => t.name === "wishbone_read")?.annotations?.readOnlyHint).toBe(true);
  });

  it("reports an app error and a hidden command as tool errors", async () => {
    const device = fakeDevice();
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    const hidden = await client.callTool({ name: "app_call", arguments: { module: "rgbled", command: "tutorial" } });
    expect(hidden.isError).toBe(true);
    expect(body(hidden)).toContain("hidden");
    const unknown = await client.callTool({ name: "app_call", arguments: { module: "x", command: "y" } });
    expect(unknown.isError).toBe(true);
    expect(body(unknown)).toContain("unknown");
  });

  it("says so when no Papilio OS app answers (loader or Companion running)", async () => {
    const device = fakeDevice({ silent: true });
    const { client } = await connect(managerFor(device));
    const status = json(await client.callTool({ name: "app_connect", arguments: {} }));
    expect(status.firmware).toBe("not-papilio-os");
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain("rgbled_setrgb");
    const call = await client.callTool({ name: "app_call", arguments: { module: "wb", command: "read", args: [0] } });
    expect(call.isError).toBe(true);
    expect(body(call)).toMatch(/not running a Papilio OS app/);
    expect(names).toContain("wifi_log_read");   // the Companion tools are still there
  });

  it("returns port_busy and never takes the port", async () => {
    const device = fakeDevice();
    const manager = managerFor(device, { factory: async (path) => { throw new PortBusyError(path, "Access denied"); } });
    const { client } = await connect(manager);
    const result = await client.callTool({ name: "app_connect", arguments: {} });
    expect(result.isError).toBe(true);
    expect(body(result)).toContain("port_busy");
  });

  it("keeps the lines the app prints and the breakpoint it reports", async () => {
    const device = fakeDevice();
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    device.print("[tick 5]\n[tick 6]\n");
    device.event({ event: "breakpoint", name: "draw" });
    await tick();
    const log = json(await client.callTool({ name: "app_log_read", arguments: {} }));
    expect(log.lines.join("\n")).toContain("[tick 5]");
    expect(log.lines.join("\n")).toContain("[tick 6]");
    const after = json(await client.callTool({ name: "app_log_read", arguments: { since_seq: log.next_seq } }));
    expect(after.lines).toEqual([]);
    const wait = json(await client.callTool({ name: "app_log_wait", arguments: { pattern: "tick 7", timeout_seconds: 1 } }));
    expect(wait.matched).toBe(false);
    expect(json(await client.callTool({ name: "app_status", arguments: {} })).breakpoint).toBe("draw");
    await client.callTool({ name: "app_continue", arguments: {} });
    expect(json(await client.callTool({ name: "app_status", arguments: {} })).breakpoint).toBeNull();
  });

  it("removes the generated tools on disconnect and when the port drops", async () => {
    const device = fakeDevice();
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    await tick();
    expect((await client.listTools()).tools.some((t) => t.name === "rgbled_setrgb")).toBe(true);
    await client.callTool({ name: "app_disconnect", arguments: {} });
    await tick();
    expect((await client.listTools()).tools.some((t) => t.name === "rgbled_setrgb")).toBe(false);
    await client.callTool({ name: "app_connect", arguments: {} });
    await tick();
    expect((await client.listTools()).tools.some((t) => t.name === "rgbled_setrgb")).toBe(true);
    device.drop();
    await tick();
    expect((await client.listTools()).tools.some((t) => t.name === "rgbled_setrgb")).toBe(false);
    expect(json(await client.callTool({ name: "app_status", arguments: {} })).connected).toBe(false);
  });

  it("names a generated tool with _cmd when it would clash with an existing tool", async () => {
    const device = fakeDevice({ extra: [{ module: "board", command: "osd", help: "Companion-like name", readOnly: true, args: [] }] });
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    await tick();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("board_osd");        // the existing Companion tool
    expect(names).toContain("board_osd_cmd");    // the app's command
  });
});

describe("releasing the port around board resets", () => {
  it("closes the session before a reset tool runs and reconnects afterwards", async () => {
    const device = fakeDevice();
    const manager = managerFor(device);
    const server = new McpServer({ name: "t", version: "1" });
    releaseSessionAroundResetTools(server, manager);
    let sessionOpenDuringTool: boolean | null = null;
    server.tool("flash_device", "fake", {}, async () => {
      sessionOpenDuringTool = manager.current.connected;
      return { content: [{ type: "text" as const, text: "flashed" }] };
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "1" });
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    cleanup.push(async () => { await manager.disconnect(); await client.close(); await server.close(); });

    await manager.ensure();
    expect(manager.current.connected).toBe(true);
    expect(body(await client.callTool({ name: "flash_device", arguments: {} }))).toBe("flashed");
    expect(sessionOpenDuringTool).toBe(false);          // port was free while flashing
    await tick(100);
    expect(manager.current.connected).toBe(true);        // and it is back afterwards
    expect(manager.current.firmware).toBe("papilio-os");
    expect(device.state.opens).toBe(2);
  });

  it("does nothing when no session was open", async () => {
    const device = fakeDevice();
    const manager = managerFor(device);
    const restore = await manager.suspendForReset();
    await restore();
    expect(device.state.opens).toBe(0);
  });
});

describe("review fixes", () => {
  it("ignores a non-object protocol line instead of crashing", async () => {
    const device = fakeDevice();
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    device.print("@papilio null\n@papilio 5\n@papilio [1]\n");
    await tick();
    const log = json(await client.callTool({ name: "app_log_read", arguments: {} }));
    expect(log.lines.join("\n")).toContain("@papilio null");
    expect(json(await client.callTool({ name: "app_status", arguments: {} })).connected).toBe(true);
  });

  it("a failed command discovery leaves nothing connected, and the next connect retries", async () => {
    const device = fakeDevice({ failList: true });
    const manager = managerFor(device);
    const { client } = await connect(manager);
    const failed = await client.callTool({ name: "app_connect", arguments: {} });
    expect(failed.isError).toBe(true);
    expect(manager.current.connected).toBe(false);
    expect(manager.current.ready).toBe(false);
    await client.callTool({ name: "app_connect", arguments: {} });
    expect(device.state.opens).toBe(2);   // reconnected from scratch, not reused
  });

  it("asks again when the app restarts during command discovery", async () => {
    const device = fakeDevice({ failListTimes: 1 });
    const manager = managerFor(device);
    const session = await manager.ensureApp();
    expect(session.ready).toBe(true);
    expect(session.commands.length).toBeGreaterThan(0);
    expect(device.state.opens).toBe(1);
    await manager.disconnect();
  });

  it("flushes console text that has no newline", async () => {
    const device = fakeDevice();
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    device.print("no newline here");
    await tick(300);
    const log = json(await client.callTool({ name: "app_log_read", arguments: {} }));
    expect(log.lines.join("\n")).toContain("no newline here");
    device.print("tail before disconnect");
    await client.callTool({ name: "app_disconnect", arguments: {} });
    const after = json(await client.callTool({ name: "app_log_read", arguments: {} }));
    expect(after.lines.join("\n")).toContain("tail before disconnect");
  });

  it("concurrent connects share one connection", async () => {
    const device = fakeDevice();
    const manager = managerFor(device);
    const [a, b, c] = await Promise.all([manager.ensureApp(), manager.ensureApp(), manager.ensureApp()]);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(a.ready).toBe(true);
    expect(a.commands.length).toBeGreaterThan(0);
    expect(device.state.opens).toBe(1);
    await manager.disconnect();
  });

  it("does not reopen the port while a reset tool is running", async () => {
    const device = fakeDevice();
    const manager = managerFor(device);
    await manager.ensure();
    const restore = await manager.suspendForReset();
    let connected = false;
    const waiting = manager.ensure().then(() => { connected = true; });
    await tick(80);
    expect(connected).toBe(false);
    expect(device.state.opens).toBe(1);
    await restore();
    await waiting;
    expect(device.state.opens).toBe(2);   // restored once, and the waiting caller reused it
    await manager.disconnect();
  });

  it("overlapping resets restore the session once, after the last one", async () => {
    const device = fakeDevice();
    const manager = managerFor(device);
    await manager.ensure();
    const first = await manager.suspendForReset();
    const second = await manager.suspendForReset();
    await first();
    expect(manager.current.connected).toBe(false);   // second reset still running
    await second();
    expect(manager.current.ready).toBe(true);
    expect(device.state.opens).toBe(2);
    await manager.disconnect();
  });

  it("an explicit disconnect cancels a pending restore", async () => {
    const device = fakeDevice();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const manager = managerFor(device, { findSameBoard: async (path) => { await gate; return { path }; } });
    await manager.ensure();
    const restore = await manager.suspendForReset();
    const restored = restore();
    await tick(30);
    const disconnecting = manager.disconnect();
    release();
    await Promise.all([restored, disconnecting]);
    expect(manager.current.connected).toBe(false);
    expect(device.state.opens).toBe(1);
  });

  it("reports a bus write the firmware rejected as a tool error", async () => {
    const device = fakeDevice();
    const { client } = await connect(managerFor(device));
    await client.callTool({ name: "app_connect", arguments: {} });
    const result = await client.callTool({ name: "wishbone_write", arguments: { address: 0, value: 256, width: 8 } });
    expect(result.isError).toBe(true);
    expect(body(result)).toContain("does not fit");
    const other = await client.callTool({ name: "app_call", arguments: { module: "rgbled", command: "setrgb", args: [1, 2, 3] } });
    expect(other.isError).toBeFalsy();
  });
});
