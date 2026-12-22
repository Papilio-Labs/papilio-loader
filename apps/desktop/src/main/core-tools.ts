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
  OTA_PORT,
  checkRunningCore,
  fetchDeviceStatusText,
  findCore,
  gameExtensions,
  identifyGame,
  needsSystemChoice,
  installCoreOverWifi,
  loadGame,
  matchRunningCore,
  parseCompanionFeatures,
  parseRunningCore,
  pickCoreRelease,
  prepareCoreBitstream,
  romExistsOta,
  hideOsdOta,
  LoadGameStopped,
  type CoreEntry,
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
    license: core.license,
    download_only: !core.preinstall,
  };
}

export function registerCoreTools(server: McpServer, deps: CoreToolDeps): void {
  const fetchFn = deps.fetchFn ?? fetch;
  const coreIds = CORE_CATALOG.cores.map((c) => c.id) as [string, ...string[]];

  server.tool(
    "list_cores",
    "List the Papilio Retrocade cores the Loader can put on a board: id, system name, game file extensions, the SD folder games go to (/roms/<core>/), BIOS needs (owner-supplied; flash slot or SD file) and licence.",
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

  server.tool(
    "load_game",
    "Load a game from this computer onto the board: works out the system from the file (or use core=), puts that core on first if another is running (only with allow_core_switch=true), checks its BIOS, then uploads the game to /roms/<core>/ on the SD card and inserts it. Game and BIOS files are the user's own; they go only to the board.",
    {
      ip: z.string().regex(IPV4, "Expected an IPv4 address such as 10.0.4.21"),
      file_path: z.string().min(1),
      core: z.enum(coreIds).optional().describe("Which system the game is for. Omit to detect it from the file."),
      allow_core_switch: z.boolean().default(false),
      http_port: z.number().int().min(1).max(65535).default(OTA_PORT),
    },
    async ({ ip, file_path, core: coreId, allow_core_switch, http_port }) => {
      try {
        const info = await stat(file_path);
        if (!info.isFile() || info.size === 0) throw new Error(`${file_path} is not a non-empty file.`);
        const data = new Uint8Array(await readFile(file_path));
        const fileName = path.basename(file_path);
        let core = coreId ? findCore(coreId) : undefined;
        if (!core) {
          const id = identifyGame(fileName, data);
          if (id.kind === "bios") return fail(`${fileName} is a system ROM (${id.rom.label}), not a game. Install it with the BIOS / System ROMs tools.`);
          if (id.kind === "unknown") return fail(id.reason);
          if (needsSystemChoice(id)) {
            return fail(`${fileName} could be for ${id.candidates.map((c) => c.core.id).join(" or ")}, and the file alone doesn't settle it. Ask the user which system, then call again with core=.`);
          }
          core = id.candidates[0].core;
        }
        const target = core;
        const steps: string[] = [];
        let blocked: string | null = null;
        const result = await loadGame({
          core: target,
          fileName,
          data,
          lastWrittenId: lastWritten.get(ip),
          onStatus: (t) => steps.push(t),
          confirmCoreSwitch: async (from) => {
            if (allow_core_switch) return true;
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
            upload: (dir, name, bytes) => postRomLoad({ ip, port: http_port, name, data: bytes as Uint8Array<ArrayBuffer>, dir, insert: true, run: true }),
          },
        }).catch((error) => {
          if (error instanceof LoadGameStopped && error.reason === "cancelled" && blocked) return null;
          throw error;
        });
        if (!result) {
          return text({ success: false, changed: false, needs_core_switch: true, running: blocked, core: target.id,
            note: `${target.name} isn't running (${blocked} is). Call again with allow_core_switch=true once the user agrees to replace it.` });
        }
        return text({ success: true, core: target.name, core_installed: result.coreInstalled, file: fileName, saved_as: `/roms/${target.romDir}/${result.storedName}`, bytes: data.length, notes: result.notes, steps, board_reply: result.reply.trim() });
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error), { ip, file_path });
      }
    }
  );
}
