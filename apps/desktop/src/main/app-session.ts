// app-session.ts — USB serial session with a running Papilio OS app (machine mode, "@papilio {json}" lines).
//
// One session per physical board. It owns the console port while connected, probes the firmware with
// `hello`, lists the app's commands, and keeps every other line the app prints in a LogHistory (the same
// history type the WiFi log uses). Anything that resets the board (flashing, loader entry, core switch)
// must close the session first and reopen it afterwards: AppSessionManager.suspendForReset().
import { EventEmitter } from "node:events";
import { SerialPort } from "serialport";
import { LogHistory, type WifiLogEntry } from "./log-history.js";

export const APP_PROTOCOL = 1;
export const APP_PREFIX = "@papilio ";

export type AppFirmware = "unknown" | "papilio-os" | "not-papilio-os";

export interface AppArgSpec {
  name: string;
  type: "string" | "int" | "flag";
  required: boolean;
  help: string;
}

export interface AppCommand {
  module: string;
  command: string;
  help: string;
  readOnly: boolean;
  args: AppArgSpec[];
}

export interface AppHello {
  protocol: number;
  os: string;
  build: string;
  readOnly: boolean;
  commands: number;
  paused: boolean;
  breakpoints: boolean;
  uptimeMs: number;
}

export interface AppReply {
  id: number;
  ok: boolean;
  status?: string;
  output?: string;
  truncated?: boolean;
  [key: string]: unknown;
}

export class PortBusyError extends Error {
  readonly code = "port_busy";
  constructor(path: string, detail: string) {
    super(
      `port_busy: ${path} is in use by another program (the Loader window, a serial monitor or another tool). ` +
        `Close it and try again. (${detail})`
    );
  }
}

// ---- Transport (injectable for tests) --------------------------------------

export interface AppTransport {
  write(text: string): Promise<void>;
  close(): Promise<void>;
  onData(callback: (text: string) => void): void;
  onClose(callback: (error?: Error) => void): void;
}

export type AppTransportFactory = (path: string) => Promise<AppTransport>;

export const serialTransportFactory: AppTransportFactory = async (path) => {
  // Open without touching DTR/RTS: changing them on the native USB port resets the ESP32.
  const port = new SerialPort({ path, baudRate: 115200, autoOpen: false, hupcl: false });
  try {
    await new Promise<void>((resolve, reject) => port.open((error) => (error ? reject(error) : resolve())));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/access denied|busy|in use|EBUSY|EACCES|permission/i.test(message)) throw new PortBusyError(path, message);
    throw error;
  }
  return {
    write: (text) =>
      new Promise<void>((resolve, reject) => {
        port.write(text, (error) => (error ? reject(error) : undefined));
        port.drain((error) => (error ? reject(error) : resolve()));
      }),
    close: () => new Promise<void>((resolve) => (port.isOpen ? port.close(() => resolve()) : resolve())),
    onData: (callback) => port.on("data", (chunk: Buffer) => callback(chunk.toString("utf8"))),
    onClose: (callback) => {
      port.on("close", () => callback());
      port.on("error", (error) => callback(error));
    },
  };
};

// ---- Session -----------------------------------------------------------------

export interface AppSessionStatus {
  connected: boolean;
  port: string | null;
  firmware: AppFirmware;
  protocolSupported: boolean;
  hello: AppHello | null;
  commandCount: number;
  breakpoint: string | null;
  logLines: number;
  lastSeq: number;
  error: string | null;
}

export class AppSession extends EventEmitter {
  readonly log = new LogHistory(2000);
  private transport: AppTransport | null = null;
  private buffer = "";
  private idleTimer: NodeJS.Timeout | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (reply: AppReply) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
  private queue: Promise<unknown> = Promise.resolve();

  path: string | null = null;
  firmware: AppFirmware = "unknown";
  hello: AppHello | null = null;
  commands: AppCommand[] = [];
  breakpoint: string | null = null;
  lastError: string | null = null;

  constructor(private readonly factory: AppTransportFactory = serialTransportFactory) {
    super();
  }

  get connected(): boolean {
    return this.transport !== null;
  }

  /** Connected and the handshake (hello and command list) has finished. */
  get ready(): boolean {
    return this.transport !== null && this.firmware !== "unknown";
  }

  get protocolSupported(): boolean {
    return this.hello !== null && Math.floor(this.hello.protocol) <= APP_PROTOCOL;
  }

  get source(): string {
    return `usb:${this.path ?? "none"}`;
  }

  status(): AppSessionStatus {
    return {
      connected: this.connected,
      port: this.path,
      firmware: this.firmware,
      protocolSupported: this.protocolSupported,
      hello: this.hello,
      commandCount: this.commands.length,
      breakpoint: this.breakpoint,
      logLines: this.log.bufferedLines,
      lastSeq: this.log.latestSeq,
      error: this.lastError,
    };
  }

  /** Open the port and probe. Resolves when the firmware role is known. */
  async connect(path: string, options: { helloTimeoutMs?: number } = {}): Promise<AppSessionStatus> {
    if (this.transport) await this.disconnect();
    this.flushText(true);
    this.lastError = null;
    this.path = path;
    this.firmware = "unknown";
    this.hello = null;
    this.commands = [];
    this.breakpoint = null;
    this.buffer = "";
    let transport: AppTransport;
    try {
      transport = await this.factory(path);
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.emit("changed");
      throw error;
    }
    this.transport = transport;
    transport.onData((text) => this.feed(text));
    transport.onClose((error) => this.handleClose(transport, error));

    const deadline = Date.now() + (options.helloTimeoutMs ?? 8000);
    let hello: AppReply | null = null;
    while (!hello && Date.now() < deadline && this.transport === transport) {
      try {
        hello = await this.requestRaw({ op: "hello" }, 1000);
      } catch {
        // no answer yet (booting, or another firmware): try again until the deadline
      }
    }
    if (this.transport !== transport) {
      this.emit("changed");
      return this.status();
    }
    if (hello && hello.ok) {
      this.hello = hello as unknown as AppHello;
      this.firmware = "papilio-os";
      if (this.protocolSupported) {
        try {
          // Opening the port can reset the board (native USB); if the app restarts mid-discovery, ask again.
          for (let attempt = 0; ; attempt++) {
            try {
              await this.refreshCommands();
              break;
            } catch (error) {
              if (attempt >= 2 || this.transport !== transport) throw error;
              const retryDeadline = Date.now() + 6000;
              let again: AppReply | null = null;
              while (!again && Date.now() < retryDeadline && this.transport === transport) {
                try {
                  again = await this.requestRaw({ op: "hello" }, 1000);
                } catch {
                  // still restarting
                }
              }
              if (again?.ok) this.hello = again as unknown as AppHello;
            }
          }
        } catch (error) {
          // Leave nothing half-initialised: the next connect starts from scratch and retries discovery.
          const message = error instanceof Error ? error.message : String(error);
          await this.disconnect();
          this.lastError = `command discovery failed: ${message}`;
          this.emit("changed");
          throw new Error(this.lastError);
        }
      } else this.lastError = `The app speaks machine protocol ${this.hello.protocol}; this Loader supports ${APP_PROTOCOL}. Update the Loader.`;
    } else {
      this.firmware = "not-papilio-os";
    }
    this.emit("changed");
    return this.status();
  }

  async disconnect(): Promise<void> {
    const transport = this.transport;
    this.transport = null;
    this.firmware = "unknown";
    this.hello = null;
    this.commands = [];
    this.rejectAll(new Error("disconnected"));
    this.flushText(true);
    this.log.flushPending();
    if (transport) await transport.close().catch(() => undefined);
    this.emit("changed");
  }

  private handleClose(transport: AppTransport, error?: Error): void {
    if (this.transport !== transport) return;
    this.transport = null;
    this.lastError = error ? error.message : "The serial port closed.";
    this.firmware = "unknown";
    this.hello = null;
    this.commands = [];
    this.rejectAll(new Error("The serial port closed."));
    this.flushText(true);
    this.emit("changed");
  }

  private rejectAll(error: Error): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(error);
      this.pending.delete(id);
    }
  }

  private feed(text: string): void {
    this.buffer += text;
    let newline: number;
    while ((newline = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r+$/, "");
      this.buffer = this.buffer.slice(newline + 1);
      this.handleLine(line);
    }
    if (this.buffer.length > 8192) {
      this.log.push(this.source, this.buffer);
      this.buffer = "";
    }
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = this.buffer ? setTimeout(() => this.flushText(false), 150) : null;
  }

  /**
   * Console text that never got a newline (Serial.print) goes to the log once the line has been idle.
   * An incomplete machine frame (it starts with, or is a start of, "@papilio ") is kept for its newline,
   * unless the session is being torn down.
   */
  private flushText(force: boolean): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (!this.buffer) return;
    const partialFrame = this.buffer.includes(APP_PREFIX) || APP_PREFIX.startsWith(this.buffer);
    if (partialFrame && !force) return;
    if (!partialFrame) this.log.push(this.source, this.buffer);
    this.buffer = "";
  }

  private handleLine(line: string): void {
    const at = line.indexOf(APP_PREFIX);
    if (at < 0) {
      this.log.push(this.source, line);
      return;
    }
    if (at > 0) this.log.push(this.source, line.slice(0, at));
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(line.slice(at + APP_PREFIX.length));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        this.log.push(this.source, line);
        return;
      }
      message = parsed as Record<string, unknown>;
    } catch {
      this.log.push(this.source, line);
      return;
    }
    if (typeof message.event === "string") {
      if (message.event === "breakpoint" && typeof message.name === "string") {
        this.breakpoint = message.name;
        this.emit("changed");
      }
      this.log.push(this.source, `[event] ${JSON.stringify(message)}`);
      return;
    }
    const id = typeof message.id === "number" ? message.id : NaN;
    const entry = this.pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(id);
    entry.resolve(message as unknown as AppReply);
  }

  private requestRaw(fields: Record<string, unknown>, timeoutMs: number): Promise<AppReply> {
    const transport = this.transport;
    if (!transport) return Promise.reject(new Error("Not connected to a Papilio OS app."));
    const id = this.nextId++;
    return new Promise<AppReply>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timeout: no reply from the app within ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      transport.write(`${APP_PREFIX}${JSON.stringify({ id, ...fields })}\n`).catch((error: unknown) => {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  /** Send one request; requests are sent one at a time. */
  request(fields: Record<string, unknown>, timeoutMs = 4000): Promise<AppReply> {
    const run = () => this.requestRaw(fields, timeoutMs);
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  async refreshCommands(): Promise<AppCommand[]> {
    const commands: AppCommand[] = [];
    let from = 0;
    for (let page = 0; page < 40; page++) {
      const reply = await this.request({ op: "list", from });
      if (!reply.ok || !Array.isArray(reply.commands)) throw new Error(`list failed: ${reply.status ?? "no commands"}`);
      commands.push(...(reply.commands as AppCommand[]));
      if (typeof reply.next !== "number") break;
      from = reply.next;
    }
    this.commands = commands;
    return commands;
  }

  /** Run one Papilio OS command line, e.g. "rgbled setrgb 25 0 25". */
  async callLine(line: string, timeoutMs = 6000): Promise<AppReply> {
    const reply = await this.request({ op: "call", line }, timeoutMs);
    this.noteResult(line, reply);
    return reply;
  }

  async call(module: string, command: string, args: string[] = [], timeoutMs = 6000): Promise<AppReply> {
    if (args.some((arg) => /[\r\n]/.test(arg))) throw new Error("Command arguments cannot contain line breaks.");
    // The args form cannot carry a space. A command that takes the rest of the line (hdmi text Hello world)
    // gets the whole line instead, which the app splits on spaces itself.
    if (args.some((arg) => /\s/.test(arg))) return this.callLine([module, command, ...args].filter(Boolean).join(" "), timeoutMs);
    const reply = await this.request({ op: "call", module, command, args }, timeoutMs);
    this.noteResult(`${module} ${command}`, reply);
    return reply;
  }

  private noteResult(what: string, reply: AppReply): void {
    if (reply.ok && /^sys (resume|continue)\b/.test(what)) {
      this.breakpoint = null;
      this.emit("changed");
    }
  }

  async paused(): Promise<boolean> {
    const reply = await this.request({ op: "hello" });
    return reply.paused === true;
  }

  readLog(options: Parameters<LogHistory["read"]>[0] = {}) {
    return this.log.read(options);
  }

  waitLog(options: Parameters<LogHistory["waitFor"]>[0]): Promise<WifiLogEntry | null> {
    return this.log.waitFor(options);
  }
}

// ---- Manager -----------------------------------------------------------------

export interface AppSessionDeps {
  /** Pick the console port (explicit path, or the one unambiguous board). */
  selectPort: (explicitPath?: string) => Promise<{ path: string }>;
  /** After a reset, wait for the same physical board and return its port. */
  findSameBoard?: (path: string) => Promise<{ path: string }>;
  factory?: AppTransportFactory;
  /** How long a connect waits for the app to answer hello (default 8000 ms). */
  helloTimeoutMs?: number;
}

/** One session, shared by every MCP server instance in the process. */
export class AppSessionManager extends EventEmitter {
  private readonly session: AppSession;

  constructor(private deps: AppSessionDeps) {
    super();
    this.session = new AppSession(deps.factory);
    this.session.on("changed", () => this.emit("changed"));
  }

  configure(deps: AppSessionDeps): void {
    this.deps = deps;
  }

  get current(): AppSession {
    return this.session;
  }

  private lock: Promise<unknown> = Promise.resolve();
  private resetting = 0;
  private resetWaiters: Array<() => void> = [];
  private generation = 0;
  private savedPath: string | null = null;
  private restoring: Promise<void> | null = null;

  /** Port changes (connect, disconnect, reset suspend, restore) run one at a time. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => undefined);
    return run;
  }

  private async waitForResets(): Promise<void> {
    while (this.resetting > 0) await new Promise<void>((resolve) => this.resetWaiters.push(resolve));
    await this.restoring?.catch(() => undefined);
  }

  /** Connect (or reuse the initialised session). Waits for board resets in flight; concurrent callers share one connection. */
  async ensure(explicitPath?: string): Promise<AppSession> {
    for (;;) {
      await this.waitForResets();
      const session = await this.exclusive(async () => {
        if (this.resetting > 0) return null; // a reset started meanwhile: wait for it, then try again
        if (this.session.ready && (!explicitPath || explicitPath === this.session.path)) return this.session;
        const { path } = await this.deps.selectPort(explicitPath);
        await this.session.connect(path, { helloTimeoutMs: this.deps.helloTimeoutMs });
        return this.session;
      });
      if (session) return session;
    }
  }

  /** A connected Papilio OS app, or an error that says what is running instead. */
  async ensureApp(explicitPath?: string): Promise<AppSession> {
    const session = await this.ensure(explicitPath);
    if (session.firmware === "not-papilio-os") {
      throw new Error(
        "The board is not running a Papilio OS app (no machine-mode reply). It may be in the resident loader or running FPGA-Companion; use the flash tools, or the wifi_log and board_osd tools for Companion."
      );
    }
    if (!session.protocolSupported) throw new Error(session.lastError ?? "The app's machine protocol is not supported by this Loader.");
    return session;
  }

  /** Explicit disconnect: also cancels a reconnect that is waiting for the board to come back. */
  async disconnect(): Promise<void> {
    this.generation++;
    this.savedPath = null;
    await this.restoring?.catch(() => undefined);
    await this.exclusive(() => this.session.disconnect());
  }

  /**
   * Call before anything that resets or re-enters firmware. Closes the port and returns a function that
   * reconnects to the same board afterwards (best effort, never throws; calling it twice does nothing).
   * While any reset is in flight, connecting waits; the last one to finish restores the session once.
   */
  async suspendForReset(): Promise<() => Promise<void>> {
    this.resetting++;
    try {
      await this.restoring?.catch(() => undefined);
      await this.exclusive(async () => {
        if (this.session.connected) {
          this.savedPath ??= this.session.path;
          await this.session.disconnect();
        }
      });
    } catch (error) {
      this.finishReset();
      throw error;
    }
    let done = false;
    return async () => {
      if (done) return;
      done = true;
      this.resetting--;
      if (this.resetting > 0) return;
      const path = this.savedPath;
      if (!path) {
        this.finishReset(true);
        return;
      }
      const generation = this.generation;
      const run = this.exclusive(async () => {
        try {
          const found = this.deps.findSameBoard ? await this.deps.findSameBoard(path) : { path };
          if (generation !== this.generation || this.resetting > 0) return;
          this.savedPath = null;
          await this.session.connect(found.path, { helloTimeoutMs: this.deps.helloTimeoutMs ?? 6000 });
        } catch (error) {
          if (generation === this.generation && this.resetting === 0) this.savedPath = null;
          this.session.lastError = `could not reconnect after the board reset: ${error instanceof Error ? error.message : String(error)}`;
          this.emit("changed");
        }
      });
      this.restoring = run;
      try {
        await run;
      } finally {
        if (this.restoring === run) this.restoring = null;
        this.finishReset(true);
      }
    };
  }

  private finishReset(alreadyCounted = false): void {
    if (!alreadyCounted) this.resetting--;
    if (this.resetting === 0) this.resetWaiters.splice(0).forEach((resolve) => resolve());
  }
}
