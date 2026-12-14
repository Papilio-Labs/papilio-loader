// wifi-log.ts — Node port of papilio_loader_mcp/api.py's `_WiFiLogManager`.
// Singleton UDP socket on port 7777 (FPGA-Companion's debug log broadcast),
// fanning decoded text lines out to all active subscribers. The Python
// version fans out via SSE to browser clients; here we fan out directly to
// subscriber callbacks, which main/index.ts forwards to the renderer via IPC.
//
// While the socket is bound, every line is also kept in a bounded history
// (sequence number, time, sender IP, ANSI-free text) so MCP tools can read
// what the board logged and wait for a pattern. The MCP tools hold a capture
// subscription of their own, so the socket stays bound when no window is open.
import { createSocket, type Socket } from "node:dgram";

export const WIFI_LOG_PORT = 7777;
export const DEFAULT_HISTORY_LINES = 5000;

// A line split across two datagrams is joined if its tail arrives within this
// window; after that the head is stored as a line of its own.
const PARTIAL_LINE_FLUSH_MS = 250;

type Subscriber = (line: string) => void;
export type WifiLogStatus = { type: "connected" | "error"; message: string };

export interface WifiLogEntry {
  seq: number;
  time: string;
  source: string;
  text: string;
}

export interface WifiLogReadOptions {
  sinceSeq?: number;
  limit?: number;
  grep?: RegExp;
  source?: string;
}

export interface WifiLogReadResult {
  lines: WifiLogEntry[];
  nextSeq: number;
  more: boolean;
  missedLines: number;
}

export interface WifiLogWaitOptions {
  pattern: RegExp;
  timeoutMs: number;
  sinceSeq?: number;
  source?: string;
}

export interface WifiLogSourceInfo {
  ip: string;
  lines: number;
  lastSeen: string;
}

export interface WifiLogState {
  listening: boolean;
  port: number | null;
  error: string | null;
  captureHolders: number;
  bufferedLines: number;
  firstSeq: number | null;
  lastSeq: number;
  sources: WifiLogSourceInfo[];
}

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

export class WifiLogManager {
  private socket: Socket | null = null;
  private readonly subscribers = new Map<Subscriber, (status: WifiLogStatus) => void>();
  private status: WifiLogStatus | null = null;
  private boundPort: number | null = null;

  private readonly history: WifiLogEntry[] = [];
  private lastSeq = 0;
  private readonly partials = new Map<string, { text: string; timer: NodeJS.Timeout }>();
  private readonly sources = new Map<string, WifiLogSourceInfo>();
  private readonly entryListeners = new Set<(entry: WifiLogEntry) => void>();
  private readonly captureHolds = new Map<string, () => void>();

  constructor(private readonly port = WIFI_LOG_PORT, private readonly historyLimit = DEFAULT_HISTORY_LINES) {}

  private ensureStarted(): void {
    if (this.socket) return;
    this.status = null;
    this.boundPort = null;
    const socket = createSocket({ type: "udp4", reuseAddr: true });
    socket.on("message", (data, rinfo) => {
      const raw = data.toString("utf8");
      const line = raw.replace(/\r+$/g, "");
      for (const subscriber of this.subscribers.keys()) subscriber(line);
      this.record(rinfo.address, raw);
    });
    socket.on("listening", () => {
      this.boundPort = socket.address().port;
      this.status = { type: "connected", message: `Listening on UDP ${this.boundPort}` };
      for (const onStatus of this.subscribers.values()) onStatus(this.status);
    });
    socket.on("error", (err) => {
      console.error(`[wifi-log] UDP socket error: ${err.message}`);
      this.status = { type: "error", message: err.message };
      this.boundPort = null;
      if (this.socket === socket) {
        this.socket = null;
        socket.close();
      }
      for (const onStatus of this.subscribers.values()) onStatus(this.status);
    });
    this.socket = socket;
    socket.bind(this.port);
  }

  subscribe(callback: Subscriber, onStatus: (status: WifiLogStatus) => void): () => void {
    this.subscribers.set(callback, onStatus);
    this.ensureStarted();
    if (this.status) onStatus(this.status);
    return () => this.unsubscribe(callback);
  }

  unsubscribe(callback: Subscriber): void {
    this.subscribers.delete(callback);
    // No active listeners left — free the port so other tools (or a second
    // instance during development) can bind it.
    if (this.subscribers.size === 0 && this.socket) {
      this.socket.close();
      this.socket = null;
      this.boundPort = null;
      this.flushAllPartials();
    }
    if (this.subscribers.size === 0) this.status = null;
  }

  // ---- Capture for MCP tools ---------------------------------------------

  // Keep the socket bound on behalf of `holder` (e.g. an MCP session) and
  // resolve once it is listening or has failed to bind.
  async startCapture(holder = "mcp"): Promise<WifiLogStatus> {
    if (!this.captureHolds.has(holder)) {
      let settle!: (status: WifiLogStatus) => void;
      const first = new Promise<WifiLogStatus>((resolve) => { settle = resolve; });
      const callback: Subscriber = () => {};
      const unsubscribe = this.subscribe(callback, (status) => settle(status));
      this.captureHolds.set(holder, unsubscribe);
      const status = await first;
      if (status.type === "error") {
        // Drop the hold so a later call retries the bind.
        this.captureHolds.get(holder)?.();
        this.captureHolds.delete(holder);
      }
      return status;
    }
    if (this.status) return this.status;
    return new Promise<WifiLogStatus>((resolve) => {
      const callback: Subscriber = () => {};
      const unsubscribe = this.subscribe(callback, (status) => { unsubscribe(); resolve(status); });
    });
  }

  stopCapture(holder = "mcp"): boolean {
    const release = this.captureHolds.get(holder);
    if (!release) return false;
    release();
    this.captureHolds.delete(holder);
    return true;
  }

  isCapturing(holder = "mcp"): boolean {
    return this.captureHolds.has(holder);
  }

  // ---- History ------------------------------------------------------------

  private record(source: string, raw: string): void {
    const pending = this.partials.get(source);
    let text = raw;
    if (pending) {
      clearTimeout(pending.timer);
      this.partials.delete(source);
      text = pending.text + raw;
    }
    const parts = text.split("\n");
    const tail = parts.pop() ?? "";
    for (const part of parts) this.push(source, part);
    if (tail.length > 0) {
      const timer = setTimeout(() => this.flushPartial(source), PARTIAL_LINE_FLUSH_MS);
      timer.unref?.();
      this.partials.set(source, { text: tail, timer });
    }
  }

  private flushPartial(source: string): void {
    const pending = this.partials.get(source);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.partials.delete(source);
    this.push(source, pending.text);
  }

  private flushAllPartials(): void {
    for (const source of [...this.partials.keys()]) this.flushPartial(source);
  }

  private push(source: string, rawLine: string): void {
    const text = stripAnsi(rawLine).replace(/\r/g, "");
    if (text.trim().length === 0) return;
    const entry: WifiLogEntry = { seq: ++this.lastSeq, time: new Date().toISOString(), source, text };
    this.history.push(entry);
    if (this.history.length > this.historyLimit) this.history.splice(0, this.history.length - this.historyLimit);
    const info = this.sources.get(source) ?? { ip: source, lines: 0, lastSeen: entry.time };
    info.lines += 1;
    info.lastSeen = entry.time;
    this.sources.set(source, info);
    for (const listener of this.entryListeners) listener(entry);
  }

  get latestSeq(): number {
    return this.lastSeq;
  }

  // Lines newer than `sinceSeq`, oldest first, at most `limit`. Without
  // `sinceSeq` this returns the newest `limit` lines (a tail). `nextSeq` is
  // the value to pass as `sinceSeq` on the next call; `more` means matching
  // lines remain past this page; `missedLines` counts lines that fell out of
  // the history before they could be read.
  read(options: WifiLogReadOptions = {}): WifiLogReadResult {
    const limit = Math.max(1, options.limit ?? 200);
    const matches = (entry: WifiLogEntry) =>
      (!options.source || entry.source === options.source) && (!options.grep || options.grep.test(entry.text));
    const oldestSeq = this.history[0]?.seq ?? this.lastSeq + 1;

    if (options.sinceSeq === undefined) {
      const all = this.history.filter(matches);
      const lines = all.slice(-limit);
      return { lines, nextSeq: this.lastSeq, more: false, missedLines: 0 };
    }

    const missedLines = Math.max(0, oldestSeq - options.sinceSeq - 1);
    const lines: WifiLogEntry[] = [];
    let nextSeq = this.lastSeq;
    let more = false;
    for (const entry of this.history) {
      if (entry.seq <= options.sinceSeq || !matches(entry)) continue;
      if (lines.length === limit) {
        more = true;
        nextSeq = lines[lines.length - 1].seq;
        break;
      }
      lines.push(entry);
    }
    return { lines, nextSeq: Math.max(nextSeq, options.sinceSeq), more, missedLines };
  }

  // Resolve with the first line newer than `sinceSeq` (default: now) that
  // matches `pattern`, or null after `timeoutMs`.
  waitFor(options: WifiLogWaitOptions): Promise<WifiLogEntry | null> {
    const sinceSeq = options.sinceSeq ?? this.lastSeq;
    const matches = (entry: WifiLogEntry) =>
      entry.seq > sinceSeq && (!options.source || entry.source === options.source) && options.pattern.test(entry.text);
    const existing = this.history.find(matches);
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve) => {
      const listener = (entry: WifiLogEntry) => {
        if (!matches(entry)) return;
        cleanup();
        resolve(entry);
      };
      const timer = setTimeout(() => { cleanup(); resolve(null); }, Math.max(0, options.timeoutMs));
      const cleanup = () => {
        clearTimeout(timer);
        this.entryListeners.delete(listener);
      };
      this.entryListeners.add(listener);
    });
  }

  // Lines around `seq` (for showing a wait match in context).
  context(seq: number, before: number, after: number): WifiLogEntry[] {
    return this.history.filter((entry) => entry.seq >= seq - before && entry.seq <= seq + after);
  }

  clear(): number {
    const cleared = this.history.length;
    this.history.length = 0;
    return cleared;
  }

  // Store any half-received line now instead of waiting for its tail.
  flushPending(): void {
    this.flushAllPartials();
  }

  state(): WifiLogState {
    return {
      listening: this.socket !== null && this.boundPort !== null,
      port: this.boundPort,
      error: this.status?.type === "error" ? this.status.message : null,
      captureHolders: this.captureHolds.size,
      bufferedLines: this.history.length,
      firstSeq: this.history[0]?.seq ?? null,
      lastSeq: this.lastSeq,
      sources: [...this.sources.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)),
    };
  }
}

// Singleton — mirrors the Python module-level `wifi_log_manager` instance.
export const wifiLogManager = new WifiLogManager();
