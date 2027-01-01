import { describe, expect, it, vi } from "vitest";

vi.mock("@papilio-loader/flasher-core", () => ({
  SerialLineReader: class {},
  watchProvisioningLine: (line, { onIp }) => {
    const m = line.match(/WiFi connected - IP:\s*(\d{1,3}(?:\.\d{1,3}){3})/);
    if (m) onIp(m[1]);
  },
}));

import { canFindIpOverUsb, findBoardIpOverUsb } from "../../../packages/loader-ui/src/find-ip.js";

const readers = [];
class FakeReader {
  constructor(port) { this.port = port; this.isRunning = false; readers.push(this); }
  onLine(cb) { this.line = cb; }
  onDisconnect(cb) { this.disc = cb; }
  async start() { if (this.port.bad) throw new Error("open failed"); this.isRunning = true; }
  async stop() { this.isRunning = false; }
}
const makePort = (id) => ({ id, readable: true, async close() { this.closed = true; this.readable = false; } });
function fakeSerial(requestPort = async () => makePort(1)) {
  const listeners = {};
  return { listeners, requestPort, addEventListener(e, cb) { listeners[e] = cb; }, removeEventListener(e) { delete listeners[e]; } };
}
const tick = () => new Promise((r) => setTimeout(r, 10));

describe("findBoardIpOverUsb", () => {
  it("needs Web Serial", () => {
    expect(canFindIpOverUsb(undefined)).toBe(false);
    expect(canFindIpOverUsb(fakeSerial())).toBe(true);
  });

  it("keeps listening across the USB drop a RESET causes, then closes the port", async () => {
    const serial = fakeSerial();
    const onListening = vi.fn();
    const found = findBoardIpOverUsb({ serial, Reader: FakeReader, onListening });
    await tick();
    expect(onListening).toHaveBeenCalledOnce();
    const first = readers.at(-1);
    first.line("boot noise");
    first.isRunning = false;
    first.disc();
    const second = makePort(2);
    serial.listeners.connect({ target: second });
    await tick();
    readers.at(-1).line("I (1234) wifi_log: WiFi connected - IP: 192.168.1.77");
    await expect(found).resolves.toBe("192.168.1.77");
    expect(second.closed).toBe(true);
    expect(serial.listeners.connect).toBeUndefined();
  });

  it("gives up when no IP comes", async () => {
    await expect(findBoardIpOverUsb({ serial: fakeSerial(), Reader: FakeReader, timeoutMs: 30 })).rejects.toThrow(/didn't report an IP/);
  });

  it("passes on a cancelled port picker", async () => {
    const serial = fakeSerial(async () => { const e = new Error("No port selected"); e.name = "NotFoundError"; throw e; });
    await expect(findBoardIpOverUsb({ serial, Reader: FakeReader })).rejects.toMatchObject({ name: "NotFoundError" });
  });

  it("fails when the port won't open", async () => {
    const serial = fakeSerial(async () => ({ bad: true }));
    await expect(findBoardIpOverUsb({ serial, Reader: FakeReader, timeoutMs: 5000 })).rejects.toThrow(/open failed/);
  });
});
