import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { classifyFfmpegFailure, FfmpegBusyError, FfmpegMissingError, parseDshowDevices } from "../src/main/ffmpeg-capture.js";
import { createServer } from "../src/main/mcp-server.js";
import { ObsError } from "../src/main/obs-ws.js";
import { cropImage, decodePng, encodePng, isFlat, scaleDown, type RawImage } from "../src/main/png-image.js";
import { WifiLogManager } from "../src/main/wifi-log.js";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });

function picture(width: number, height: number, flat?: [number, number, number]): RawImage {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 4;
    const [r, g, b] = flat ?? [x % 256, y % 256, (x + y) % 256];
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255;
  }
  return { width, height, data };
}
const pngUri = (img: RawImage) => "data:image/png;base64," + encodePng(img).toString("base64");

async function setup(options: { obs?: any; ffmpeg?: any; env?: NodeJS.ProcessEnv } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "capture-test-"));
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const server = createServer({ appDataRoot: dir, wifiLog: new WifiLogManager(0), capture: { env: {}, ...options } });
  const client = new Client({ name: "t", version: "1" });
  await server.connect(st); await client.connect(ct);
  cleanup.push(async () => { await client.close(); await server.close(); await rm(dir, { recursive: true, force: true }); });
  return { client, dir };
}
const body = (r: any) => r.content.find((c: any) => c.type === "text").text as string;
const image = (r: any) => r.content.find((c: any) => c.type === "image");

describe("png helpers", () => {
  it("round-trips, crops, scales and spots a flat frame", () => {
    const img = picture(40, 20);
    const back = decodePng(encodePng(img));
    expect(back.width).toBe(40);
    expect(Array.from(back.data.slice(0, 16))).toEqual(Array.from(img.data.slice(0, 16)));
    const c = cropImage(img, { x: 10, y: 5, width: 8, height: 4 });
    expect([c.width, c.height]).toEqual([8, 4]);
    expect(c.data[0]).toBe(10);
    expect(scaleDown(img, 20).width).toBe(20);
    expect(isFlat(img)).toBe(false);
    expect(isFlat(picture(8, 8, [0, 0, 0]))).toBe(true);
  });
  it("reads RGB and filtered PNGs", () => {
    // 2x2 RGB image, filter 1 (sub) on row 1
    const { deflateSync } = require("node:zlib");
    const raw = Buffer.from([0, 255, 0, 0, 0, 255, 0, 1, 10, 20, 30, 5, 5, 5]);
    const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; };
    const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const body = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(body)); return Buffer.concat([l, body, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
    const img = decodePng(png);
    expect(Array.from(img.data.slice(0, 8))).toEqual([255, 0, 0, 255, 0, 255, 0, 255]);
    expect(Array.from(img.data.slice(8, 16))).toEqual([10, 20, 30, 255, 15, 25, 35, 255]);
  });
});

describe("capture_hdmi through OBS", () => {
  it("returns the frame as an image and asks OBS for the chosen source", async () => {
    const calls: any[] = [];
    const obs = async (settings: any, type: string, data: any) => { calls.push({ settings, type, data }); return { imageData: pngUri(picture(64, 36)) }; };
    const { client } = await setup({ obs });
    const r: any = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(r.isError).toBeFalsy();
    expect(image(r).mimeType).toBe("image/png");
    expect(decodePng(Buffer.from(image(r).data, "base64")).width).toBe(64);
    expect(body(r)).toContain("64x36");
    expect(calls[0]).toMatchObject({ type: "GetSourceScreenshot", data: { sourceName: "HDMI_source", imageFormat: "png" } });
  });

  it("says OBS is not reachable instead of returning an empty image", async () => {
    const obs = async () => { throw new ObsError("OBS or its WebSocket server is not reachable at ws://127.0.0.1:4455.", "unreachable"); };
    const { client } = await setup({ obs });
    const r: any = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(r.isError).toBe(true);
    expect(image(r)).toBeUndefined();
    expect(body(r)).toContain("not reachable");
  });

  it("notes a flat frame as no signal", async () => {
    const obs = async () => ({ imageData: pngUri(picture(32, 18, [0, 0, 0])) });
    const { client } = await setup({ obs });
    const r: any = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(image(r)).toBeDefined();
    expect(body(r)).toMatch(/no HDMI signal/);
  });

  it("applies the crop and clears it again", async () => {
    const obs = async () => ({ imageData: pngUri(picture(100, 60)) });
    const { client } = await setup({ obs });
    await client.callTool({ name: "set_capture_crop", arguments: { x: 10, y: 10, width: 40, height: 20 } });
    let r: any = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(decodePng(Buffer.from(image(r).data, "base64"))).toMatchObject({ width: 40, height: 20 });
    await client.callTool({ name: "clear_capture_crop", arguments: {} });
    r = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(decodePng(Buffer.from(image(r).data, "base64")).width).toBe(100);
  });

  it("scales wide frames down to max_width", async () => {
    const obs = async () => ({ imageData: pngUri(picture(400, 200)) });
    const { client } = await setup({ obs });
    const r: any = await client.callTool({ name: "capture_hdmi", arguments: { max_width: 200 } });
    expect(decodePng(Buffer.from(image(r).data, "base64"))).toMatchObject({ width: 200, height: 100 });
  });
});

describe("sources and settings", () => {
  it("lists OBS sources and ffmpeg devices, remembers the choice, and never shows the password", async () => {
    const obs = async (_s: any, type: string) => type === "GetInputList" ? { inputs: [{ inputName: "HDMI_source", inputKind: "dshow_input" }, { inputName: "Mic", inputKind: "wasapi_input_capture" }] } : {};
    const ffmpeg = { listDevices: async () => ["USB Video"], grabFrame: async () => Buffer.alloc(0) };
    const { client, dir } = await setup({ obs, ffmpeg });
    const listed = JSON.parse(body(await client.callTool({ name: "list_capture_sources", arguments: {} })));
    expect(listed.obs.sources.map((s: any) => s.name)).toEqual(["HDMI_source", "Mic"]);
    expect(listed.ffmpeg.devices).toEqual(["USB Video"]);
    const set = await client.callTool({ name: "set_capture_source", arguments: { obs_source: "Mic", obs_password: "s3cret-pw", obs_url: "ws://10.0.0.5:4455" } });
    expect(body(set)).not.toContain("s3cret-pw");
    expect(JSON.parse(body(set))).toMatchObject({ obsSource: "Mic", obsPasswordSet: true, obsUrl: "ws://10.0.0.5:4455" });
    // stored for the next run, but never in any tool result
    const stored = await readFile(path.join(dir, (await import("node:fs")).readdirSync(dir)[0], "capture-settings.json"), "utf8");
    expect(stored).toContain("s3cret-pw");
    expect(body(await client.callTool({ name: "list_capture_sources", arguments: {} }))).not.toContain("s3cret-pw");
  });

  it("scrubs the password out of errors", async () => {
    const obs = async () => { throw new Error("handshake failed with s3cret-pw in it"); };
    const { client } = await setup({ obs });
    await client.callTool({ name: "set_capture_source", arguments: { obs_password: "s3cret-pw" } });
    const r: any = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(r.isError).toBe(true);
    expect(body(r)).not.toContain("s3cret-pw");
  });

  it("takes the OBS connection from the environment when nothing is stored", async () => {
    const seen: any[] = [];
    const obs = async (s: any) => { seen.push(s); return { imageData: pngUri(picture(16, 9)) }; };
    const { client } = await setup({ obs, env: { OBS_WS_URL: "ws://env-host:4455", OBS_WS_PASSWORD: "envpw" } });
    await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(seen[0]).toMatchObject({ url: "ws://env-host:4455", password: "envpw" });
  });
});

describe("ffmpeg fallback", () => {
  it("grabs a frame from the chosen device", async () => {
    const ffmpeg = { listDevices: async () => [], grabFrame: async (_p: string, device: string) => { expect(device).toBe("USB Video"); return encodePng(picture(20, 10)); } };
    const { client } = await setup({ ffmpeg });
    await client.callTool({ name: "set_capture_source", arguments: { source: "ffmpeg", ffmpeg_device: "USB Video" } });
    const r: any = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(r.isError).toBeFalsy();
    expect(body(r)).toContain("FFmpeg device");
  });

  it("reports a busy device, and a missing ffmpeg, without touching OBS capture", async () => {
    let mode: "busy" | "missing" = "busy";
    const ffmpeg = { listDevices: async () => { throw new FfmpegMissingError("FFmpeg was not found (ffmpeg)."); }, grabFrame: async () => { throw mode === "busy" ? new FfmpegBusyError("The capture device is busy: another program (usually OBS) is using it.") : new FfmpegMissingError("FFmpeg was not found (ffmpeg)."); } };
    const obs = async () => ({ imageData: pngUri(picture(16, 9)) });
    const { client } = await setup({ ffmpeg, obs });
    await client.callTool({ name: "set_capture_source", arguments: { source: "ffmpeg", ffmpeg_device: "USB Video" } });
    let r: any = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(r.isError).toBe(true);
    expect(body(r)).toContain("busy");
    mode = "missing";
    r = await client.callTool({ name: "capture_hdmi", arguments: {} });
    expect(body(r)).toMatch(/Install FFmpeg yourself|install FFmpeg/i);
    r = await client.callTool({ name: "capture_hdmi", arguments: { source: "obs" } });
    expect(r.isError).toBeFalsy();
    const listed = JSON.parse(body(await client.callTool({ name: "list_capture_sources", arguments: {} })));
    expect(listed.ffmpeg.installed).toBe(false);
    expect(listed.obs.reachable).toBe(true);
  });

  it("parses dshow device lists and classifies failures", () => {
    const stderr = '[dshow @ 000] DirectShow video devices\n[dshow @ 000]  "USB Video" (video)\n[dshow @ 000]   Alternative name "@device_pnp"\n[dshow @ 000]  "Microphone" (audio)\n';
    expect(parseDshowDevices(stderr)).toEqual(["USB Video"]);
    expect(classifyFfmpegFailure("Could not run graph (sometimes caused by a device already in use)")).toBeInstanceOf(FfmpegBusyError);
  });
});
