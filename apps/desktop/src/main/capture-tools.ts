// HDMI capture tools: look at the board's screen from an MCP client.
// Default source: OBS (WebSocket GetSourceScreenshot). Fallback: FFmpeg on a video device (installed by the user).

import { promises as fs } from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { defaultFfmpegRunner, FfmpegBusyError, FfmpegMissingError, type FfmpegRunner } from "./ffmpeg-capture.js";
import { obsRequest, ObsError, type ObsRequest } from "./obs-ws.js";
import { cropImage, decodePng, encodePng, isFlat, scaleDown, type CropRect } from "./png-image.js";

export interface CaptureSettings {
  source: "obs" | "ffmpeg";
  obsUrl: string;
  obsPassword?: string;
  obsSource?: string;
  ffmpegDevice?: string;
  ffmpegPath?: string;
  crop?: CropRect;
}

const DEFAULTS: CaptureSettings = { source: "obs", obsUrl: "ws://127.0.0.1:4455", obsSource: "HDMI_source" };

export interface CaptureToolsOptions {
  settingsFile: string;
  obs?: ObsRequest;
  ffmpeg?: FfmpegRunner;
  env?: NodeJS.ProcessEnv;
}

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type ToolResult = { content: Content[]; isError?: boolean };

const text = (value: string, isError = false): ToolResult => ({ content: [{ type: "text", text: value }], ...(isError ? { isError: true } : {}) });
const json = (value: unknown): ToolResult => text(JSON.stringify(value, null, 2));

export function registerCaptureTools(server: McpServer, options: CaptureToolsOptions): void {
  const obs = options.obs ?? obsRequest;
  const ffmpeg = options.ffmpeg ?? defaultFfmpegRunner;
  const env = options.env ?? process.env;

  async function load(): Promise<CaptureSettings> {
    let stored: Partial<CaptureSettings> = {};
    try {
      stored = JSON.parse(await fs.readFile(options.settingsFile, "utf8"));
    } catch {
      // first run, or unreadable: use defaults
    }
    const settings = { ...DEFAULTS, ...stored };
    if (!stored.obsUrl && env.OBS_WS_URL) settings.obsUrl = env.OBS_WS_URL;
    if (!stored.obsPassword && env.OBS_WS_PASSWORD) settings.obsPassword = env.OBS_WS_PASSWORD;
    return settings;
  }

  async function save(settings: CaptureSettings): Promise<void> {
    await fs.mkdir(path.dirname(options.settingsFile), { recursive: true });
    await fs.writeFile(options.settingsFile, JSON.stringify(settings, null, 2), { encoding: "utf8", mode: 0o600 });
  }

  /** Settings as shown to the AI: never the password. */
  const visible = (s: CaptureSettings) => ({
    source: s.source,
    obsUrl: s.obsUrl,
    obsPasswordSet: Boolean(s.obsPassword),
    obsSource: s.obsSource ?? null,
    ffmpegDevice: s.ffmpegDevice ?? null,
    ffmpegPath: s.ffmpegPath ?? "ffmpeg",
    crop: s.crop ?? null,
  });

  const scrub = (message: string, s: CaptureSettings) => (s.obsPassword ? message.split(s.obsPassword).join("***") : message);

  server.registerTool(
    "capture_hdmi",
    {
      description:
        "Take one picture of the board's HDMI output and return it as an image. Uses OBS by default (set up the capture card as an OBS source; see list_capture_sources and set_capture_source). Applies the crop set with set_capture_crop.",
      inputSchema: {
        max_width: z.number().int().min(160).max(3840).optional().describe("Scale down to at most this many pixels wide (default 1280)"),
        source: z.enum(["obs", "ffmpeg"]).optional().describe("Override the configured source for this call"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ max_width, source }) => {
      const settings = await load();
      const mode = source ?? settings.source;
      try {
        let png: Buffer;
        let from: string;
        if (mode === "obs") {
          if (!settings.obsSource) return text("No OBS source is chosen. Call list_capture_sources, then set_capture_source with obs_source.", true);
          const data = await obs({ url: settings.obsUrl, password: settings.obsPassword }, "GetSourceScreenshot", {
            sourceName: settings.obsSource,
            imageFormat: "png",
          });
          const uri = String(data.imageData ?? "");
          if (!uri.includes(",")) throw new Error("OBS returned no image data (is the source visible?).");
          png = Buffer.from(uri.split(",")[1], "base64");
          from = `OBS source "${settings.obsSource}"`;
        } else {
          if (!settings.ffmpegDevice) return text("No FFmpeg video device is chosen. Call list_capture_sources, then set_capture_source with ffmpeg_device.", true);
          png = await ffmpeg.grabFrame(settings.ffmpegPath ?? "ffmpeg", settings.ffmpegDevice);
          from = `FFmpeg device "${settings.ffmpegDevice}"`;
        }
        let image = decodePng(png);
        const notes: string[] = [];
        const sourceSize = `${image.width}x${image.height}`;
        if (settings.crop) {
          image = cropImage(image, settings.crop);
          notes.push(`cropped to ${image.width}x${image.height}`);
        }
        if (isFlat(image)) notes.push("the frame is a single flat colour, which usually means no HDMI signal (or a blank screen)");
        image = scaleDown(image, max_width ?? 1280);
        const out = encodePng(image);
        return {
          content: [
            { type: "image", data: out.toString("base64"), mimeType: "image/png" },
            { type: "text", text: `${image.width}x${image.height} PNG from ${from} (source ${sourceSize})${notes.length ? `; ${notes.join("; ")}` : ""}.` },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof ObsError || error instanceof FfmpegBusyError || error instanceof FfmpegMissingError) {
          const extra = error instanceof FfmpegMissingError ? " Install FFmpeg yourself (or use OBS); the Loader does not download it. OBS capture is unaffected." : "";
          return text(scrub(message, settings) + extra, true);
        }
        return text(scrub(`Capture failed: ${message}`, settings), true);
      }
    }
  );

  server.registerTool(
    "list_capture_sources",
    {
      description: "List the OBS sources and FFmpeg video devices that capture_hdmi can use, and show the current capture settings (never the OBS password).",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const settings = await load();
      const result: Record<string, unknown> = { settings: visible(settings) };
      try {
        const data = await obs({ url: settings.obsUrl, password: settings.obsPassword }, "GetInputList");
        const inputs = (data.inputs as Array<{ inputName: string; inputKind: string }> | undefined) ?? [];
        result.obs = { reachable: true, sources: inputs.map((i) => ({ name: i.inputName, kind: i.inputKind })) };
      } catch (error) {
        result.obs = { reachable: false, error: scrub(error instanceof Error ? error.message : String(error), settings) };
      }
      try {
        result.ffmpeg = { installed: true, devices: await ffmpeg.listDevices(settings.ffmpegPath ?? "ffmpeg") };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.ffmpeg = { installed: !(error instanceof FfmpegMissingError), error: message + (error instanceof FfmpegMissingError ? " Optional: install FFmpeg yourself to use it as a fallback." : "") };
      }
      return json(result);
    }
  );

  server.registerTool(
    "set_capture_source",
    {
      description:
        "Choose how capture_hdmi gets its picture and remember it. source obs: pick obs_source (a name from list_capture_sources); obs_url and obs_password only if OBS is not on ws://127.0.0.1:4455 without a password. source ffmpeg: pick ffmpeg_device (and ffmpeg_path if ffmpeg is not on PATH). The password is stored but never returned.",
      inputSchema: {
        source: z.enum(["obs", "ffmpeg"]).optional(),
        obs_source: z.string().optional(),
        obs_url: z.string().optional(),
        obs_password: z.string().optional(),
        ffmpeg_device: z.string().optional(),
        ffmpeg_path: z.string().optional(),
      },
      annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (input) => {
      const settings = await load();
      if (input.source) settings.source = input.source;
      if (input.obs_source !== undefined) settings.obsSource = input.obs_source;
      if (input.obs_url !== undefined) settings.obsUrl = input.obs_url;
      if (input.obs_password !== undefined) settings.obsPassword = input.obs_password || undefined;
      if (input.ffmpeg_device !== undefined) settings.ffmpegDevice = input.ffmpeg_device;
      if (input.ffmpeg_path !== undefined) settings.ffmpegPath = input.ffmpeg_path;
      await save(settings);
      return json(visible(settings));
    }
  );

  server.registerTool(
    "set_capture_crop",
    {
      description: "Crop captured frames to a rectangle (pixels of the full source frame) for every capture source, e.g. to cut away a window frame. Clear it with clear_capture_crop.",
      inputSchema: { x: z.number().int().min(0), y: z.number().int().min(0), width: z.number().int().min(1), height: z.number().int().min(1) },
      annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ x, y, width, height }) => {
      const settings = await load();
      settings.crop = { x, y, width, height };
      await save(settings);
      return json(visible(settings));
    }
  );

  server.registerTool(
    "clear_capture_crop",
    { description: "Remove the capture crop; capture_hdmi returns the whole frame again.", inputSchema: {}, annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false } },
    async () => {
      const settings = await load();
      delete settings.crop;
      await save(settings);
      return json(visible(settings));
    }
  );
}
