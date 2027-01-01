// core-tools.ts — MCP tools for Retrocade cores: list them, see which one is
// running, put one on the board, and load a game (putting the right core on
// first). Same logic as the web "Cores and games" page (flasher-core's
// core-catalog.ts and game-load.ts); the desktop app downloads core files
// straight from each core's GitHub release.
//
// Writing a core replaces the one on the board, so install_core and
// load_game only do it when allow_core_switch is true. Without it they
// report what would change and leave the board alone.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { postRomLoad } from "./board-tools.js";
import {
  CORE_CATALOG,
  allCoreVersions,
  OTA_PORT,
  checkRunningCore,
  fetchDeviceStatusText,
  findCore,
  gameExtensions,
  identifyGame,
  identifyArcadeZips,
  identifyZip,
  identifyGzip,
  archiveKind,
  type ZipIdentity,
  needsSystemChoice,
  loadArcadeGame,
  arcadeGames,
  readZip,
  installCoreOverWifi,
  loadGame,
  matchRunningCore,
  runningVersionOf,
  parseCompanionFeatures,
  parseRunningCore,
  pickCoreRelease,
  prepareCoreBitstream,
  romExistsOta,
  hideOsdOta,
  LoadGameStopped,
  type CoreEntry,
  type ZipFile,
  type GithubRelease,
  type OtaPoster,
} from "@papilio-loader/flasher-core";

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}
function fail(message: string, extra: Record<string, unknown> = {}) {
  return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ success: false, error: message, ...extra }, null, 2) }] };
}

export interface CoreToolDeps {
  poster: OtaPoster;
  /** Fetch used for GitHub and the board; injectable for tests. */
  fetchFn?: typeof fetch;
}

/** The core id this app last wrote to each board IP, for Companion builds that don't report the core. */
const lastWritten = new Map<string, string>();

async function downloadCore(core: CoreEntry, fetchFn: typeof fetch): Promise<{ bitstream: Uint8Array; release: string }> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "papilio-loader" };
  const res = await fetchFn(`https://api.github.com/repos/${core.repo}/releases?per_page=30`, { headers });
  if (!res.ok) throw new Error(`Couldn't list ${core.name} releases (HTTP ${res.status}).`);
  const { release, url } = pickCoreRelease(core, (await res.json()) as GithubRelease[]);
  if (!release.available || !url) throw new Error(`The ${core.name} core isn't available: ${release.reason}.`);
  const file = await fetchFn(url);
  if (!file.ok) throw new Error(`Download of ${release.fileName} failed (HTTP ${file.status}).`);
  const bitstream = await prepareCoreBitstream(release, new Uint8Array(await file.arrayBuffer()));
  return { bitstream, release: release.release! };
}

function coreSummary(core: CoreEntry) {
  return {
    id: core.id,
    name: core.name,
    repo: core.repo,
    game_extensions: gameExtensions(core),
    sd_folder: `/roms/${core.romDir}/`,
    bios: core.bios.map((b) => ({ needed: b.required, where: b.store, slot: b.slot, sd_file: b.sdFile, free_alternative: b.free, note: b.note })),
    ...(core.arcade ? { arcade_games: arcadeGames(core).map((g) => ({ id: g.id, name: g.name, rom_file: `/roms/${core.romDir}/${g.id}.rom` })), note: "Give load_game the game's MAME zip (and extra_files for sets split over several zips, e.g. Galaga's namco51.zip and namco54.zip)." } : { note: "load_game also takes this core's games zipped (.zip, and .gz/.adz for Amiga disks): the game inside is unpacked and loaded." }),
    ...(core.variants ? { default_version: core.variantLabel, other_versions: core.variants.map((v) => ({ id: v.id, label: v.label, note: v.note })) } : {}),
    license: core.license,
    download_only: !core.preinstall,
  };
}

export function registerCoreTools(server: McpServer, deps: CoreToolDeps): void {
  const fetchFn = deps.fetchFn ?? fetch;
  const coreIds = allCoreVersions().map((c) => c.id) as [string, ...string[]];

  async function loadArcadeFromZips(a: { ip: string; files: string[]; gameId?: string; replaceExisting: boolean; allowSwitch: boolean; httpPort: number }) {
    const core = findCore("arcade")!;
    const zips: ZipFile[] = [];
    for (const f of a.files) {
      const info = await stat(f);
      if (!info.isFile() || info.size === 0) throw new Error(`${f} is not a non-empty file.`);
      try { zips.push(readZip(new Uint8Array(await readFile(f)))); } catch (e) { throw new Error(`${path.basename(f)}: ${e instanceof Error ? e.message : e}`); }
    }
    const id = identifyArcadeZips(zips);
    if (id.kind !== "game") return fail(id.kind === "unknown" ? id.reason : "Not a game.");
    const options = id.candidates.filter((c) => c.arcade);
    const pick = a.gameId ? options.find((c) => c.arcade!.game.id === a.gameId) : options.length === 1 || options[0].confidence !== options[1].confidence ? options[0] : undefined;
    if (!pick) {
      return fail(a.gameId ? `These zips don't contain ${a.gameId}.` : `These zips fit more than one game (${options.map((c) => c.arcade!.game.id).join(", ")}). Ask the user which, then call again with game=.`);
    }
    const game = pick.arcade!.game;
    const steps: string[] = [];
    let blocked: string | null = null;
    const result = await loadArcadeGame({
      core, game, zips,
      lastWrittenId: lastWritten.get(a.ip),
      replaceExisting: a.replaceExisting,
      onStatus: (t) => steps.push(t),
      confirmCoreSwitch: async (from) => {
        if (a.allowSwitch) return true;
        blocked = from.state === "other" ? (from.core?.name ?? from.running.name ?? `core ID ${from.running.coreId}`) : "an unknown core";
        return false;
      },
      board: {
        status: () => fetchDeviceStatusText(a.ip, a.httpPort, 3000),
        installCore: async (c) => {
          const { bitstream } = await downloadCore(c, fetchFn);
          await installCoreOverWifi({ ip: a.ip, bitstream, poster: deps.poster, port: a.httpPort, onStatus: (t) => steps.push(t) });
          lastWritten.set(a.ip, c.id);
        },
        romExists: (dir, name) => romExistsOta(a.ip, dir, name, a.httpPort),
        hideOsd: () => hideOsdOta(a.ip, a.httpPort),
        upload: (dir, name, bytes) => postRomLoad({ ip: a.ip, port: a.httpPort, name, data: bytes as Uint8Array<ArrayBuffer>, dir, insert: true, run: true }),
      },
    }).catch((error) => {
      if (error instanceof LoadGameStopped && error.reason === "cancelled" && blocked) return null;
      throw error;
    });
    if (!result) {
      return text({ success: false, changed: false, needs_core_switch: true, running: blocked, core: `arcade:${game.id}`,
        note: `${game.name} isn't running (${blocked} is). Call again with allow_core_switch=true once the user agrees to replace it.` });
    }
    return text({ success: true, game: game.name, core_installed: result.coreInstalled, uploaded: result.uploaded, saved_as: `/roms/${core.romDir}/${result.storedName}`, notes: result.notes, steps, board_reply: result.reply.trim() });
  }

  server.tool(
    "list_cores",
    "List the Papilio Retrocade cores the Loader can put on a board: id, system name, game file extensions (the games can also be zipped: .zip, and .gz/.adz), the SD folder games go to (/roms/<core>/), BIOS needs (owner-supplied; flash slot or SD file) and licence.",
    {},
    async () => text({ cores: CORE_CATALOG.cores.map(coreSummary) })
  );

  server.tool(
    "get_running_core",
    "Ask a board's FPGA-Companion which core is running (the PAPILIO_CORE line of its status page on port 3232). On Companion builds without that line, reports the core this app last wrote to the board, if any.",
    { ip: z.string().regex(IPV4, "Expected an IPv4 address such as 10.0.4.21"), http_port: z.number().int().min(1).max(65535).default(OTA_PORT) },
    async ({ ip, http_port }) => {
      try {
        const status = await fetchDeviceStatusText(ip, http_port, 3000);
        const running = parseRunningCore(status);
        const core = running ? matchRunningCore(running) : undefined;
        const remembered = lastWritten.get(ip);
        return text({
          ip,
          companion_features: parseCompanionFeatures(status),
          reported: running ?? null,
          core: core ? { id: core.id, name: core.name } : null,
          ...(running ? {} : { note: "This FPGA-Companion doesn't report the running core.", last_written_by_this_app: remembered ?? null }),
        });
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error), { ip });
      }
    }
  );

  server.tool(
    "install_core",
    "Put a core on the board over WiFi: download its latest release, check it, switch the board to the ESP bootloader, write it to FPGA flash and bring FPGA-Companion back. This replaces the core on the board, so it only writes when allow_core_switch is true; otherwise it reports what would change.",
    {
      ip: z.string().regex(IPV4, "Expected an IPv4 address such as 10.0.4.21"),
      core: z.enum(coreIds),
      allow_core_switch: z.boolean().default(false),
      http_port: z.number().int().min(1).max(65535).default(OTA_PORT),
    },
    async ({ ip, core: coreId, allow_core_switch, http_port }) => {
      const core = findCore(coreId)!;
      try {
        const status = await fetchDeviceStatusText(ip, http_port, 3000).catch(() => "");
        const check = checkRunningCore(status, core, lastWritten.get(ip));
        if (check.state === "running") return text({ success: true, changed: false, note: `${core.name} is already running.` });
        if (!allow_core_switch) {
          return text({ success: false, changed: false, needs_core_switch: true,
            running: check.state === "other" ? (check.core?.name ?? check.running.name ?? `core ID ${check.running.coreId}`) : "unknown",
            note: `Writing ${core.name} replaces the core on the board. Call again with allow_core_switch=true once the user agrees.` });
        }
        const { bitstream, release } = await downloadCore(core, fetchFn);
        const steps: string[] = [];
        await installCoreOverWifi({ ip, bitstream, poster: deps.poster, port: http_port, onStatus: (t) => steps.push(t) });
        lastWritten.set(ip, core.id);
        return text({ success: true, changed: true, core: core.name, release, bytes: bitstream.length, steps });
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error), { ip, core: coreId });
      }
    }
  );

  /** Put a game file (already unpacked) on the board through loadGame: shared by plain files, zips and gzips. */
  async function loadOnBoard(a: {
    ip: string; httpPort: number; allowSwitch: boolean; core: CoreEntry; fileName: string; data: Uint8Array;
    extraDisks?: { fileName: string; data: Uint8Array }[]; source?: string;
  }) {
    const { ip, httpPort: http_port, core: target } = a;
    const steps: string[] = [];
    let blocked: string | null = null;
    const result = await loadGame({
      core: target,
      fileName: a.fileName,
      data: a.data,
      extraDisks: a.extraDisks,
      lastWrittenId: lastWritten.get(ip),
      onStatus: (t) => steps.push(t),
      confirmCoreSwitch: async (from) => {
        if (a.allowSwitch) return true;
        blocked = from.state === "other" ? (from.core?.name ?? from.running.name ?? `core ID ${from.running.coreId}`) : "an unknown core";
        return false;
      },
      board: {
        status: () => fetchDeviceStatusText(ip, http_port, 3000),
        installCore: async (c) => {
          const { bitstream } = await downloadCore(c, fetchFn);
          await installCoreOverWifi({ ip, bitstream, poster: deps.poster, port: http_port, onStatus: (t) => steps.push(t) });
          lastWritten.set(ip, c.id);
        },
        romExists: (dir, name) => romExistsOta(ip, dir, name, http_port),
        hideOsd: () => hideOsdOta(ip, http_port),
        // postRomLoad sizes its timeout to the board's ~23 KB/s SD writes.
        upload: (dir, name, bytes, o) => postRomLoad({ ip, port: http_port, name, data: bytes as Uint8Array<ArrayBuffer>, dir, insert: o?.insert !== false, run: o?.insert !== false }),
      },
    }).catch((error) => {
      if (error instanceof LoadGameStopped && error.reason === "cancelled" && blocked) return null;
      throw error;
    });
    if (!result) {
      return text({ success: false, changed: false, needs_core_switch: true, running: blocked, core: target.id,
        note: `${target.name} isn't running (${blocked} is). Call again with allow_core_switch=true once the user agrees to replace it.` });
    }
    return text({
      success: true, core: target.name, core_installed: result.coreInstalled,
      file: a.fileName, ...(a.source ? { from_zip: a.source } : {}),
      saved_as: `/roms/${target.romDir}/${result.storedName}`,
      ...(result.extraStored ? { other_disks_saved_as: result.extraStored.map((n) => `/roms/${target.romDir}/${n}`) } : {}),
      bytes: a.data.length, notes: result.notes, steps, board_reply: result.reply.trim(),
    });
  }

  /** Which core a zipped or gzipped game goes to; a string is the reason it can't be decided. */
  function coreForArchived(id: ZipIdentity, coreId: string | undefined, ip: string, httpPort: number): Promise<CoreEntry | string> {
    return (async () => {
      const wanted = coreId ? findCore(coreId) : undefined;
      const wantedBase = wanted ? (wanted.variantOf ?? wanted.id) : undefined;
      if (id.kind === "disks") {
        if (wantedBase && wantedBase !== id.core.id) return `This zip holds ${id.core.name} disks, not ${wanted!.name}. Call again without core=, or with core=${id.core.id}.`;
        return wanted ?? runningVersionOf(id.core, await fetchDeviceStatusText(ip, httpPort, 3000).catch(() => ""), lastWritten.get(ip));
      }
      if (id.kind !== "game" || id.identity.kind !== "game") return "Not a game.";
      const cands = id.identity.candidates;
      if (wanted) {
        if (!cands.some((c) => c.core.id === wantedBase)) return `${id.innerName} is for ${cands.map((c) => c.core.name).join(" or ")}, not ${wanted.name}. Call again without core=, or with core=${cands[0].core.id}.`;
        return wanted;
      }
      if (needsSystemChoice(id.identity)) {
        return `${id.innerName} could be for ${cands.map((c) => c.core.id).join(" or ")}, and the file alone doesn't settle it. Ask the user which system, then call again with core=.`;
      }
      return runningVersionOf(cands[0].core, await fetchDeviceStatusText(ip, httpPort, 3000).catch(() => ""), lastWritten.get(ip));
    })();
  }

  server.tool(
    "load_game",
    "Load a game from this computer onto the board: works out the system from the file (or use core=), puts that core on first if another is running (only with allow_core_switch=true), checks its BIOS, then uploads the game to /roms/<core>/ on the SD card and inserts it. Games can be zipped for every core (.zip; .gz and Amiga .adz too): the game inside is unpacked here, its header checked like a loose file, and only the unpacked game goes to the board. A zip with several disks of one game (Disk 1, Disk 2...) loads all of them with Disk 1 inserted and the rest saved for swapping in the OSD; a zip with several different games lists them and needs inner_file= to pick one. Arcade games are MAME zips. Game and BIOS files are the user's own; they go only to the board.",
    {
      ip: z.string().regex(IPV4, "Expected an IPv4 address such as 10.0.4.21"),
      file_path: z.string().min(1),
      core: z.enum(coreIds).optional().describe("Which system the game is for. Omit to detect it from the file."),
      inner_file: z.string().optional().describe("Zips only: the game inside the zip, by path or file name, when the zip holds several games (the answer to a first call lists them). Not for arcade sets, which stay zipped."),
      extra_files: z.array(z.string().min(1)).optional().describe("Arcade only: more MAME zips of the same game (Galaga also needs namco51.zip and namco54.zip)."),
      zip_entry: z.string().optional().describe("Same as inner_file (kept for callers that already use it): the name of the game to load from a zip with several."),
      game: z.string().optional().describe("Arcade only: the game id (e.g. pacman) when the zips fit more than one game."),
      replace_existing: z.boolean().default(false).describe("Arcade only: send the .rom again even if /roms/arcade/<game>.rom is already on the card."),
      allow_core_switch: z.boolean().default(false),
      http_port: z.number().int().min(1).max(65535).default(OTA_PORT),
    },
    async ({ ip, file_path, core: coreId, inner_file, extra_files, zip_entry, game: gameId, replace_existing, allow_core_switch, http_port }) => {
      try {
        const info = await stat(file_path);
        if (!info.isFile() || info.size === 0) throw new Error(`${file_path} is not a non-empty file.`);
        const data = new Uint8Array(await readFile(file_path));
        const fileName = path.basename(file_path);
        const arcadeArgs = { ip, files: [file_path, ...(extra_files ?? [])], gameId, replaceExisting: replace_existing, allowSwitch: allow_core_switch, httpPort: http_port };
        if (coreId === "arcade") return await loadArcadeFromZips(arcadeArgs);

        const archive = archiveKind(fileName);
        if (archive) {
          let id: ZipIdentity;
          if (archive === "gzip") {
            id = await identifyGzip(fileName, data);
          } else {
            const zips: ZipFile[] = [];
            for (const f of [file_path, ...(extra_files ?? [])]) {
              const bytes = f === file_path ? data : new Uint8Array(await readFile(f));
              try { zips.push(readZip(bytes)); } catch (e) { throw new Error(`${path.basename(f)}: ${e instanceof Error ? e.message : e}`); }
            }
            id = await identifyZip(fileName, zips, { innerFile: inner_file ?? zip_entry, forCore: coreId ? findCore(coreId) : undefined });
          }
          if (id.kind === "arcade") {
            if (coreId) return fail(`${fileName} holds an arcade game, not ${findCore(coreId)?.name ?? coreId}. Call again without core=.`, { ip, file_path });
            return await loadArcadeFromZips(arcadeArgs);
          }
          if (id.kind === "unknown") return fail(id.reason, { ip, file_path });
          if (id.kind === "bios") return fail(`${id.innerName} in ${fileName} is a system ROM (${id.rom.label}), not a game. Install it with the BIOS / System ROMs tools.`, { ip, file_path });
          if (id.kind === "choose") {
            return fail(id.reason, {
              ip, file_path, needs_inner_file: true,
              files: id.options.map((o) => ({ inner_file: o.entry, bytes: o.size, systems: o.coreIds })),
              note: "Ask the user which one, then call again with inner_file= (zip_entry= works too).",
            });
          }
          const target = await coreForArchived(id, coreId, ip, http_port);
          if (typeof target === "string") return fail(target, { ip, file_path });
          if (id.kind === "disks") {
            const [d1, ...rest] = id.disks;
            return await loadOnBoard({ ip, httpPort: http_port, allowSwitch: allow_core_switch, core: target, fileName: path.basename(d1.innerName), data: d1.data, extraDisks: rest.map((d) => ({ fileName: path.basename(d.innerName), data: d.data })), source: fileName });
          }
          return await loadOnBoard({ ip, httpPort: http_port, allowSwitch: allow_core_switch, core: target, fileName: path.basename(id.innerName), data: id.data, source: fileName });
        }

        let core = coreId ? findCore(coreId) : undefined;
        if (!core) {
          const id = identifyGame(fileName, data);
          if (id.kind === "bios") return fail(`${fileName} is a system ROM (${id.rom.label}), not a game. Install it with the BIOS / System ROMs tools.`);
          if (id.kind === "unknown") return fail(id.reason);
          if (needsSystemChoice(id)) {
            return fail(`${fileName} could be for ${id.candidates.map((c) => c.core.id).join(" or ")}, and the file alone doesn't settle it. Ask the user which system, then call again with core=.`);
          }
          // A game for a system that has more than one core version goes to the version that is already running.
          const status = await fetchDeviceStatusText(ip, http_port, 3000).catch(() => "");
          core = runningVersionOf(id.candidates[0].core, status, lastWritten.get(ip));
        }
        return await loadOnBoard({ ip, httpPort: http_port, allowSwitch: allow_core_switch, core, fileName, data });
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error), { ip, file_path });
      }
    }
  );
}
