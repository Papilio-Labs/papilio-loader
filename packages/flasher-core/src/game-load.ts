// game-load.ts — "Load a game": put the right core on the board if it isn't
// running, check its BIOS, then upload the game to /roms/<core>/ through
// FPGA-Companion. Works over WiFi only (ROM uploads need Companion's HTTP
// server). Board access is passed in, so the web page, the desktop app and
// the MCP tools share this logic and tests can fake the board.
import { arcadeGameCore, arcadeRecipe, checkRunningArcadeGame, checkRunningCore, type ArcadeGameEntry, type CoreEntry, type CoreRelease, type CoreCheck } from "./core-catalog.js";
import { buildArcadeRom, type ZipFile } from "./arcade-rom.js";
import { classifyStatusResponseText } from "./device-status.js";
import { detectBinaryImageType } from "./image-type.js";
import { normalizeFpgaImage } from "./gowin-fs.js";
import { flashFpgaOta, fetchDeviceStatusText, resumeEsp32Ota, OTA_PORT, type OtaPoster, type OtaProgressCallback } from "./ota.js";
import { ensureHttpLoader } from "./lifecycle.js";
import { sdSafeFileName } from "./rom-name.js";

// ---------------------------------------------------------------------------
// Core files
// ---------------------------------------------------------------------------

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Check a downloaded core file against its manifest entry and return the
 * packed bitstream bytes the bootloader writes (.fs files are packed here).
 */
export async function prepareCoreBitstream(release: CoreRelease, file: Uint8Array): Promise<Uint8Array> {
  if (release.size !== undefined && file.length !== release.size) {
    throw new Error(`The ${release.id} core download is ${file.length} bytes, but the release says ${release.size}. Try again.`);
  }
  if (release.sha256) {
    const got = await sha256Hex(file);
    if (got !== release.sha256) throw new Error(`The ${release.id} core download doesn't match its checksum. Try again.`);
  }
  const bin = normalizeFpgaImage(file);
  if (detectBinaryImageType(bin) !== "fpga") throw new Error(`The ${release.id} core file is not a Gowin FPGA bitstream.`);
  return bin;
}

// ---------------------------------------------------------------------------
// Writing a core over WiFi
// ---------------------------------------------------------------------------

export interface InstallCoreOptions {
  ip: string;
  bitstream: Uint8Array;
  poster: OtaPoster;
  onStatus?: (text: string) => void;
  onProgress?: OtaProgressCallback;
  port?: number;
  /** How long to wait for FPGA-Companion to come back after the write. */
  returnTimeoutMs?: number;
}

/** Switch the board to the ESP bootloader, write the core to FPGA flash, and bring FPGA-Companion back. */
export async function installCoreOverWifi(opts: InstallCoreOptions): Promise<void> {
  const port = opts.port ?? OTA_PORT;
  const say = opts.onStatus ?? (() => {});
  say("Switching the board to the bootloader…");
  await ensureHttpLoader(opts.ip, port);
  say("Writing the core…");
  await flashFpgaOta(opts.poster, opts.ip, "/fpga-update", opts.bitstream as Uint8Array<ArrayBuffer>, opts.onProgress ?? (() => {}), port);
  say("Starting FPGA-Companion again…");
  try {
    await resumeEsp32Ota(opts.ip, port);
  } catch {
    // The loader may reboot before its reply arrives; the wait below decides.
  }
  await waitForCompanion(opts.ip, port, opts.returnTimeoutMs ?? 30000);
}

/** Poll the status page until FPGA-Companion (not the bootloader) answers. Returns its status text. */
export async function waitForCompanion(ip: string, port = OTA_PORT, timeoutMs = 30000, pollMs = 750): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const text = await fetchDeviceStatusText(ip, port);
      if (classifyStatusResponseText(text) === "app") return text;
      last = "the board is still in the bootloader";
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new Error(`FPGA-Companion didn't come back at ${ip} (${last}).`);
}

// ---------------------------------------------------------------------------
// The whole "Load a game" flow
// ---------------------------------------------------------------------------

export interface BoardAccess {
  /** FPGA-Companion's status page text (GET / on port 3232). */
  status(): Promise<string>;
  /** Write `core` to the board and return once Companion answers again. */
  installCore(core: CoreEntry): Promise<void>;
  /** True/false when Companion can say whether /roms/<dir>/<name> exists; null when it can't (older builds). */
  romExists(dir: string, name: string): Promise<boolean | null>;
  /** Upload the game into /roms/<dir>/ and insert it. Returns Companion's reply. */
  upload(dir: string, name: string, data: Uint8Array): Promise<string>;
  /**
   * Close FPGA-Companion's OSD menu. Companion saves an upload but skips inserting it while the menu is
   * open, and a freshly switched core comes up with it open. Best effort: errors are ignored.
   */
  hideOsd?(): Promise<void>;
}

export interface LoadGameOptions {
  core: CoreEntry;
  fileName: string;
  data: Uint8Array;
  board: BoardAccess;
  /** Core id this Loader last wrote to the board, for Companion builds that don't report the core. */
  lastWrittenId?: string;
  /** Asked before a core is replaced. Resolve false to stop. */
  confirmCoreSwitch(from: CoreCheck, to: CoreEntry): Promise<boolean>;
  onStatus?: (text: string) => void;
  /** Wait before the one retry of an upload that failed right after a core switch. Default 5000 ms. */
  retryDelayMs?: number;
}

export interface LoadGameResult {
  coreInstalled: boolean;
  /** BIOS reminders that didn't stop the load (flash slots can't be checked from here yet). */
  notes: string[];
  reply: string;
  /** Name the game was saved under in /roms/<core>/ (unsafe characters become "_"). */
  storedName: string;
  /** False when the file was already on the SD card and was not sent again (arcade games). */
  uploaded?: boolean;
}

export class LoadGameStopped extends Error {
  constructor(message: string, readonly reason: "cancelled" | "bios-missing") {
    super(message);
  }
}

export async function loadGame(opts: LoadGameOptions): Promise<LoadGameResult> {
  const { core, board } = opts;
  const say = opts.onStatus ?? (() => {});

  // BIOS files on the SD card are checked before anything changes on the
  // board: Companion answers /rom-exists whatever core runs, so a missing
  // SD-only BIOS stops the load without replacing the core first.
  const notes: string[] = [];
  for (const bios of core.bios.filter((b) => b.required && b.store !== "flash")) {
    const exists = await board.romExists(core.romDir, bios.sdFile!);
    if (exists === false && bios.store === "sd") {
      throw new LoadGameStopped(`${core.name} needs ${bios.sdFile} in /roms/${core.romDir}/ on the SD card first. ${bios.note ?? ""}`.trim(), "bios-missing");
    }
    if (exists === false) notes.push(`/roms/${core.romDir}/${bios.sdFile} isn't on the SD card, so ${core.name} will use the copy in flash if there is one.`);
    if (exists === null) notes.push(`This FPGA-Companion can't check the SD card for ${bios.sdFile}; update it to get that check.`);
  }
  for (const bios of core.bios.filter((b) => b.required && b.store === "flash")) {
    notes.push(`${core.name} needs its BIOS in flash (${bios.note ?? bios.slot}). If the game doesn't start, install it from BIOS / System ROMs.`);
  }

  say("Checking which core is on the board…");
  const check = checkRunningCore(await board.status(), core, opts.lastWrittenId);
  let coreInstalled = false;
  if (check.state !== "running") {
    if (!(await opts.confirmCoreSwitch(check, core))) throw new LoadGameStopped("Nothing was changed.", "cancelled");
    say(`Putting the ${core.name} core on the board…`);
    await board.installCore(core);
    coreInstalled = true;
  }

  if (board.hideOsd) await board.hideOsd().catch(() => {});
  const storedName = sdSafeFileName(opts.fileName);
  say(`Uploading ${opts.fileName}…`);
  let reply: string;
  try {
    reply = await board.upload(core.romDir, storedName, opts.data);
  } catch (err) {
    // Right after a core switch Companion can still be busy mounting the SD
    // card and drop the first upload ("fetch failed" on the bench). Wait,
    // close the OSD again and send it once more; a second failure is real.
    if (!coreInstalled) throw err;
    say("The board was still starting the new core, so I'm sending the game again…");
    await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 5000));
    if (board.hideOsd) await board.hideOsd().catch(() => {});
    reply = await board.upload(core.romDir, storedName, opts.data);
  }
  if (!coreInstalled && core.swapNote) notes.unshift(core.swapNote);
  return { coreInstalled, notes, reply, storedName };
}

// ---------------------------------------------------------------------------
// Arcade: MAME zip(s) in, /roms/arcade/<game>.rom on the card
// ---------------------------------------------------------------------------

export interface LoadArcadeGameOptions {
  /** The Arcade catalog entry. */
  core: CoreEntry;
  game: ArcadeGameEntry;
  /** The owner's MAME zip(s) for this game (a set can span several, e.g. Galaga's namco51 and namco54). */
  zips: ZipFile[];
  board: BoardAccess;
  lastWrittenId?: string;
  /** Asked before the game's core replaces the one on the board. `to` is the single-game core (id "arcade:<game>"). */
  confirmCoreSwitch(from: CoreCheck, to: CoreEntry): Promise<boolean>;
  onStatus?: (text: string) => void;
  retryDelayMs?: number;
  /** Send the .rom even when /roms/arcade/<game>.rom is already on the card. */
  replaceExisting?: boolean;
}

/**
 * Build the game's .rom from the zips, put the game's core on the board if it
 * isn't running, and save the .rom as /roms/arcade/<game>.rom. The ROM is built
 * before anything changes on the board, so missing files stop the load early.
 * A .rom that is already on the card is not sent again: the core starts it
 * from there by itself.
 */
export async function loadArcadeGame(opts: LoadArcadeGameOptions): Promise<LoadGameResult> {
  const { core, game, board } = opts;
  const say = opts.onStatus ?? (() => {});
  const recipe = arcadeRecipe(game);
  const storedName = recipe.rom_file;

  say(`Building ${storedName} from your zip…`);
  const rom = await buildArcadeRom(recipe, opts.zips);

  const target = arcadeGameCore(core, game);
  say("Checking which core is on the board…");
  const statusText = await board.status();
  let coreInstalled = false;
  if (checkRunningArcadeGame(statusText, game) !== "running") {
    const from = checkRunningCore(statusText, target, opts.lastWrittenId);
    if (!(await opts.confirmCoreSwitch(from, target))) throw new LoadGameStopped("Nothing was changed.", "cancelled");
    say(`Putting the ${game.name} core on the board…`);
    await board.installCore(target);
    coreInstalled = true;
  }

  const notes: string[] = [];
  const exists = await board.romExists(core.romDir, storedName);
  if (exists === true && !opts.replaceExisting) {
    notes.push(`/roms/${core.romDir}/${storedName} is already on the SD card, so it was not sent again${coreInstalled ? "; the core starts it by itself" : ""}. Send it again with the replace option if the ROM changed.`);
    return { coreInstalled, notes, reply: "", storedName, uploaded: false };
  }
  if (exists === null) notes.push("This FPGA-Companion can't say whether the .rom is already on the card, so it was sent again.");

  if (board.hideOsd) await board.hideOsd().catch(() => {});
  say(`Uploading ${storedName} (${rom.length} bytes)…`);
  let reply: string;
  try {
    reply = await board.upload(core.romDir, storedName, rom);
  } catch (err) {
    if (!coreInstalled) throw err;
    say("The board was still starting the new core, so I'm sending the game again…");
    await new Promise((r) => setTimeout(r, opts.retryDelayMs ?? 5000));
    if (board.hideOsd) await board.hideOsd().catch(() => {});
    reply = await board.upload(core.romDir, storedName, rom);
  }
  return { coreInstalled, notes, reply, storedName, uploaded: true };
}
