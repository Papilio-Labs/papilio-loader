import { describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { findCore } from "../src/core-catalog.js";
import { loadGame, prepareCoreBitstream, LoadGameStopped, type BoardAccess } from "../src/game-load.js";

const status = (core?: string) =>
  ["FPGA Companion - Network Recovery", "PAPILIO_APP name=fpga_companion version=v2.2.11", core ?? "", "PAPILIO_FEATURES rom-load type core-info"].join("\r\n");

function fakeBoard(statusText: string, exists: boolean | null = true) {
  const board = {
    status: vi.fn(async () => statusText),
    installCore: vi.fn(async () => {}),
    romExists: vi.fn(async () => exists),
    upload: vi.fn(async (dir: string, name: string) => `ROM upload successful! -> /roms/${dir}/${name}`),
  } satisfies BoardAccess;
  return board;
}

const snes = findCore("snes")!;
const amiga = findCore("amiga")!;
const trs80 = findCore("trs80")!;
const game = new Uint8Array(16);

describe("loadGame", () => {
  it("uploads straight away when the core is already running", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0x00 name="SNES" version="1.0"'));
    const confirm = vi.fn(async () => true);
    const r = await loadGame({ core: snes, fileName: "zelda.sfc", data: game, board, confirmCoreSwitch: confirm });
    expect(r.coreInstalled).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(board.installCore).not.toHaveBeenCalled();
    expect(board.upload).toHaveBeenCalledWith("snes", "zelda.sfc", game);
  });

  it("asks, then puts the core on first when another core runs", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0x02 name="C64Nano"'));
    const confirm = vi.fn(async () => true);
    const r = await loadGame({ core: snes, fileName: "zelda.sfc", data: game, board, confirmCoreSwitch: confirm });
    expect(confirm).toHaveBeenCalledOnce();
    expect(board.installCore).toHaveBeenCalledWith(snes);
    expect(r.coreInstalled).toBe(true);
  });

  it("closes the OSD before the upload so Companion inserts the game", async () => {
    const order: string[] = [];
    const board = { ...fakeBoard(status('PAPILIO_CORE id=0x00 name="SNES"')), hideOsd: vi.fn(async () => { order.push("hide"); }) };
    board.upload.mockImplementation(async () => { order.push("upload"); return "ok"; });
    await loadGame({ core: snes, fileName: "z.sfc", data: game, board, confirmCoreSwitch: async () => true });
    expect(order).toEqual(["hide", "upload"]);
  });

  it("still uploads when closing the OSD fails", async () => {
    const board = { ...fakeBoard(status('PAPILIO_CORE id=0x00 name="SNES"')), hideOsd: vi.fn(async () => { throw new Error("no /type"); }) };
    await loadGame({ core: snes, fileName: "z.sfc", data: game, board, confirmCoreSwitch: async () => true });
    expect(board.upload).toHaveBeenCalled();
  });

  it("changes nothing when the owner says no", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0x02 name="C64Nano"'));
    await expect(loadGame({ core: snes, fileName: "z.sfc", data: game, board, confirmCoreSwitch: async () => false }))
      .rejects.toBeInstanceOf(LoadGameStopped);
    expect(board.installCore).not.toHaveBeenCalled();
    expect(board.upload).not.toHaveBeenCalled();
  });

  it("stops before the upload when an SD-only BIOS is missing", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0 name="TRS80Nano"'), false);
    const p = loadGame({ core: trs80, fileName: "ldos.dsk", data: game, board, confirmCoreSwitch: async () => true });
    await expect(p).rejects.toMatchObject({ reason: "bios-missing" });
    expect(board.romExists).toHaveBeenCalledWith("trs80", "level2.rom");
    expect(board.upload).not.toHaveBeenCalled();
  });

  it("checks an SD-only BIOS before replacing the core, so nothing changes when it's missing", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0x02 name="C64Nano"'), false);
    const confirm = vi.fn(async () => true);
    await expect(loadGame({ core: trs80, fileName: "ldos.dsk", data: game, board, confirmCoreSwitch: confirm }))
      .rejects.toMatchObject({ reason: "bios-missing" });
    expect(confirm).not.toHaveBeenCalled();
    expect(board.installCore).not.toHaveBeenCalled();
  });

  it("only notes a missing SD Kickstart, since the Amiga falls back to flash", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0x04 name="NanoMig"'), false);
    const r = await loadGame({ core: amiga, fileName: "wb.adf", data: game, board, confirmCoreSwitch: async () => true });
    expect(r.notes.join(" ")).toMatch(/kick\.rom/);
    expect(board.upload).toHaveBeenCalled();
  });

  it("uses the last core this Loader wrote on Companion builds without PAPILIO_CORE", async () => {
    const board = fakeBoard(status());
    const confirm = vi.fn(async () => true);
    await loadGame({ core: snes, fileName: "z.sfc", data: game, board, lastWrittenId: "snes", confirmCoreSwitch: confirm });
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe("loadGame retry after a core switch", () => {
  it("sends the game again once when the first upload right after a switch fails", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0x02 name="C64Nano"'));
    board.upload.mockRejectedValueOnce(new Error("fetch failed"));
    const res = await loadGame({ core: snes, fileName: "zelda.sfc", data: game, board, confirmCoreSwitch: async () => true, retryDelayMs: 0 });
    expect(board.upload).toHaveBeenCalledTimes(2);
    expect(res.coreInstalled).toBe(true);
  });

  it("gives up after the second failure", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0x02 name="C64Nano"'));
    board.upload.mockRejectedValue(new Error("fetch failed"));
    await expect(loadGame({ core: snes, fileName: "zelda.sfc", data: game, board, confirmCoreSwitch: async () => true, retryDelayMs: 0 })).rejects.toThrow("fetch failed");
    expect(board.upload).toHaveBeenCalledTimes(2);
  });

  it("doesn't retry when the core was already running", async () => {
    const board = fakeBoard(status('PAPILIO_CORE id=0x00 name="SNES" version="1.0"'));
    board.upload.mockRejectedValue(new Error("fetch failed"));
    await expect(loadGame({ core: snes, fileName: "zelda.sfc", data: game, board, confirmCoreSwitch: async () => true, retryDelayMs: 0 })).rejects.toThrow();
    expect(board.upload).toHaveBeenCalledTimes(1);
  });

  it("reminds Mac owners to reset when the disk goes into a Mac that was already running", async () => {
    const mac = findCore("macplus")!;
    const board = fakeBoard(status(`PAPILIO_CORE id=0x${mac.companion.coreId.toString(16).padStart(2, "0")} name="${mac.companion.xmlName}"`));
    const r = await loadGame({ core: mac, fileName: "System 6.dsk", data: game, board, confirmCoreSwitch: async () => true });
    expect(r.coreInstalled).toBe(false);
    expect(r.notes.join(" ")).toContain("Reset in the OSD");
  });
});

describe("prepareCoreBitstream", () => {
  const bin = new Uint8Array(1024).fill(0x11);
  bin.fill(0xff, 0, 22); bin[22] = 0xa5; bin[23] = 0xc3;
  const sha = createHash("sha256").update(bin).digest("hex");

  it("accepts a bitstream that matches its manifest entry", async () => {
    expect(await prepareCoreBitstream({ id: "snes", available: true, size: bin.length, sha256: sha }, bin)).toEqual(bin);
  });

  it("refuses a download with the wrong size or checksum", async () => {
    await expect(prepareCoreBitstream({ id: "snes", available: true, size: 5 }, bin)).rejects.toThrow(/bytes/);
    await expect(prepareCoreBitstream({ id: "snes", available: true, sha256: "00" }, bin)).rejects.toThrow(/checksum/);
  });

  it("refuses something that isn't a bitstream", async () => {
    await expect(prepareCoreBitstream({ id: "snes", available: true }, new Uint8Array(1024))).rejects.toThrow(/Gowin/);
  });
});
