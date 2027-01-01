// FFmpeg fallback for HDMI capture (Windows DirectShow first). FFmpeg is NOT bundled: the user installs it,
// or uses OBS. Nothing here downloads or installs anything.

import { spawn } from "node:child_process";

export class FfmpegMissingError extends Error {}
export class FfmpegBusyError extends Error {}

export interface FfmpegRunner {
  listDevices(ffmpegPath: string): Promise<string[]>;
  grabFrame(ffmpegPath: string, device: string): Promise<Buffer>;
}

function run(ffmpegPath: string, args: string[], timeoutMs: number): Promise<{ stdout: Buffer; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(ffmpegPath, args, { windowsHide: true });
    } catch (error) {
      reject(error);
      return;
    }
    const out: Buffer[] = [];
    let stderr = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on("data", (b: Buffer) => out.push(b));
    child.stderr.on("data", (b: Buffer) => { stderr += b.toString("utf8"); });
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      if (error.code === "ENOENT") reject(new FfmpegMissingError(`FFmpeg was not found (${ffmpegPath}).`));
      else reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout: Buffer.concat(out), stderr, code });
    });
  });
}

export function parseDshowDevices(stderr: string): string[] {
  const names: string[] = [];
  for (const line of stderr.split(/\r?\n/)) {
    const m = /"([^"]+)"\s+\(video\)/.exec(line);
    if (m && !names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

export function classifyFfmpegFailure(stderr: string): Error {
  if (/could not run graph|device or resource busy|already in use|being used|i\/o error|cannot open|could not lock/i.test(stderr)) {
    return new FfmpegBusyError("The capture device is busy: another program (usually OBS) is using it. Close it there, or capture through OBS instead.");
  }
  const last = stderr.trim().split(/\r?\n/).slice(-2).join(" ");
  return new Error(`FFmpeg could not read a frame: ${last || "no output"}`);
}

export const defaultFfmpegRunner: FfmpegRunner = {
  async listDevices(ffmpegPath) {
    if (process.platform !== "win32") throw new Error("The FFmpeg fallback supports Windows (DirectShow) so far. Use OBS on this platform.");
    const result = await run(ffmpegPath, ["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"], 10000);
    return parseDshowDevices(result.stderr);
  },
  async grabFrame(ffmpegPath, device) {
    if (process.platform !== "win32") throw new Error("The FFmpeg fallback supports Windows (DirectShow) so far. Use OBS on this platform.");
    const result = await run(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-f", "dshow", "-i", `video=${device}`, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"], 20000);
    if (result.code !== 0 || result.stdout.length < 100) throw classifyFfmpegFailure(result.stderr);
    return result.stdout;
  },
};
