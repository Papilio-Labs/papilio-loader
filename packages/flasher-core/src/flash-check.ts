// flash-check.ts — read the system ROM slots back from the Retrocade's SPI
// flash (through the resident loader's GET /fpga-flash-read) and say, slot by
// slot, what is installed, what is empty and what is wrong. Used by the Board
// Recovery page's "Check what's on the board" button. Read-only: nothing here
// writes to the board.
import { OTA_PORT } from "./ota.js";
import { identifyRom } from "./rom-detect.js";
import { SYSTEM_ROM_SLOTS, findSlot, type RomSlot, type RomWrite } from "./system-roms.js";

/** An HTTP error from the loader, keeping the status so callers can tell a refused address (400) apart. */
export class FlashReadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "FlashReadError";
  }
}

export interface FlashReadOptions {
  port?: number;
  /** Reuse the SPI bridge a previous request left in FPGA SRAM (skips the bridge load and its 1.5 s settle). */
  bridgeCurrent?: boolean;
  /** false leaves the bridge running afterwards (reset=0); the default cold-boots the FPGA from flash. */
  reset?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** GET /fpga-flash-read?addr=0x…&len=0x… on the resident loader (v0.1.4+; v0.1.5 reads from 0x100000, v0.1.4 from 0x200000). */
export async function readFlashOta(ip: string, addr: number, len: number, options: FlashReadOptions = {}): Promise<Uint8Array> {
  const params = [`addr=0x${addr.toString(16)}`, `len=0x${len.toString(16)}`];
  if (options.bridgeCurrent) params.push("bridge=current");
  if (options.reset === false) params.push("reset=0");
  const url = `http://${ip}:${options.port ?? OTA_PORT}/fpga-flash-read?${params.join("&")}`;
  const doFetch = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 120000);
  try {
    const res = await doFetch(url, { signal: controller.signal });
    if (!res.ok) {
      let body = "";
      try { body = (await res.text()).trim(); } catch { /* keep the status alone */ }
      throw new FlashReadError(`HTTP ${res.status}: ${body || res.statusText}`, res.status);
    }
    const data = new Uint8Array(await res.arrayBuffer());
    if (data.length !== len) throw new FlashReadError(`Short read at 0x${addr.toString(16)}: got ${data.length} of ${len} bytes.`, 0);
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

/** Bytes a slot can occupy: its largest accepted size, stretched to cover any copies. */
export function slotSpan(slot: RomSlot): number {
  let end = slot.addr + Math.max(...slot.sizes);
  for (const [size, addrs] of Object.entries(slot.copies ?? {})) {
    for (const a of addrs) end = Math.max(end, a + Number(size));
  }
  return end - slot.addr;
}

export interface RomReadRegion { addr: number; len: number; slots: RomSlot[] }

/** Merge slot spans that touch or sit within maxGap bytes of each other into as few reads as possible. */
export function flashRegions(slots: RomSlot[] = SYSTEM_ROM_SLOTS, maxGap = 0x10000): RomReadRegion[] {
  const sorted = [...slots].sort((a, b) => a.addr - b.addr);
  const regions: RomReadRegion[] = [];
  for (const slot of sorted) {
    const end = slot.addr + slotSpan(slot);
    const last = regions[regions.length - 1];
    if (last && slot.addr <= last.addr + last.len + maxGap) {
      last.len = Math.max(last.len, end - last.addr);
      last.slots.push(slot);
    } else {
      regions.push({ addr: slot.addr, len: end - slot.addr, slots: [slot] });
    }
  }
  return regions;
}

export type SlotStatus = "installed" | "empty" | "wrong" | "damaged" | "present" | "unreadable";

export interface SlotState {
  slot: RomSlot;
  status: SlotStatus;
  /** What was found, in words, e.g. "Kickstart 3.1 (40.63)". */
  detail: string;
}

export interface FlashCheck {
  slots: SlotState[];
  /** Bytes read from flash at addr..addr+len, or null if that range was not read. */
  bytesAt(addr: number, len: number): Uint8Array | null;
}

function allErased(data: Uint8Array): boolean {
  for (let i = 0; i < data.length; i++) if (data[i] !== 0xff) return false;
  return true;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Decide what a slot holds from the bytes read at its address (span bytes, see slotSpan). */
export function classifySlot(slot: RomSlot, span: Uint8Array): SlotState {
  const first = span.subarray(0, Math.min(...slot.sizes));
  if (allErased(span)) return { slot, status: "empty", detail: "Empty" };
  if (allErased(first)) return { slot, status: "damaged", detail: "The start of the slot is blank but later bytes are not: not a usable ROM." };

  let other: string | null = null;
  for (const size of [...slot.sizes].sort((a, b) => b - a)) {
    if (size > span.length) continue;
    const data = span.subarray(0, size);
    // A slot that holds two copies of a small ROM: if the second one is blank, the pair still
    // passes the Kickstart checksum as one big ROM (0xFFFFFFFF words don't change the sum).
    const small = Object.keys(slot.copies ?? {}).map(Number).find((s) => s < size);
    if (small !== undefined && allErased(data.subarray(small))) continue;
    const id = identifyRom("", data);
    if (!id) continue;
    if (id.slotIds.includes(slot.id)) {
      const missingCopy = (slot.copies?.[size] ?? []).find((a) => {
        const off = a - slot.addr;
        return off + size > span.length || !sameBytes(span.subarray(off, off + size), data);
      });
      if (missingCopy !== undefined) {
        return { slot, status: "damaged", detail: `${id.label}, but the second copy at 0x${missingCopy.toString(16).toUpperCase()} doesn't match.` };
      }
      return { slot, status: "installed", detail: id.label };
    }
    if (!other) {
      const where = id.slotIds.map((s) => findSlot(s)?.label).filter(Boolean);
      other = where.length ? `${id.label}, which belongs in the ${where.join(" or ")} slot` : `${id.label} (${id.note ?? "no slot for it"})`;
    }
  }
  if (other) return { slot, status: "wrong", detail: other };
  if (slot.check === "none" && !/^tos-/.test(slot.id)) {
    // The 1541 DOS ROMs carry no header, so they can only be named by comparing with a file.
    return { slot, status: "present", detail: "Something is installed. These ROMs have no header to read; choose your BIOS folder to compare." };
  }
  return { slot, status: "damaged", detail: "Not empty, but not a ROM for this slot (damaged, half-written or other data)." };
}

export type FlashReader = (addr: number, len: number, opts: { bridgeCurrent: boolean }) => Promise<Uint8Array>;

/**
 * Read every system ROM slot and classify it. Reads touching slots together,
 * loading the SPI bridge once; a region the loader refuses (HTTP 400, e.g. an
 * older loader below 0x200000) is retried slot by slot so the rest still gets
 * checked. Other failures are retried once, then thrown.
 */
export async function checkFlashSlots(read: FlashReader, slots: RomSlot[] = SYSTEM_ROM_SLOTS,
  onProgress?: (done: number, total: number) => void): Promise<FlashCheck> {
  const chunks: { addr: number; data: Uint8Array }[] = [];
  const refused = new Map<string, string>();
  let bridgeLoaded = false;
  const regions = flashRegions(slots);
  const total = regions.reduce((n, r) => n + r.len, 0);
  let done = 0;

  const attempt = async (addr: number, len: number): Promise<Uint8Array> => {
    try {
      return await read(addr, len, { bridgeCurrent: bridgeLoaded });
    } catch (err) {
      if (err instanceof FlashReadError && err.status === 400) throw err;
      return await read(addr, len, { bridgeCurrent: bridgeLoaded });
    }
  };

  for (const region of regions) {
    try {
      chunks.push({ addr: region.addr, data: await attempt(region.addr, region.len) });
      bridgeLoaded = true;
    } catch (err) {
      if (!(err instanceof FlashReadError && err.status === 400)) throw err;
      for (const slot of region.slots) {
        try {
          chunks.push({ addr: slot.addr, data: await attempt(slot.addr, slotSpan(slot)) });
          bridgeLoaded = true;
        } catch (e) {
          if (!(e instanceof FlashReadError && e.status === 400)) throw e;
          refused.set(slot.id, e.message);
        }
      }
    }
    done += region.len;
    onProgress?.(done, total);
  }

  const bytesAt = (addr: number, len: number): Uint8Array | null => {
    const c = chunks.find((k) => addr >= k.addr && addr + len <= k.addr + k.data.length);
    return c ? c.data.subarray(addr - c.addr, addr - c.addr + len) : null;
  };

  const states = [...slots].map((slot): SlotState => {
    const span = bytesAt(slot.addr, slotSpan(slot));
    if (!span) {
      const why = refused.get(slot.id) ?? "";
      const old = slot.addr < 0x200000 ? " This address needs Papilio ESP Bootloader v0.1.5 or newer." : "";
      return { slot, status: "unreadable", detail: `The board refused to read this slot.${old}${why ? ` (${why})` : ""}` };
    }
    return classifySlot(slot, span);
  });
  return { slots: states, bytesAt };
}

/** True when every write of a planned install is already byte-for-byte in flash. */
export function writesAlreadyInFlash(writes: RomWrite[], check: FlashCheck): boolean {
  return writes.length > 0 && writes.every((w) => {
    const got = check.bytesAt(w.addr, w.data.length);
    return !!got && sameBytes(got, w.data);
  });
}

/** Slots that need a ROM: empty, wrong or damaged. */
export function missingSlots(check: FlashCheck): SlotState[] {
  return check.slots.filter((s) => s.status === "empty" || s.status === "wrong" || s.status === "damaged");
}
