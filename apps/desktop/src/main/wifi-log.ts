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
import {
  DEFAULT_HISTORY_LINES,
  LogHistory,
  stripAnsi,
  type WifiLogEntry,
  type WifiLogReadOptions,
  type WifiLogReadResult,
  type WifiLogSourceInfo,
  type WifiLogWaitOptions,
} from "./log-history.js";

export const WIFI_LOG_PORT = 7777;
export { DEFAULT_HISTORY_LINES, stripAnsi };
export type { WifiLogEntry, WifiLogReadOptions, WifiLogReadResult, WifiLogWaitOptions, WifiLogSourceInfo };

type Subscriber = (line: string) => void;
export type WifiLogStatus = { type: "connected" | "error"; message: string };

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

export class WifiLogManager {
  private socket: Socket | null = null;
  private readonly subscribers = new Map<Subscriber, (status: WifiLogStatus) => void>();
  private status: WifiLogStatus | null = null;
  private boundPort: number | null = null;

  private readonly log: LogHistory;
  private readonly captureHolds = new Map<string, () => void>();

  constructor(private readonly port = WIFI_LOG_PORT, historyLimit = DEFAULT_HISTORY_LINES) {
    this.log = new LogHistory(historyLimit);
  }

  private ensureStarted(): void {
    if (this.socket) return;
    this.status = null;
    this.boundPort = null;
    const socket = createSocket({ type: "udp4", reuseAddr: true });
    socket.on("message", (data, rinfo) => {
      const raw = data.toString("utf8");
      const line = raw.replace(/\r+$/g, "");
      for (const subscriber of this.subscribers.keys()) subscriber(line);
      this.log.record(rinfo.address, raw);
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
      this.log.flushPending();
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

  // ---- History (see log-history.ts) ----------------------------------------

  get latestSeq(): number {
    return this.log.latestSeq;
  }

  read(options: WifiLogReadOptions = {}): WifiLogReadResult {
    return this.log.read(options);
  }

  waitFor(options: WifiLogWaitOptions): Promise<WifiLogEntry | null> {
    return this.log.waitFor(options);
  }

  context(seq: number, before: number, after: number): WifiLogEntry[] {
    return this.log.context(seq, before, after);
  }

  clear(): number {
    return this.log.clear();
  }

  flushPending(): void {
    this.log.flushPending();
  }

  state(): WifiLogState {
    return {
      listening: this.socket !== null && this.boundPort !== null,
      port: this.boundPort,
      error: this.status?.type === "error" ? this.status.message : null,
      captureHolders: this.captureHolds.size,
      bufferedLines: this.log.bufferedLines,
      firstSeq: this.log.firstSeq,
      lastSeq: this.log.latestSeq,
      sources: this.log.sourceList(),
    };
  }
}

// Singleton — mirrors the Python module-level `wifi_log_manager` instance.
export const wifiLogManager = new WifiLogManager();
