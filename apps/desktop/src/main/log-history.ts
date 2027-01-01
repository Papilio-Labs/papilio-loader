// log-history.ts — bounded, sequence-numbered line history shared by the WiFi log (UDP from
// FPGA-Companion) and the USB log of a running Papilio OS app. Read, follow and wait the same way
// for both: `since_seq`, grep, source filter, wait-for-pattern. Moved out of wifi-log.ts unchanged.

export const DEFAULT_HISTORY_LINES = 5000;

// A line split across two datagrams is joined if its tail arrives within this
// window; after that the head is stored as a line of its own.
const PARTIAL_LINE_FLUSH_MS = 250;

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

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}


export class LogHistory {
  private readonly history: WifiLogEntry[] = [];
  private lastSeq = 0;
  private readonly partials = new Map<string, { text: string; timer: NodeJS.Timeout }>();
  private readonly sources = new Map<string, WifiLogSourceInfo>();
  private readonly entryListeners = new Set<(entry: WifiLogEntry) => void>();

  constructor(private readonly historyLimit = DEFAULT_HISTORY_LINES) {}

  record(source: string, raw: string): void {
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

  push(source: string, rawLine: string): void {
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

  get bufferedLines(): number {
    return this.history.length;
  }

  get firstSeq(): number | null {
    return this.history[0]?.seq ?? null;
  }

  sourceList(): WifiLogSourceInfo[] {
    return [...this.sources.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  }
}
