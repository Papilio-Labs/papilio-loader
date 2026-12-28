// board-tools.ts — MCP tools that let an agent watch and operate a running
// FPGA-Companion board over WiFi:
//
//   wifi_log_start / wifi_log_stop   hold or release the UDP 7777 capture
//   wifi_log_read                    page through captured log lines
//   wifi_log_wait                    block until a line matches a pattern
//   board_send_keys                  POST /type: type text and {tokens}
//   board_osd                        open/close/navigate the OSD menu
//   upload_rom                       POST /rom-load: save a ROM/disk image to
//                                    the SD card and insert it into the core
//
// The keyboard tools return the WiFi log lines that arrived while the keys
// were processed. The Companion logs its OSD drawing ("MNU: drawing '<title>'",
// "MNU: row n: <type> '<label>' [selected]", "MNU: file <name> [selected]"),
// so these lines are how an agent sees the menu without a screen.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { sdSafeFileName } from "@papilio-loader/flasher-core";
import type { WifiLogEntry, WifiLogManager, WifiLogStatus } from "./wifi-log.js";

const DEFAULT_HTTP_PORT = 3232;
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const CAPTURE_HOLDER = "mcp";
// Companion rejects /type bodies of 256 bytes or more.
const TYPE_MAX_BODY = 255;
// Firmware timing per typed character: 30 ms hold + 30 ms gap.
const MS_PER_TYPED_CHAR = 60;

const OSD_ACTIONS = ["show", "hide", "toggle", "up", "down", "left", "right", "pgup", "pgdn", "select"] as const;

const KEYS_GRAMMAR = [
  "Text is typed into the running core over the board's SPI keyboard path; {tokens} are special keys:",
  "{enter} {space} (both select the highlighted entry while the OSD is open), {osd} (toggle OSD, like F12),",
  "{show} {hide} {up} {down} {left} {right} {pgup} {pgdn} {select}.",
  "C64 core: letters are typed unshifted (they show as uppercase), '\"' is sent as Shift+2, and supported",
  "symbols are , . / - = ; : * and the shifted digits ! # $ % & ' ( ) (needs Companion e496acf+ for those).",
  "Other characters are skipped. Examples: 'LOAD\"*\",8,1{enter}', 'LOAD\"$\",8{enter}' then 'LIST{enter}'.",
].join(" ");

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

function fail(message: string, details: Record<string, unknown> = {}) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ success: false, error: message, ...details }, null, 2) }],
  };
}

function formatLine(entry: WifiLogEntry): string {
  return `#${entry.seq} ${entry.time.slice(11, 23)} ${entry.source}  ${entry.text}`;
}

function compileRegex(pattern: string, ignoreCase: boolean): RegExp {
  try {
    return new RegExp(pattern, ignoreCase ? "i" : "");
  } catch (error) {
    throw new Error(`Invalid regular expression ${JSON.stringify(pattern)}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Split a /type body into chunks under the firmware limit without cutting a
// {token} in half.
export function chunkKeys(keys: string, maxBytes = TYPE_MAX_BODY): string[] {
  const units: string[] = [];
  for (let i = 0; i < keys.length;) {
    if (keys[i] === "{") {
      const end = keys.indexOf("}", i);
      if (end !== -1) {
        units.push(keys.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    units.push(keys[i]);
    i += 1;
  }
  const chunks: string[] = [];
  let current = "";
  for (const unit of units) {
    if (Buffer.byteLength(current + unit) > maxBytes && current) {
      chunks.push(current);
      current = "";
    }
    current += unit;
  }
  if (current) chunks.push(current);
  return chunks;
}

// Estimated firmware time to process a body: typed characters cost ~60 ms,
// tokens are near-instant menu events.
function typingTimeMs(body: string): number {
  const typed = body.replace(/\{[^}]*\}/g, (token) => (/^\{(enter|return|space)\}$/i.test(token) ? "x" : ""));
  return typed.length * MS_PER_TYPED_CHAR;
}

async function postType(ip: string, port: number, body: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000 + typingTimeMs(body) * 2);
  try {
    let response: Response;
    try {
      response = await fetch(`http://${ip}:${port}/type`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body,
        signal: controller.signal,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Could not reach http://${ip}:${port}/type (${reason}). Check the board IP (wifi_log_read lists the IPs that are logging, and discover_ota_devices scans the LAN).`
      );
    }
    const responseText = (await response.text()).trim();
    if (response.status === 404) {
      throw new Error(
        "This board's firmware has no POST /type endpoint. It needs FPGA-Companion built from branch feature/net-keyboard or later. (The resident loader has no /type either: if the board is in the loader, resume the application first.)"
      );
    }
    if (!response.ok) throw new Error(`POST /type failed with HTTP ${response.status}: ${responseText || response.statusText}`);
    return responseText;
  } finally {
    clearTimeout(timeout);
  }
}

async function ensureCapture(wifiLog: WifiLogManager): Promise<{ status: WifiLogStatus; startedNow: boolean }> {
  const startedNow = !wifiLog.isCapturing(CAPTURE_HOLDER);
  const status = await wifiLog.startCapture(CAPTURE_HOLDER);
  return { status, startedNow };
}

function captureNote(status: WifiLogStatus, startedNow: boolean): string | undefined {
  if (status.type === "error") {
    return `WiFi log capture is not running: ${status.message}. Another program may be holding UDP port 7777 exclusively.`;
  }
  if (startedNow) return "Capture started just now; lines the board logged before this call were not received.";
  return undefined;
}

async function sendKeysAndObserve(
  wifiLog: WifiLogManager,
  ip: string,
  port: number,
  keys: string,
  settleMs: number,
  filter?: RegExp
) {
  const { status, startedNow } = await ensureCapture(wifiLog);
  const startSeq = wifiLog.latestSeq;
  const chunks = chunkKeys(keys);
  const replies: string[] = [];
  for (const chunk of chunks) replies.push(await postType(ip, port, chunk));
  if (settleMs > 0) await new Promise((resolve) => setTimeout(resolve, settleMs));
  wifiLog.flushPending();

  const page = wifiLog.read({ sinceSeq: startSeq, limit: 400, source: ip });
  const lines = filter ? page.lines.filter((entry) => filter.test(entry.text)) : page.lines;
  const warnings = replies.filter((reply) => !/^Typed\.?$/i.test(reply));
  return {
    success: true,
    sent: keys,
    requests: chunks.length,
    board_reply: replies.length === 1 ? replies[0] : replies,
    ...(warnings.length ? { warnings } : {}),
    log: {
      listening: status.type === "connected",
      ...(captureNote(status, startedNow) ? { note: captureNote(status, startedNow) } : {}),
      settle_ms: settleMs,
      next_seq: page.nextSeq,
      lines_hidden_by_filter: page.lines.length - lines.length,
      more: page.more,
      lines: lines.map(formatLine),
    },
  };
}

// Companion's /rom-load streams the body to the SD card; there is no size
// cap beyond the card's free space (FPGA-Companion builds before the cap was
// removed refuse anything over 1 MB). The board writes to the SD card at
// about 23 KB/s (measured Dec 22 2026 with a 4 MB SNES ROM), so allow a
// minute plus 1 s per 10 KB.
export function romUploadTimeoutMs(bytes: number): number {
  return 60000 + Math.ceil(bytes / 10000) * 1000;
}

// The firmware wants a bare file name with an extension and no '/', '\\' or '..'.
export function romUploadName(filePath: string, name?: string): string {
  const fileName = name ?? path.basename(filePath);
  if (!fileName || /[\\/]/.test(fileName) || fileName.includes("..") || !fileName.includes(".")) {
    throw new Error(`Invalid ROM file name ${JSON.stringify(fileName)}: use a bare file name with an extension, such as game.sfc.`);
  }
  return fileName;
}

export interface RomUploadArgs {
  ip: string;
  port: number;
  name: string;
  data: Uint8Array<ArrayBuffer>;
  location?: "roms" | "root";
  /** A core's own folder under /roms (Companion builds with "rom-dir"). */
  dir?: string;
  insert: boolean;
  run: boolean;
}

export async function postRomLoad(args: RomUploadArgs): Promise<string> {
  // FPGA-Companion stores ?name= without URL-decoding it, so send a name that
  // needs no encoding (URLSearchParams would turn "(" into "%28" and " " into
  // "+", and those ended up in the file name on the SD card).
  const params: Array<[string, string]> = [["name", sdSafeFileName(args.name)]];
  if (args.location) params.push(["location", args.location]);
  if (args.dir) params.push(["dir", args.dir]);
  if (!args.insert) params.push(["insert", "0"]);
  if (!args.run) params.push(["run", "0"]);
  const query = params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const url = `http://${args.ip}:${args.port}/rom-load?${query}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), romUploadTimeoutMs(args.data.byteLength));
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: args.data,
        signal: controller.signal,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Could not upload to http://${args.ip}:${args.port}/rom-load (${reason}). Check the board IP (wifi_log_read lists the IPs that are logging, and discover_ota_devices scans the LAN).`
      );
    }
    const responseText = (await response.text()).trim();
    if (response.status === 404) {
      throw new Error(
        "This board has no POST /rom-load endpoint. ROM uploads need FPGA-Companion running (the resident loader has no /rom-load: if the board is in the loader, resume the application first)."
      );
    }
    if (!response.ok) {
      if (/max 1 MB/i.test(responseText)) {
        throw new Error(
          `The board's FPGA-Companion firmware still has the old 1 MB ROM upload cap (this file is ${args.data.byteLength} bytes). Update FPGA-Companion to a build with the cap removed.`
        );
      }
      throw new Error(`POST /rom-load failed with HTTP ${response.status}: ${responseText || response.statusText}`);
    }
    return responseText;
  } finally {
    clearTimeout(timeout);
  }
}

export function registerBoardTools(server: McpServer, wifiLog: WifiLogManager): void {
  server.tool(
    "wifi_log_start",
    "Start capturing the FPGA-Companion WiFi debug log (UDP broadcast on port 7777) into a history buffer of the last 5000 lines, and report which board IPs are logging. Lines are only captured while capture runs; the other wifi_log and board tools start it automatically.",
    { clear: z.boolean().default(false).describe("Discard previously captured lines.") },
    async ({ clear }) => {
      const { status, startedNow } = await ensureCapture(wifiLog);
      const cleared = clear ? wifiLog.clear() : 0;
      if (status.type === "error") return fail(captureNote(status, startedNow) ?? status.message, { state: wifiLog.state() });
      return text({ success: true, started_now: startedNow, cleared_lines: cleared, state: wifiLog.state() });
    }
  );

  server.tool(
    "wifi_log_stop",
    "Stop the MCP capture of the WiFi log. The history is kept. The UDP socket stays open while the Loader's WiFi log window is open.",
    {},
    async () => text({ success: true, was_capturing: wifiLog.stopCapture(CAPTURE_HOLDER), state: wifiLog.state() })
  );

  server.tool(
    "wifi_log_read",
    "Read captured FPGA-Companion WiFi log lines (oldest first; each line is '#<seq> <time> <board ip>  <text>', ANSI colours removed). Without since_seq it returns the newest lines. To follow the log, pass the returned next_seq as since_seq on the next call. OSD activity appears as 'MNU:' lines and network keys as 'NETKBD:' lines.",
    {
      since_seq: z.number().int().min(0).optional().describe("Only lines after this sequence number (use next_seq from the previous call)."),
      limit: z.number().int().min(1).max(2000).default(200),
      grep: z.string().optional().describe("Regular expression; only matching lines are returned."),
      ignore_case: z.boolean().default(true),
      source_ip: z.string().optional().describe("Only lines from this board IP."),
    },
    async ({ since_seq, limit, grep, ignore_case, source_ip }) => {
      let pattern: RegExp | undefined;
      try {
        pattern = grep ? compileRegex(grep, ignore_case) : undefined;
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
      const { status, startedNow } = await ensureCapture(wifiLog);
      const page = wifiLog.read({ sinceSeq: since_seq, limit, grep: pattern, source: source_ip });
      const state = wifiLog.state();
      return text({
        listening: status.type === "connected",
        ...(captureNote(status, startedNow) ? { note: captureNote(status, startedNow) } : {}),
        sources: state.sources,
        buffered_lines: state.bufferedLines,
        next_seq: page.nextSeq,
        more: page.more,
        ...(page.missedLines ? { missed_lines: page.missedLines } : {}),
        lines: page.lines.map(formatLine),
      });
    }
  );

  server.tool(
    "wifi_log_wait",
    "Wait until a WiFi log line matches a regular expression (for example a boot banner, 'MNU: drawing', or an error), then return it with the lines just before it. Only lines after since_seq (default: lines arriving after this call) are considered.",
    {
      pattern: z.string(),
      ignore_case: z.boolean().default(true),
      timeout_ms: z.number().int().min(100).max(120000).default(10000),
      since_seq: z.number().int().min(0).optional(),
      source_ip: z.string().optional(),
      context_lines: z.number().int().min(0).max(100).default(10).describe("Lines before the match to include."),
    },
    async ({ pattern, ignore_case, timeout_ms, since_seq, source_ip, context_lines }) => {
      let regex: RegExp;
      try {
        regex = compileRegex(pattern, ignore_case);
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
      const { status, startedNow } = await ensureCapture(wifiLog);
      if (status.type === "error") return fail(captureNote(status, startedNow) ?? status.message);
      const match = await wifiLog.waitFor({ pattern: regex, timeoutMs: timeout_ms, sinceSeq: since_seq, source: source_ip });
      if (!match) {
        return text({ matched: false, timed_out_after_ms: timeout_ms, next_seq: wifiLog.latestSeq, sources: wifiLog.state().sources });
      }
      return text({
        matched: true,
        line: formatLine(match),
        next_seq: match.seq,
        context: wifiLog.context(match.seq, context_lines, 0).map(formatLine),
      });
    }
  );

  server.tool(
    "board_send_keys",
    `Type keys on a running FPGA-Companion board over WiFi (POST /type on port 3232), as if on a USB keyboard. ${KEYS_GRAMMAR} Bodies longer than 255 bytes are split into several requests. Returns the board's WiFi log lines from the settle window after the keys, so you can see what happened.`,
    {
      ip: z.string().regex(IPV4, "Expected an IPv4 address such as 10.0.4.21"),
      keys: z.string().min(1),
      settle_ms: z.number().int().min(0).max(30000).default(800).describe("How long to keep collecting log lines after the board accepted the keys."),
      http_port: z.number().int().min(1).max(65535).default(DEFAULT_HTTP_PORT),
    },
    async ({ ip, keys, settle_ms, http_port }) => {
      try {
        return text(await sendKeysAndObserve(wifiLog, ip, http_port, keys, settle_ms));
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error), { ip });
      }
    }
  );

  server.tool(
    "board_osd",
    "Drive the FPGA-Companion on-screen menu (OSD) over WiFi, then return the menu's log lines so you can read it without a screen: \"MNU: drawing '<title>'\" names the open menu or file browser, \"MNU: row n: <type> '<label>'\" and \"MNU: file <name>\" list the visible entries, and \"[selected]\" marks the highlighted one (\"[title selected]\" means the title row). Actions: show, hide, toggle (like F12), up, down, left, right, pgup, pgdn, select. The menu shows only a few rows at a time, so scroll with down/pgdn to see more.",
    {
      ip: z.string().regex(IPV4, "Expected an IPv4 address such as 10.0.4.21"),
      action: z.enum(OSD_ACTIONS),
      repeat: z.number().int().min(1).max(50).default(1),
      settle_ms: z.number().int().min(0).max(30000).default(600),
      all_lines: z.boolean().default(false).describe("Return every log line from the settle window, not only OSD (MNU:/NETKBD:) lines."),
      http_port: z.number().int().min(1).max(65535).default(DEFAULT_HTTP_PORT),
    },
    async ({ ip, action, repeat, settle_ms, all_lines, http_port }) => {
      const token = action === "toggle" ? "{osd}" : `{${action}}`;
      try {
        const result = await sendKeysAndObserve(
          wifiLog,
          ip,
          http_port,
          token.repeat(repeat),
          settle_ms,
          all_lines ? undefined : /MNU:|NETKBD:/
        );
        return text(result);
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error), { ip });
      }
    }
  );

  server.tool(
    "upload_rom",
    "Upload a ROM, cartridge or disk image to a running FPGA-Companion board over WiFi (POST /rom-load on port 3232). The board saves it on the SD card (in /roms by default, or the card root with location=root) and inserts it into the running core, as if picked in the OSD file browser. There is no fixed size limit: files are streamed to the SD card, so SNES ROMs, disk and hard-disk images work as long as the card has room (older Companion builds refuse files over 1 MB). On the C64 core the extension picks the slot (.d64/.g64 disk, .crt cartridge, .prg program) and the game is started unless run=false. Returns the board's reply and its WiFi log lines from the upload.",
    {
      ip: z.string().regex(IPV4, "Expected an IPv4 address such as 10.0.4.21"),
      file_path: z.string().min(1).describe("Path to the file on this computer."),
      name: z.string().optional().describe("File name to save on the SD card. Defaults to the file's own name; it must have an extension."),
      location: z.enum(["roms", "root"]).optional().describe("Where on the SD card to save it: /roms (the firmware default) or the card root."),
      insert: z.boolean().default(true).describe("Insert the file into the running core after saving. false only saves it."),
      run: z.boolean().default(true).describe("C64 core only: type LOAD/RUN to start a disk or program."),
      settle_ms: z.number().int().min(0).max(30000).default(500).describe("How long to keep collecting log lines after the board replied."),
      http_port: z.number().int().min(1).max(65535).default(DEFAULT_HTTP_PORT),
    },
    async ({ ip, file_path, name, location, insert, run, settle_ms, http_port }) => {
      try {
        const fileName = romUploadName(file_path, name);
        const info = await stat(file_path);
        if (!info.isFile()) throw new Error(`${file_path} is not a file.`);
        if (info.size === 0) throw new Error(`${file_path} is empty.`);
        const data = new Uint8Array(await readFile(file_path));

        const { status, startedNow } = await ensureCapture(wifiLog);
        const startSeq = wifiLog.latestSeq;
        const started = Date.now();
        const reply = await postRomLoad({ ip, port: http_port, name: fileName, data, location, insert, run });
        const elapsedMs = Date.now() - started;
        if (settle_ms > 0) await new Promise((resolve) => setTimeout(resolve, settle_ms));
        wifiLog.flushPending();
        const page = wifiLog.read({ sinceSeq: startSeq, limit: 400, source: ip });
        return text({
          success: true,
          file: fileName,
          saved_as: sdSafeFileName(fileName),
          bytes: data.byteLength,
          seconds: Math.round(elapsedMs / 100) / 10,
          board_reply: reply,
          log: {
            listening: status.type === "connected",
            ...(captureNote(status, startedNow) ? { note: captureNote(status, startedNow) } : {}),
            next_seq: page.nextSeq,
            more: page.more,
            lines: page.lines.map(formatLine),
          },
        });
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error), { ip, file_path });
      }
    }
  );
}
