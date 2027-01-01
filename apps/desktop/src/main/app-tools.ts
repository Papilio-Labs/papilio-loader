// app-tools.ts — MCP tools for a running Papilio OS app (USB serial, machine mode).
//
//   app_connect / app_disconnect / app_status        the session (see app-session.ts)
//   app_list_commands / app_call / app_raw            any command the app registered
//   <module>_<command>                                one generated tool per command, from the app's own list
//   wishbone_read / wishbone_write / wishbone_dump    the `wb` commands of papilio_wishbone_bus
//   app_pause / app_resume / app_continue / app_breakpoints
//   app_log_read / app_log_wait                       lines the app printed (same history type as wifi_log_*)
//
// FPGA-Companion and the resident loader are not Papilio OS apps: the flash tools, wifi_log_*, board_osd and
// board_send_keys keep working for them, and these tools say so when no Papilio OS app answers.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppCommand, AppReply, AppSession, AppSessionManager } from "./app-session.js";

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

function text(value: unknown, isError = false): ToolResult {
  const body = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return isError ? { content: [{ type: "text", text: body }], isError: true } : { content: [{ type: "text", text: body }] };
}

function fail(error: unknown): ToolResult {
  return text(error instanceof Error ? error.message : String(error), true);
}

const RESERVED_PREFIXES = ["app_", "wishbone_", "wifi_log_"];

export function sanitizeToolName(module: string, command: string): string {
  return `${module}_${command}`.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
}

/** Names for the generated tools: never an existing tool name or reserved prefix; `_cmd` suffix on a clash. */
export function generatedToolNames(commands: AppCommand[], taken: Set<string>): Map<AppCommand, string> {
  const result = new Map<AppCommand, string>();
  const used = new Set(taken);
  for (const cmd of commands) {
    if (!cmd.module) continue;
    let name = sanitizeToolName(cmd.module, cmd.command);
    if (!name) continue;
    if (used.has(name) || RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix))) name = `${name}_cmd`;
    let candidate = name;
    for (let n = 2; used.has(candidate); n++) candidate = `${name}_${n}`;
    used.add(candidate);
    result.set(cmd, candidate);
  }
  return result;
}

function argShape(cmd: AppCommand): Record<string, z.ZodType> {
  const shape: Record<string, z.ZodType> = {};
  for (const arg of cmd.args) {
    let schema: z.ZodType =
      arg.type === "int"
        ? z.union([z.number().int(), z.string()]).describe(`${arg.help} (number, or a string such as "0x2000")`)
        : z.string().describe(arg.help);
    if (!arg.required) schema = schema.optional();
    shape[arg.name] = schema;
  }
  return shape;
}

/** Arguments in the command's own order. An optional argument may only be left out at the end. */
export function buildArgs(cmd: AppCommand, input: Record<string, unknown>): string[] {
  const args: string[] = [];
  let gap: string | null = null;
  for (const spec of cmd.args) {
    const value = input[spec.name];
    if (value === undefined || value === null || value === "") {
      if (spec.required) throw new Error(`Missing required argument "${spec.name}".`);
      gap = gap ?? spec.name;
      continue;
    }
    if (gap) throw new Error(`Argument "${spec.name}" needs "${gap}" to be given too (arguments are positional).`);
    args.push(String(value));
  }
  return args;
}

function replyResult(reply: AppReply): ToolResult {
  const output = reply.output ?? "";
  if (reply.ok) return text(output.trim() === "" ? "ok" : output + (reply.truncated ? "\n[output truncated]" : ""));
  const detail = output.trim() ? `: ${output.trim()}` : "";
  return text(`The app refused or failed the command (status: ${reply.status ?? "unknown"})${detail}`, true);
}

/** The wb commands print "Error: ..." and still return ok, so their wrappers turn that into a tool error. */
function wbResult(reply: AppReply): ToolResult {
  const output = reply.output ?? "";
  if (reply.ok && /^\s*Error:/m.test(output)) return text(output.trim(), true);
  return replyResult(reply);
}

function compileRegex(pattern: string, ignoreCase: boolean): RegExp {
  try {
    return new RegExp(pattern, ignoreCase ? "i" : "");
  } catch (error) {
    throw new Error(`Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function hexAddress(value: number | string): string {
  return typeof value === "number" ? `0x${value.toString(16)}` : value;
}

const ADDRESS = z.union([z.number().int().min(0), z.string()]).describe('Bus address, 0 to 0xFFFF (number, or a string such as "0x2000")');
const WIDTH = z.union([z.literal(8), z.literal(16), z.literal(24), z.literal(32)]).optional().describe("Bits per word: 8, 16, 24 or 32 (default 8)");

export interface AppToolsOptions {
  manager: AppSessionManager;
  /** Port to use when a tool is called without a connected session (default: the one board found). */
  defaultPort?: () => string | undefined;
}

export function registerAppTools(server: McpServer, options: AppToolsOptions): void {
  const { manager } = options;
  const readOnly = { readOnlyHint: true, openWorldHint: false };
  const changes = { readOnlyHint: false, openWorldHint: false };

  const app = async (port?: string): Promise<AppSession> => manager.ensureApp(port ?? options.defaultPort?.());
  const run = async (action: (session: AppSession) => Promise<ToolResult>): Promise<ToolResult> => {
    try {
      return await action(await app());
    } catch (error) {
      return fail(error);
    }
  };

  // ---- Session ----------------------------------------------------------------

  server.registerTool(
    "app_connect",
    {
      description:
        "Open the USB console of the board and check whether a Papilio OS app is running (machine mode). On success the app's commands appear as tools. The Loader's other tools (flash, wifi_log, board_osd) stay as they are. The port is held until app_disconnect or until a flash or reset tool releases it.",
      inputSchema: { port: z.string().optional().describe("Serial port; default: the one Retrocade console found") },
      annotations: changes,
    },
    async ({ port }) => {
      try {
        const session = await manager.ensure(port);
        return text({ ...session.status(), note: session.firmware === "not-papilio-os" ? "No Papilio OS app answered. The board may be in the resident loader or running FPGA-Companion." : undefined });
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "app_disconnect",
    { description: "Close the USB console so other programs (a serial monitor, the Loader window) can use it.", inputSchema: {}, annotations: changes },
    async () => {
      await manager.disconnect();
      return text(manager.current.status());
    }
  );

  server.registerTool(
    "app_status",
    {
      description: "Session state: connected port, firmware role (papilio-os, not-papilio-os, unknown), Papilio OS version, command count, pending breakpoint, log size. Does not open the port.",
      inputSchema: {},
      annotations: readOnly,
    },
    async () => text(manager.current.status())
  );

  server.registerTool(
    "app_list_commands",
    {
      description: "List the commands the running Papilio OS app offers (module, command, help, arguments, read-only flag).",
      inputSchema: { module: z.string().optional().describe("Only this module") },
      annotations: readOnly,
    },
    async ({ module }) =>
      run(async (session) => text(session.commands.filter((c) => !module || c.module === module)))
  );

  server.registerTool(
    "app_call",
    {
      description:
        "Run one Papilio OS command by name, for AI apps that do not refresh their tool list. Whether it changes hardware depends on the command (see app_list_commands: readOnly false changes state).",
      inputSchema: {
        module: z.string().describe('Module, for example "rgbled" or "wb"'),
        command: z.string().describe('Command, for example "setrgb"'),
        args: z.array(z.union([z.string(), z.number()])).optional().describe("Arguments in order"),
      },
      annotations: changes,
    },
    async ({ module, command, args }) =>
      run(async (session) => replyResult(await session.call(module, command, (args ?? []).map(String))))
  );

  server.registerTool(
    "app_raw",
    {
      description: "Run one Papilio OS command line exactly as typed in its CLI (for example \"rgbled setrgb 25 0 25\"). For debugging the bridge; prefer the generated tools.",
      inputSchema: { line: z.string() },
      annotations: changes,
    },
    async ({ line }) => run(async (session) => replyResult(await session.callLine(line)))
  );

  // ---- Log ----------------------------------------------------------------------

  server.registerTool(
    "app_log_read",
    {
      description:
        "Read lines the running app printed on the USB console (oldest first; '#<seq> <time> usb:<port>  <text>'). Without since_seq it returns the newest lines. To follow, pass the returned next_seq as since_seq.",
      inputSchema: {
        since_seq: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(2000).default(200),
        grep: z.string().optional().describe("Regular expression; only matching lines"),
        ignore_case: z.boolean().default(true),
      },
      annotations: readOnly,
    },
    async ({ since_seq, limit, grep, ignore_case }) => {
      try {
        const session = manager.current;
        const page = session.readLog({ sinceSeq: since_seq, limit, grep: grep ? compileRegex(grep, ignore_case) : undefined });
        return text({
          connected: session.connected,
          next_seq: page.nextSeq,
          more: page.more,
          missed_lines: page.missedLines,
          lines: page.lines.map((entry) => `#${entry.seq} ${entry.time} ${entry.source}  ${entry.text}`),
        });
      } catch (error) {
        return fail(error);
      }
    }
  );

  server.registerTool(
    "app_log_wait",
    {
      description: "Wait until a line the app prints matches a regular expression (for example a boot banner or an error), then return it with the lines just before it.",
      inputSchema: {
        pattern: z.string(),
        timeout_seconds: z.number().min(0).max(120).default(15),
        since_seq: z.number().int().min(0).optional(),
        ignore_case: z.boolean().default(true),
      },
      annotations: readOnly,
    },
    async ({ pattern, timeout_seconds, since_seq, ignore_case }) => {
      try {
        const session = manager.current;
        const match = await session.waitLog({ pattern: compileRegex(pattern, ignore_case), timeoutMs: timeout_seconds * 1000, sinceSeq: since_seq });
        if (!match) return text({ matched: false, waited_seconds: timeout_seconds, next_seq: session.log.latestSeq });
        return text({
          matched: true,
          line: `#${match.seq} ${match.time} ${match.source}  ${match.text}`,
          context: session.log.context(match.seq, 5, 0).map((entry) => `#${entry.seq} ${entry.text}`),
          next_seq: match.seq,
        });
      } catch (error) {
        return fail(error);
      }
    }
  );

  // ---- Wishbone -------------------------------------------------------------------

  server.registerTool(
    "wishbone_read",
    {
      description: "Read one bus address through the app's `wb read` command (papilio_wishbone_bus). Addresses 0x0000-0xFFFF: slot and extended tiers.",
      inputSchema: { address: ADDRESS, width: WIDTH },
      annotations: readOnly,
    },
    async ({ address, width }) =>
      run(async (session) => {
        const reply = await session.call("wb", "read", [hexAddress(address), ...(width ? [String(width)] : [])]);
        const m = /^(0x[0-9A-Fa-f]+) \[(\d+)\] = (0x[0-9A-Fa-f]+) \((\d+)\)/m.exec(reply.output ?? "");
        if (reply.ok && m) return text({ address: m[1], width: Number(m[2]), value: Number(m[4]), hex: m[3] });
        return wbResult(reply);
      })
  );

  server.registerTool(
    "wishbone_write",
    {
      description: "Write one bus address through the app's `wb write` command. This changes hardware state.",
      inputSchema: { address: ADDRESS, value: z.union([z.number().int().min(0), z.string()]).describe("Value that fits the width"), width: WIDTH },
      annotations: changes,
    },
    async ({ address, value, width }) =>
      run(async (session) => wbResult(await session.call("wb", "write", [hexAddress(address), hexAddress(value), ...(width ? [String(width)] : [])])))
  );

  server.registerTool(
    "wishbone_dump",
    {
      description: "Burst-read 1-256 words starting at an address and return a hex table (`wb dump`).",
      inputSchema: { address: ADDRESS, count: z.number().int().min(1).max(256), width: WIDTH },
      annotations: readOnly,
    },
    async ({ address, count, width }) =>
      run(async (session) => wbResult(await session.call("wb", "dump", [hexAddress(address), String(count), ...(width ? [String(width)] : [])])))
  );

  // ---- Pause and breakpoints ----------------------------------------------------------

  const sys = (name: string, description: string, command: string, args: (input: Record<string, unknown>) => string[] = () => [], schema: Record<string, z.ZodType> = {}) =>
    server.registerTool(name, { description, inputSchema: schema, annotations: changes }, async (input: Record<string, unknown>) =>
      run(async (session) => replyResult(await session.call("sys", command, args(input))))
    );
  sys("app_pause", "Pause the app (`sys pause`). Cooperative: the sketch has to check PapilioOS.isPaused() and keep calling handle().", "pause");
  sys("app_resume", "Resume after app_pause (`sys resume`).", "resume");
  sys("app_continue", "Continue from a breakpoint (`sys continue`). Clears the pending breakpoint shown by app_status.", "continue");
  sys(
    "app_breakpoints",
    "Turn breakpoints on or off, or show the state (`sys breakpoints`). When on, PapilioOS.breakpoint(\"name\") in the sketch stops it until app_continue.",
    "breakpoints",
    (input) => (input.state ? [String(input.state)] : []),
    { state: z.enum(["on", "off"]).optional() }
  );

  // ---- Generated tools ----------------------------------------------------------------

  let generated: Array<{ remove(): void }> = [];
  let signature = "";

  const sync = (): void => {
    const session = manager.current;
    const visible = session.connected && session.firmware === "papilio-os" && session.protocolSupported ? session.commands : [];
    const next = JSON.stringify(visible.map((c) => [c.module, c.command, c.readOnly, c.args.map((a) => [a.name, a.type, a.required])]));
    if (next === signature) return;
    signature = next;
    for (const tool of generated) tool.remove();
    generated = [];
    const taken = new Set(Object.keys((server as unknown as { _registeredTools?: Record<string, unknown> })._registeredTools ?? {}));
    for (const [cmd, name] of generatedToolNames(visible, taken)) {
      const description = `${cmd.help || `${cmd.module} ${cmd.command}`} (Papilio OS: ${cmd.module} ${cmd.command}${cmd.readOnly ? ", read-only" : ", changes state"})`;
      const tool = server.registerTool(
        name,
        { description, inputSchema: argShape(cmd), annotations: cmd.readOnly ? readOnly : changes },
        async (input: Record<string, unknown>) =>
          run(async (session) => replyResult(await session.call(cmd.module, cmd.command, buildArgs(cmd, input))))
      );
      generated.push(tool);
    }
  };

  manager.on("changed", sync);
  const previousClose = server.server.onclose;
  server.server.onclose = () => {
    manager.off("changed", sync);
    previousClose?.();
  };
  sync();
}
