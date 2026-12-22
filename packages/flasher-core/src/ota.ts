// ota.ts — HTTP OTA client for the loader's /update, /update-target,
// /resume, and /fpga-jtag-sram routes, plus a couple of GET-only status
// helpers used to classify a board before deciding how to recover it (see
// device-status.ts). The actual POST is injected via an OtaPoster so this
// file stays DOM-free: the web build supplies an XHR-based poster (for real
// upload-progress events), the desktop build can use a Node fetch/http
// poster with no CORS constraints at all.
import { sdSafeFileName } from "./rom-name.js";

export type OtaProgressCallback = (loaded: number, total: number) => void;

export interface OtaPoster {
  post(url: string, body: BodyInit, onProgress: OtaProgressCallback): Promise<string>;
}

export const OTA_PORT = 3232;

// POST /update — semantics changed in Phase 7: this no longer means "the
// app is updating itself" (the old FPGA-Companion self-OTA), it means "the
// loader is writing a fresh app image into whichever ota_0/ota_1 slot is
// currently inactive". The wire format (raw body, same URL) is unchanged.
export async function flashEsp32Ota(
  poster: OtaPoster,
  ip: string,
  data: Uint8Array,
  onProgress: OtaProgressCallback,
  port: number = OTA_PORT
): Promise<string> {
  const url = `http://${ip}:${port}/update`;
  return poster.post(url, data as BodyInit, onProgress);
}

// POST /resume — the "return to user app" end state: tells the loader to
// set the boot partition back to whatever ota slot it wasn't just writing
// (loader_get_resume_partition()) and reboot into it, without flashing
// anything.
export async function resumeEsp32Ota(ip: string, port: number = OTA_PORT, timeoutMs = 10000): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/resume`, { method: "POST", signal: controller.signal });
    if (!res.ok) {
      let body: string;
      try {
        body = await res.text();
      } catch (error) {
        throw new Error(`HTTP ${res.status}: response body could not be read.`, { cause: error });
      }
      throw new Error(`HTTP ${res.status}: ${body || res.statusText}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timeout);
  }
}

// GET /update-target — reports which ota slot a subsequent POST /update
// would write to, so the UI can show it before the user commits.
export async function fetchUpdateTarget(ip: string, port: number = OTA_PORT, timeoutMs = 3000): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/update-target`, { signal: controller.signal });
    const body = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${body || res.statusText}`);
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

// GET / — both the loader and FPGA-Companion (post-Phase-6) serve a plain
// text status/banner page here; feed the body into
// device-status.ts#classifyStatusResponseText() to tell them apart.
export async function fetchDeviceStatusText(ip: string, port: number = OTA_PORT, timeoutMs: number = 1500): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/`, { signal: controller.signal });
    const body = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${body || res.statusText}`);
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

// POST /goto-loader — only registered on post-Phase-6 FPGA-Companion
// builds; returns the raw HTTP status so callers can feed it into
// device-status.ts#isLegacyPreMigrationApp() (404 => pre-Phase-6 build that
// never had this route).
export async function requestGotoLoader(ip: string, port: number = OTA_PORT, timeoutMs: number = 2000): Promise<number> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/goto-loader`, {
      method: "POST",
      signal: controller.signal,
    });
    return res.status;
  } finally {
    clearTimeout(timeout);
  }
}

// FPGA OTA targets supported by the Phase 7 loader. SPI Flash is the default
// persistent target; JTAG SRAM remains available for quick volatile tests.
export type FpgaOtaEndpoint = "/fpga-update" | "/fpga-jtag-sram";

export async function flashFpgaOta(
  poster: OtaPoster,
  ip: string,
  endpoint: FpgaOtaEndpoint,
  body: BodyInit,
  onProgress: OtaProgressCallback,
  port: number = OTA_PORT
): Promise<string> {
  const url = `http://${ip}:${port}${endpoint}`;
  return poster.post(url, body, onProgress);
}

export interface RomUploadOptions {
  // "root" saves to the SD-card root (FPGA-Companion v2.1.0+). Omitted, the
  // Companion saves to /roms/.
  location?: "root";
  // A core's own folder under /roms (Companion builds with "rom-dir" in
  // PAPILIO_FEATURES). Older builds ignore it and save to /roms/.
  dir?: string;
  // false: save only, don't insert into the running core.
  insert?: boolean;
}

// POST /rom-load?name=... — writes a ROM image to the Companion's SD card
// and asks the active core to insert it into drive 0.
export async function uploadRomOta(
  poster: OtaPoster,
  ip: string,
  fileName: string,
  body: BodyInit,
  onProgress: OtaProgressCallback,
  port: number = OTA_PORT,
  options: RomUploadOptions = {}
): Promise<string> {
  const location = options.location ? `&location=${encodeURIComponent(options.location)}` : "";
  const dir = options.dir ? `&dir=${encodeURIComponent(options.dir)}` : "";
  const insert = options.insert === false ? "&insert=0" : "";
  // The name is made URL-safe first: Companion stores ?name= without decoding it.
  const url = `http://${ip}:${port}/rom-load?name=${encodeURIComponent(sdSafeFileName(fileName))}${location}${dir}${insert}`;
  return poster.post(url, body, onProgress);
}

// GET /rom-exists?dir=&name= (FPGA-Companion builds with "rom-exists" in
// PAPILIO_FEATURES): true or false, or null when the board can't answer.
export async function romExistsOta(
  ip: string,
  dir: string,
  name: string,
  port: number = OTA_PORT,
  timeoutMs = 3000
): Promise<boolean | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://${ip}:${port}/rom-exists?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`, { signal: controller.signal });
    const text = (await res.text()).trim();
    if (res.ok && /^yes\b/.test(text)) return true;
    if (res.status === 404 && /^no\b/.test(text)) return false;
    return null; // older Companion: the route doesn't exist
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// POST /type {hide}: close FPGA-Companion's OSD so a following /rom-load can
// insert the game (it saves but doesn't insert while the menu is open).
// Right after a core switch Companion is busy mounting images for several seconds, so
// give each try a long timeout and try again once.
export async function hideOsdOta(ip: string, port: number = OTA_PORT, timeoutMs = 10000): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`http://${ip}:${port}/type`, { method: "POST", body: "{hide}", signal: controller.signal });
      if (res.ok || res.status === 404) return; // 404: older Companion without /type
    } catch {
      // timed out or connection reset: try once more
    } finally {
      clearTimeout(timeout);
    }
  }
}

// Browser-only poster (uses XMLHttpRequest for real upload.onprogress events
// — fetch()'s ReadableStream request bodies don't expose upload progress in
// any browser yet). Kept in this file behind a runtime guard rather than a
// separate browser-only module, since XHR is the only DOM API this file
// touches and only when actually invoked.
export function createBrowserXhrPoster(): OtaPoster {
  return {
    post(url, body, onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) onProgress(e.loaded, e.total);
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(xhr.responseText);
          } else {
            reject(new Error(`HTTP ${xhr.status}: ${xhr.responseText || xhr.statusText}`));
          }
        };
        xhr.onerror = () => reject(new Error("Network error — check the device is on the same WiFi network"));
        xhr.send(body as XMLHttpRequestBodyInit);
      });
    },
  };
}
