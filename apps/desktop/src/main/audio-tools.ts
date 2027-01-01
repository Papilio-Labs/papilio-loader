// audio-tools.ts — audio_capture: look at what a Papilio audio gateware really produces.
//
// Needs a Papilio OS app with papilio_wishbone_audio 0.3.0 (gateware version 2) on the board. The tool
// arms the capture buffer, waits for it, reads the samples and analyses them:
//
//   audio caparm <source> <samples> [threshold]   arm (source: mix | sid | ym | pokey)
//   audio capstatus                               poll until state=done (peak and clip are kept for this capture)
//   audio capread <offset> <count>                pages of up to 400 samples as base64
//                                                 (machine mode replies hold 1200 bytes, so one big dump does not fit)
//
// and returns peak, RMS, DC offset, the dominant frequency (FFT) and a clipping count. A WAV file of the
// capture can be written for listening. The samples are signed 16-bit, 48 000 per second, mono.
import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppReply, AppSession, AppSessionManager } from "./app-session.js";

export const CAPTURE_RATE = 48000;
export const CAPTURE_MAX_SAMPLES = 4096;
/** Samples this close to full scale count as clipped. The limiter holds the mix at 0x3FFFF, which the master volume (255/256) brings to 32511 in the capture. */
export const CLIP_LEVEL = 32500;
/** Samples per capread: 400 samples are 800 bytes, 1068 base64 characters, which fits the 1200 bytes of a reply. */
export const PAGE_SAMPLES = 400;

const SOURCES = ["mix", "sid", "ym", "pokey"] as const;
type Source = (typeof SOURCES)[number];

export interface CaptureAnalysis {
  samples: number;
  duration_ms: number;
  peak: number;
  peak_negative: number;
  peak_positive: number;
  mean: number;
  rms: number;
  rms_with_dc: number;
  dominant_frequency_hz: number | null;
  dominant_level_db: number | null;
  clipping_count: number;
  silent: boolean;
}

/** Decode the base64 of little-endian signed 16-bit samples. */
export function decodeSamples(base64: string): Int16Array {
  const bytes = Buffer.from(base64, "base64");
  const out = new Int16Array(Math.floor(bytes.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = bytes.readInt16LE(i * 2);
  return out;
}

/** In-place iterative radix-2 FFT. re and im must have the same power-of-two length. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wRe = Math.cos(angle);
    const wIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let curRe = 1;
      let curIm = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tRe = re[b] * curRe - im[b] * curIm;
        const tIm = re[b] * curIm + im[b] * curRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
        const next = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = next;
      }
    }
  }
}

/**
 * Dominant frequency of the samples: Hann window, zero-padded FFT, strongest bin above 20 Hz with a
 * parabolic interpolation of the peak. The mean is removed first, so the unipolar YM2149 and POKEY
 * (which sit on a DC offset) work like the SID. Returns null for a flat signal.
 */
export function dominantFrequency(samples: ArrayLike<number>, rate = CAPTURE_RATE): { hz: number; level_db: number } | null {
  const n = samples.length;
  if (n < 16) return null;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += samples[i];
  const mean = sum / n;
  let size = 1;
  while (size < n) size <<= 1;
  size = Math.max(size, 4096);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  let windowSum = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    re[i] = (samples[i] - mean) * w;
    windowSum += w;
  }
  fft(re, im);
  const half = size / 2;
  const mag = new Float64Array(half);
  for (let k = 0; k < half; k++) mag[k] = Math.hypot(re[k], im[k]);
  const first = Math.max(2, Math.ceil((20 * size) / rate));
  let best = first;
  for (let k = first; k < half - 1; k++) if (mag[k] > mag[best]) best = k;
  if (mag[best] < 1e-6) return null;
  let delta = 0;
  if (best > 0 && best < half - 1) {
    const a = Math.log(mag[best - 1] + 1e-12);
    const b = Math.log(mag[best] + 1e-12);
    const c = Math.log(mag[best + 1] + 1e-12);
    const denom = a - 2 * b + c;
    if (denom !== 0) delta = (0.5 * (a - c)) / denom;
  }
  const hz = ((best + delta) * rate) / size;
  // a full-scale sine of amplitude A gives a bin of A * windowSum / 2
  const level = (2 * mag[best]) / (windowSum * 32768);
  return { hz: Math.round(hz * 10) / 10, level_db: Math.round(20 * Math.log10(Math.max(level, 1e-9)) * 10) / 10 };
}

/**
 * Peak, RMS and so on of a capture. `unipolar` marks the YM2149 and POKEY sources: their silence is
 * -32768, so only the upper end counts as clipping there.
 */
export function analyseCapture(samples: ArrayLike<number>, unipolar = false, rate = CAPTURE_RATE): CaptureAnalysis {
  const n = samples.length;
  let sum = 0;
  let sumSq = 0;
  let lo = Infinity;
  let hi = -Infinity;
  let clipping = 0;
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    sum += s;
    sumSq += s * s;
    if (s < lo) lo = s;
    if (s > hi) hi = s;
    if (s >= CLIP_LEVEL || (!unipolar && s <= -CLIP_LEVEL)) clipping++;
  }
  const mean = n ? sum / n : 0;
  const rmsWithDc = n ? Math.sqrt(sumSq / n) : 0;
  const rms = n ? Math.sqrt(Math.max(0, sumSq / n - mean * mean)) : 0;
  const dominant = rms > 0.5 ? dominantFrequency(samples, rate) : null;
  const round = (v: number, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits;
  return {
    samples: n,
    duration_ms: round((n * 1000) / rate, 2),
    peak: n ? Math.max(Math.abs(lo), Math.abs(hi)) : 0,
    peak_negative: n ? lo : 0,
    peak_positive: n ? hi : 0,
    mean: round(mean),
    rms: round(rms),
    rms_with_dc: round(rmsWithDc),
    dominant_frequency_hz: dominant ? dominant.hz : null,
    dominant_level_db: dominant ? dominant.level_db : null,
    clipping_count: clipping,
    silent: rms < 1,
  };
}

/** A 16-bit mono PCM WAV file. */
export function encodeWav(samples: Int16Array, rate = CAPTURE_RATE): Buffer {
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);          // PCM
  buffer.writeUInt16LE(1, 22);          // mono
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);   // byte rate
  buffer.writeUInt16LE(2, 32);          // block align
  buffer.writeUInt16LE(16, 34);         // bits per sample
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i++) buffer.writeInt16LE(samples[i], 44 + i * 2);
  return buffer;
}

function parseKeyValues(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of line.trim().split(/\s+/).slice(1)) {
    const eq = part.indexOf("=");
    if (eq > 0) out[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return out;
}

function findLine(output: string | undefined, prefix: string): string | undefined {
  return (output ?? "").split(/\r?\n/).find((line) => line.startsWith(prefix));
}

const NEEDS_FIRMWARE =
  "The app has no `audio caparm`, `audio capstatus` and `audio capread` commands. audio_capture needs a Papilio OS app built with papilio_wishbone_audio 0.3.0 or later and the matching FPGA design (audio gateware version 2, register 0x71).";

function failure(message: string, details: Record<string, unknown> = {}) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify({ success: false, error: message, ...details }, null, 2) }],
  };
}

function expectOk(reply: AppReply, what: string): string {
  if (reply.status === "unknown") throw new Error(NEEDS_FIRMWARE);
  if (!reply.ok) throw new Error(`${what} failed (status: ${reply.status ?? "unknown"}${reply.output?.trim() ? `: ${reply.output.trim()}` : ""})`);
  const output = reply.output ?? "";
  if (/^\s*Error:/m.test(output)) throw new Error(`${what}: ${output.trim()}`);
  return output;
}

export interface CaptureRequest {
  source: Source;
  samples: number;
  threshold?: number;
  timeoutMs: number;
  /** Poll interval while waiting for the capture to finish. */
  pollMs?: number;
}

export interface CaptureResult {
  samples: Int16Array;
  hardware: { peak: number; average: number; clip: boolean };
  status: Record<string, string>;
}

/** Arm, wait and read a capture through the app's audio commands. */
export async function runCapture(session: AppSession, request: CaptureRequest): Promise<CaptureResult> {
  const armArgs: string[] = [request.source, String(request.samples)];
  if (request.threshold !== undefined) armArgs.push(String(request.threshold));
  const armOutput = expectOk(await session.call("audio", "caparm", armArgs), "audio caparm");
  if (!findLine(armOutput, "CAPARM")) throw new Error(`Unexpected reply to audio caparm: ${armOutput.trim() || "(empty)"}`);

  const started = Date.now();
  const pollMs = request.pollMs ?? 40;
  let status: Record<string, string> = {};
  for (;;) {
    const output = expectOk(await session.call("audio", "capstatus"), "audio capstatus");
    const line = findLine(output, "CAPSTATUS");
    if (!line) throw new Error(`Unexpected reply to audio capstatus: ${output.trim() || "(empty)"}`);
    status = parseKeyValues(line);
    if (status.state === "done") break;
    if (Date.now() - started > request.timeoutMs) {
      throw Object.assign(new Error(`The capture did not finish within ${request.timeoutMs} ms (state: ${status.state}).`), {
        details: {
          state: status.state,
          hint:
            request.threshold !== undefined
              ? "The signal never rose through the threshold. Start a sound first, or lower the threshold, or leave the threshold out to record at once."
              : "The capture buffer is not filling. Is the audio gateware loaded (audio status)?",
        },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }

  const total = Math.min(Number(status.samples) || request.samples, request.samples);
  const samples = new Int16Array(total);
  for (let offset = 0; offset < total; offset += PAGE_SAMPLES) {
    const count = Math.min(PAGE_SAMPLES, total - offset);
    const output = expectOk(await session.call("audio", "capread", [String(offset), String(count)]), "audio capread");
    const line = findLine(output, "CAPDATA");
    const match = line ? /^CAPDATA (\d+) (\d+) (\S*)/.exec(line) : null;
    if (!match) throw new Error(`Unexpected reply to audio capread: ${output.trim() || "(empty)"}`);
    const page = decodeSamples(match[3]);
    if (Number(match[1]) !== offset || page.length !== Number(match[2]) || page.length !== count) {
      throw new Error(`audio capread returned ${page.length} samples at ${match[1]}, wanted ${count} at ${offset}.`);
    }
    samples.set(page, offset);
  }
  return {
    samples,
    hardware: { peak: Number(status.peak), average: Number(status.avg), clip: status.clip === "1" },
    status,
  };
}

export interface AudioToolsOptions {
  manager: AppSessionManager;
  /** Port to use when a tool is called without a connected session (default: the one board found). */
  defaultPort?: () => string | undefined;
}

export function registerAudioTools(server: McpServer, options: AudioToolsOptions): void {
  server.registerTool(
    "audio_capture",
    {
      description: [
        "Record up to 4096 samples (85 ms at 48 kHz) of what the board's audio gateware produces and analyse them, so a sound can be checked without a speaker.",
        "Source: mix (the mixer output, what the jack and the HDMI audio carry), sid, ym or pokey (the chip output before the mixer).",
        "Returns peak, RMS (about the mean), DC offset, the dominant frequency (FFT), a clipping count (samples within 1 % of full scale), the gateware's own PEAK, AVG (a 4096-sample block average that can lag a source change) and CLIP, and optionally writes a WAV file.",
        "The YM2149 and POKEY cores are unipolar. With the gateware's DC removal on (the default of 0.3.0, status dc=1) their captures are centred like the others; with it off (audio dc off) their silence is -32768, so look at rms and dominant_frequency_hz, not at peak.",
        "Needs a Papilio OS app with papilio_wishbone_audio 0.3.0 or later (the `audio caparm`, `audio capstatus`, `audio capread` commands) and the audio gateware version 2. Start a sound first (audio_sid, audio_ym, audio_pokey).",
      ].join(" "),
      inputSchema: {
        source: z.enum(SOURCES).default("mix").describe("mix | sid | ym | pokey"),
        samples: z.number().int().min(16).max(CAPTURE_MAX_SAMPLES).default(CAPTURE_MAX_SAMPLES).describe("Samples to record, 16-4096 (48 samples per millisecond)"),
        threshold: z.number().int().min(-32768).max(32767).optional().describe("Start recording when the signal rises through this sample value instead of at once"),
        timeout_seconds: z.number().min(0.2).max(30).default(3).describe("How long to wait for the capture to finish (matters with a threshold)"),
        wav_path: z.string().optional().describe("Write the capture as a 16-bit mono 48 kHz WAV file to this path"),
        include_samples: z.number().int().min(0).max(CAPTURE_MAX_SAMPLES).default(0).describe("Also return this many samples from the start as an array (0 = none)"),
      },
      annotations: { readOnlyHint: false, openWorldHint: false },
    },
    async ({ source, samples, threshold, timeout_seconds, wav_path, include_samples }) => {
      try {
        const session = await options.manager.ensureApp(options.defaultPort?.());
        const capture = await runCapture(session, { source, samples, threshold, timeoutMs: timeout_seconds * 1000 });
        const analysis = analyseCapture(capture.samples, (source === "ym" || source === "pokey") && capture.status.dc !== "1");
        const result: Record<string, unknown> = {
          success: true,
          source,
          sample_rate: CAPTURE_RATE,
          trigger: threshold === undefined ? "immediate" : `threshold ${threshold}`,
          ...analysis,
          gateware: { peak: capture.hardware.peak, average: capture.hardware.average, clip: capture.hardware.clip },
        };
        if (wav_path) {
          const target = path.resolve(wav_path);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, encodeWav(capture.samples));
          result.wav_path = target;
        }
        if (include_samples > 0) result.first_samples = Array.from(capture.samples.subarray(0, include_samples));
        return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const details = (error as { details?: Record<string, unknown> }).details ?? {};
        return failure(message, details);
      }
    }
  );
}
