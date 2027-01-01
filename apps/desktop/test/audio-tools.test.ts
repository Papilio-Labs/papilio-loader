import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { AppSessionManager, type AppTransport, type AppTransportFactory } from "../src/main/app-session.js";
import { analyseCapture, decodeSamples, dominantFrequency, encodeWav, fft, PAGE_SAMPLES } from "../src/main/audio-tools.js";
import { createServer } from "../src/main/mcp-server.js";
import { WifiLogManager } from "../src/main/wifi-log.js";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

function sine(hz: number, amplitude: number, n: number, offset = 0): Int16Array {
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(offset + amplitude * Math.sin((2 * Math.PI * hz * i) / 48000));
  return out;
}

describe("capture analysis", () => {
  it("FFT finds a tone in a known spectrum", () => {
    const re = new Float64Array(8);
    const im = new Float64Array(8);
    for (let i = 0; i < 8; i++) re[i] = Math.cos((2 * Math.PI * 2 * i) / 8);
    fft(re, im);
    expect(re[2]).toBeCloseTo(4, 6);
    expect(re[6]).toBeCloseTo(4, 6);
    expect(Math.abs(re[1])).toBeLessThan(1e-9);
  });

  it("measures the pitch of a 440 Hz sine within a few Hz, for several lengths", () => {
    for (const n of [4096, 1024, 600]) {
      const found = dominantFrequency(sine(440, 12000, n));
      expect(found).not.toBeNull();
      expect(Math.abs(found!.hz - 440)).toBeLessThan(6);
    }
    expect(Math.abs(dominantFrequency(sine(1000, 5000, 4096))!.hz - 1000)).toBeLessThan(3);
    expect(Math.abs(dominantFrequency(sine(2093, 5000, 2048))!.hz - 2093)).toBeLessThan(10);
  });

  it("ignores a DC offset (the unipolar YM2149 and POKEY)", () => {
    const found = dominantFrequency(sine(444, 9000, 4096, -20000));
    expect(Math.abs(found!.hz - 444)).toBeLessThan(5);
    const stats = analyseCapture(sine(444, 9000, 4096, -20000), true);
    expect(Math.abs(stats.mean + 20000)).toBeLessThan(30);
    expect(stats.rms).toBeGreaterThan(6300);          // 9000 / sqrt(2) = 6364
    expect(stats.rms).toBeLessThan(6420);
    expect(stats.rms_with_dc).toBeGreaterThan(20000);
  });

  it("reports peak, rms and a flat signal as silent", () => {
    const stats = analyseCapture(sine(440, 10000, 4096));
    expect(stats.peak).toBeGreaterThan(9990);
    expect(stats.peak).toBeLessThanOrEqual(10000);
    expect(stats.rms).toBeGreaterThan(7040);
    expect(stats.rms).toBeLessThan(7100);
    expect(stats.clipping_count).toBe(0);
    expect(stats.silent).toBe(false);
    expect(stats.duration_ms).toBeCloseTo(85.33, 1);
    const flat = analyseCapture(new Int16Array(4096).fill(0));
    expect(flat.silent).toBe(true);
    expect(flat.dominant_frequency_hz).toBeNull();
    expect(flat.rms).toBe(0);
  });

  it("counts clipped samples, both ends for the mix and only the top for the unipolar chips", () => {
    const loud = Int16Array.from(Array.from({ length: 4096 }, (_, i) => Math.max(-32768, Math.min(32767, Math.round(40000 * Math.sin((2 * Math.PI * 440 * i) / 48000))))));
    const clipped = analyseCapture(loud);
    expect(clipped.clipping_count).toBeGreaterThan(500);
    const silentYm = analyseCapture(new Int16Array(1024).fill(-32768), true);
    expect(silentYm.clipping_count).toBe(0);
    const silentMix = analyseCapture(new Int16Array(1024).fill(-32768), false);
    expect(silentMix.clipping_count).toBe(1024);
    expect(analyseCapture(new Int16Array([32767, 32767, 0, -32768])).clipping_count).toBe(3);
  });

  it("decodes base64 samples and writes a 16-bit mono 48 kHz WAV", () => {
    const original = Int16Array.from([0, 1, -1, 32767, -32768, 1234]);
    const bytes = Buffer.alloc(original.length * 2);
    original.forEach((v, i) => bytes.writeInt16LE(v, i * 2));
    expect(Array.from(decodeSamples(bytes.toString("base64")))).toEqual(Array.from(original));
    const wav = encodeWav(original);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wav.readUInt32LE(24)).toBe(48000);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(40)).toBe(original.length * 2);
    expect(wav.length).toBe(44 + original.length * 2);
    expect(wav.readInt16LE(44 + 8)).toBe(-32768);
  });
});

// A fake Papilio OS app with the audio capture commands (papilio_wishbone_audio 0.3.0).
function fakeAudioDevice(options: { withAudio?: boolean; stuckArmed?: boolean; signal?: Int16Array; maxReply?: number } = {}) {
  const withAudio = options.withAudio ?? true;
  const signal = options.signal ?? sine(440, 12000, 4096);
  const maxReply = options.maxReply ?? 1200;
  const commands = [
    { module: "sys", command: "info", help: "Firmware info", readOnly: true, args: [] },
    ...(withAudio
      ? [
          { module: "audio", command: "capture", help: "Record and print", readOnly: false, args: [{ name: "source", type: "string", required: false, help: "" }] },
          { module: "audio", command: "caparm", help: "Arm", readOnly: false, args: [{ name: "source", type: "string", required: false, help: "" }, { name: "length", type: "int", required: false, help: "" }, { name: "threshold", type: "int", required: false, help: "" }] },
          { module: "audio", command: "capstatus", help: "Status", readOnly: true, args: [] },
          { module: "audio", command: "capread", help: "Read", readOnly: true, args: [{ name: "offset", type: "int", required: true, help: "" }, { name: "count", type: "int", required: true, help: "" }] },
        ]
      : []),
  ];
  const calls: string[] = [];
  let state: "idle" | "armed" | "done" = "idle";
  let length = 4096;
  let pollsAfterArm = 0;
  let emit: (text: string) => void = () => undefined;
  const reply = (obj: unknown) => emit(`@papilio ${JSON.stringify(obj)}\n`);
  const handle = (line: string) => {
    if (!line.startsWith("@papilio ")) return;
    const req = JSON.parse(line.slice(9));
    if (req.op === "hello") return reply({ id: req.id, ok: true, protocol: 1, os: "0.4.0", build: "t", readOnly: false, commands: commands.length, paused: false, breakpoints: false, uptimeMs: 1 });
    if (req.op === "list") return reply({ id: req.id, ok: true, commands });
    if (req.op === "call") {
      const text: string = req.line ?? [req.module, req.command, ...(req.args ?? [])].join(" ").trim();
      calls.push(text);
      const [m, c, ...a] = text.split(/\s+/);
      const cmd = commands.find((x) => x.module === m && x.command === c);
      if (!cmd) return reply({ id: req.id, ok: false, status: "unknown", output: "" });
      const ok = (output: string) => {
        const truncated = output.length > maxReply;
        reply({ id: req.id, ok: true, status: "ok", output: truncated ? output.slice(0, maxReply) : output, ...(truncated ? { truncated: true } : {}) });
      };
      if (c === "caparm") {
        length = Number(a[1] ?? 4096);
        state = "armed";
        pollsAfterArm = 0;
        return ok(`CAPARM source=${a[0] ?? "mix"} samples=${length} trigger=${a[2] === undefined ? "now" : "threshold"}\n`);
      }
      if (c === "capstatus") {
        if (state === "armed" && !options.stuckArmed && ++pollsAfterArm >= 2) state = "done";
        return ok(`CAPSTATUS state=${state} source=mix samples=${length} clip=0 peak=${state === "done" ? 12000 : -1} avg=7600\n`);
      }
      if (c === "capread") {
        const offset = Number(a[0]);
        const count = Number(a[1]);
        const bytes = Buffer.alloc(count * 2);
        for (let i = 0; i < count; i++) bytes.writeInt16LE(signal[(offset + i) % signal.length], i * 2);
        return ok(`CAPDATA ${offset} ${count} ${bytes.toString("base64")}\n`);
      }
      return ok("done\n");
    }
    reply({ id: req.id, ok: false, status: "bad_request" });
  };
  const factory: AppTransportFactory = async () => {
    const transport: AppTransport = {
      write: async (text) => { for (const line of text.split("\n")) if (line) setImmediate(() => handle(line)); },
      close: async () => undefined,
      onData: (cb) => { emit = cb; },
      onClose: () => undefined,
    };
    return transport;
  };
  return { factory, calls };
}

async function connect(device: ReturnType<typeof fakeAudioDevice>) {
  const manager = new AppSessionManager({
    selectPort: async (explicit) => ({ path: explicit ?? "COM-TEST" }),
    findSameBoard: async (p) => ({ path: p }),
    factory: device.factory,
    helloTimeoutMs: 300,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer({ appDataRoot: "unused-test-data", wifiLog: new WifiLogManager(0), appSessions: manager });
  const client = new Client({ name: "audio-tools-test", version: "1.0.0" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  cleanup.push(async () => { await manager.disconnect(); await client.close(); await server.close(); });
  return client;
}

type CallResult = Awaited<ReturnType<Client["callTool"]>>;
const body = (result: CallResult) => (result.content as Array<{ text: string }>)[0].text;
const json = (result: CallResult) => JSON.parse(body(result));

describe("audio_capture tool", () => {
  it("arms, waits, reads in pages and returns the analysis; the generated audio capture tool keeps another name", async () => {
    const device = fakeAudioDevice();
    const client = await connect(device);
    expect((await client.listTools()).tools.some((t) => t.name === "audio_capture")).toBe(true);
    const result = json(await client.callTool({ name: "audio_capture", arguments: { source: "sid" } }));
    expect(result.success).toBe(true);
    expect(result.source).toBe("sid");
    expect(result.samples).toBe(4096);
    expect(result.sample_rate).toBe(48000);
    expect(Math.abs(result.dominant_frequency_hz - 440)).toBeLessThan(5);
    expect(result.peak).toBeGreaterThan(11900);
    expect(result.rms).toBeGreaterThan(8400);          // 12000 / sqrt(2) = 8485
    expect(result.rms).toBeLessThan(8560);
    expect(result.clipping_count).toBe(0);
    expect(result.silent).toBe(false);
    expect(result.gateware).toEqual({ peak: 12000, average: 7600, clip: false });
    expect(result.trigger).toBe("immediate");
    // 11 pages of at most 400 samples, in order, and one arm
    const reads = device.calls.filter((c) => c.startsWith("audio capread"));
    expect(reads.length).toBe(Math.ceil(4096 / PAGE_SAMPLES));
    expect(reads[0]).toBe("audio capread 0 400");
    expect(reads[reads.length - 1]).toBe("audio capread 4000 96");
    expect(device.calls.filter((c) => c.startsWith("audio caparm"))).toEqual(["audio caparm sid 4096"]);
    await client.listTools();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("audio_capture_cmd");
    expect(names).toContain("audio_caparm");
  });

  it("passes a threshold and a length, writes a WAV file and can return the first samples", async () => {
    const device = fakeAudioDevice();
    const client = await connect(device);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audio-capture-test-"));
    cleanup.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const wavPath = path.join(dir, "sub", "capture.wav");
    const result = json(await client.callTool({ name: "audio_capture", arguments: { source: "ym", samples: 1000, threshold: -500, wav_path: wavPath, include_samples: 4 } }));
    expect(result.success).toBe(true);
    expect(result.samples).toBe(1000);
    expect(result.trigger).toBe("threshold -500");
    expect(result.first_samples).toHaveLength(4);
    expect(device.calls).toContain("audio caparm ym 1000 -500");
    const wav = fs.readFileSync(wavPath);
    expect(wav.length).toBe(44 + 2000);
    expect(wav.readUInt32LE(24)).toBe(48000);
    expect(result.wav_path).toBe(path.resolve(wavPath));
  });

  it("tells the caller when the firmware has no audio capture commands", async () => {
    const client = await connect(fakeAudioDevice({ withAudio: false }));
    const result = await client.callTool({ name: "audio_capture", arguments: {} });
    expect(result.isError).toBe(true);
    expect(body(result)).toMatch(/papilio_wishbone_audio 0\.3\.0/);
  });

  it("times out with a hint when a threshold capture never starts", async () => {
    const client = await connect(fakeAudioDevice({ stuckArmed: true }));
    const result = await client.callTool({ name: "audio_capture", arguments: { threshold: 20000, timeout_seconds: 0.3 } });
    expect(result.isError).toBe(true);
    const parsed = json(result);
    expect(parsed.error).toMatch(/did not finish/);
    expect(parsed.state).toBe("armed");
    expect(parsed.hint).toMatch(/threshold/);
  });

  it("rejects values outside the limits", async () => {
    const client = await connect(fakeAudioDevice());
    const bad = await client.callTool({ name: "audio_capture", arguments: { samples: 5000 } }).catch((error) => error);
    expect(bad instanceof Error || (bad as CallResult).isError).toBeTruthy();
    const badSource = await client.callTool({ name: "audio_capture", arguments: { source: "tape" } }).catch((error) => error);
    expect(badSource instanceof Error || (badSource as CallResult).isError).toBeTruthy();
  });
});
