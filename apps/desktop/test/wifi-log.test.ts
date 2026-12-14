import { afterEach, expect, it, vi } from "vitest";
import { createSocket, type Socket } from "node:dgram";
import { WifiLogManager, type WifiLogStatus } from "../src/main/wifi-log";

const cleanup: Array<() => void> = [];
afterEach(() => { for (const fn of cleanup.splice(0)) fn(); });

async function subscribe(manager: WifiLogManager, onLine = vi.fn()) {
  let connected!: (status: WifiLogStatus) => void;
  const ready = new Promise<WifiLogStatus>((resolve) => { connected = resolve; });
  const stop = manager.subscribe(onLine, connected);
  cleanup.push(stop);
  const status = await ready;
  expect(status.type).toBe("connected");
  return { stop, onLine, port: Number(status.message.split(" ").at(-1)) };
}

it("shares one UDP listener and unsubscribes individual windows", async () => {
  const manager = new WifiLogManager(0);
  const first = await subscribe(manager);
  const second = await subscribe(manager);
  expect(second.port).toBe(first.port);
  const sender = createSocket("udp4");
  cleanup.push(() => sender.close());
  sender.send(Buffer.from("first\n"), first.port, "127.0.0.1");
  await vi.waitFor(() => {
    expect(first.onLine).toHaveBeenCalledWith("first\n");
    expect(second.onLine).toHaveBeenCalledWith("first\n");
  });
  first.stop();
  first.onLine.mockClear();
  sender.send(Buffer.from("second\n"), second.port, "127.0.0.1");
  await vi.waitFor(() => expect(second.onLine).toHaveBeenCalledWith("second\n"));
  expect(first.onLine).not.toHaveBeenCalled();
});

it("frees the UDP port when the last window stops and can reconnect", async () => {
  const manager = new WifiLogManager(0);
  const first = await subscribe(manager);
  first.stop();
  const probe = createSocket("udp4");
  cleanup.push(() => probe.close());
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.bind(first.port, "127.0.0.1", resolve);
  });
  const second = await subscribe(manager);
  expect(second.port).toBeGreaterThan(0);
});

it("reports bind failures to the UI and recovers after reconnect", async () => {
  const occupied: Socket = createSocket("udp4");
  await new Promise<void>((resolve) => occupied.bind(0, "0.0.0.0", resolve));
  const manager = new WifiLogManager(occupied.address().port);
  const statuses = vi.fn();
  const stop = manager.subscribe(vi.fn(), statuses);
  cleanup.push(stop);
  await vi.waitFor(() => expect(statuses).toHaveBeenCalledWith(expect.objectContaining({ type: "error" })));
  stop();
  await new Promise<void>((resolve) => occupied.close(resolve));
  await subscribe(manager);
});

async function sendUdp(port: number, ...payloads: string[]) {
  const sender = createSocket("udp4");
  cleanup.push(() => sender.close());
  for (const payload of payloads) {
    await new Promise<void>((resolve, reject) =>
      sender.send(Buffer.from(payload), port, "127.0.0.1", (err) => (err ? reject(err) : resolve()))
    );
  }
}

async function capturing(manager: WifiLogManager) {
  const status = await manager.startCapture();
  cleanup.push(() => manager.stopCapture());
  expect(status.type).toBe("connected");
  return manager.state().port!;
}

it("keeps a history with sender IP, strips ANSI codes and joins split lines", async () => {
  const manager = new WifiLogManager(0);
  const port = await capturing(manager);
  await sendUdp(port, "\x1b[1;33mMNU: drawing 'Main'\x1b[0m\r\nMNU: row 0: ", "MENU 'Drives' [selected]\r\n");
  await vi.waitFor(() => expect(manager.state().bufferedLines).toBe(2));
  const { lines } = manager.read();
  expect(lines.map((line) => line.text)).toEqual(["MNU: drawing 'Main'", "MNU: row 0: MENU 'Drives' [selected]"]);
  expect(lines[0].source).toBe("127.0.0.1");
  expect(manager.state().sources).toEqual([expect.objectContaining({ ip: "127.0.0.1", lines: 2 })]);
});

it("stores an unterminated line after a short delay", async () => {
  const manager = new WifiLogManager(0);
  const port = await capturing(manager);
  await sendUdp(port, "no newline yet");
  await vi.waitFor(() => expect(manager.read().lines.map((line) => line.text)).toEqual(["no newline yet"]));
});

it("pages with since_seq, filters with grep and reports lines lost to the ring buffer", async () => {
  const manager = new WifiLogManager(0, 5);
  const port = await capturing(manager);
  await sendUdp(port, "a1\nb2\na3\nb4\na5\nb6\na7\n");
  await vi.waitFor(() => expect(manager.latestSeq).toBe(7));
  expect(manager.read().lines.map((line) => line.text)).toEqual(["a3", "b4", "a5", "b6", "a7"]);
  const first = manager.read({ sinceSeq: 0, limit: 2 });
  expect(first.missedLines).toBe(2);
  expect(first.lines.map((line) => line.text)).toEqual(["a3", "b4"]);
  expect(first.more).toBe(true);
  const second = manager.read({ sinceSeq: first.nextSeq, limit: 10 });
  expect(second.lines.map((line) => line.text)).toEqual(["a5", "b6", "a7"]);
  expect(second.more).toBe(false);
  expect(second.nextSeq).toBe(7);
  expect(manager.read({ sinceSeq: 7 }).lines).toEqual([]);
  expect(manager.read({ grep: /^a/ }).lines.map((line) => line.text)).toEqual(["a3", "a5", "a7"]);
});

it("waits for a matching line and times out when none arrives", async () => {
  const manager = new WifiLogManager(0);
  const port = await capturing(manager);
  expect(await manager.waitFor({ pattern: /never/, timeoutMs: 50 })).toBeNull();
  const waiting = manager.waitFor({ pattern: /PAPILIO_APP/, timeoutMs: 5000 });
  await sendUdp(port, "boot\nPAPILIO_APP name=fpga_companion\n");
  const match = await waiting;
  expect(match?.text).toBe("PAPILIO_APP name=fpga_companion");
  // A line already in the history after since_seq matches immediately.
  expect((await manager.waitFor({ pattern: /boot/, timeoutMs: 10, sinceSeq: 0 }))?.text).toBe("boot");
});

it("keeps the socket bound for capture after the last window unsubscribes", async () => {
  const manager = new WifiLogManager(0);
  const port = await capturing(manager);
  const window = await subscribe(manager);
  expect(window.port).toBe(port);
  window.stop();
  await sendUdp(port, "still here\n");
  await vi.waitFor(() => expect(manager.read().lines.map((line) => line.text)).toEqual(["still here"]));
  expect(manager.stopCapture()).toBe(true);
  expect(manager.state().listening).toBe(false);
});
