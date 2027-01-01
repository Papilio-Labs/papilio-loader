// Fails when an app icon is missing a size or the config points at a missing
// file. Rebuild the icons with: python3 apps/desktop/scripts/make-icons.py
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(appDir, rel));
const pngWidth = (data: Buffer) => data.readUInt32BE(16);

describe("desktop app icons", () => {
  it("icon.ico has every Windows size", () => {
    const ico = read("build/icon.ico");
    const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
      const offset = ico.readUInt32LE(6 + i * 16 + 12);
      return pngWidth(ico.subarray(offset));
    });
    expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256]);
  });

  it("icon.icns goes from 16 to 1024 px", () => {
    const icns = read("build/icon.icns");
    expect(icns.toString("ascii", 0, 4)).toBe("icns");
    expect(icns.readUInt32BE(4)).toBe(icns.length);
    const tags: string[] = [];
    for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) tags.push(icns.toString("ascii", at, at + 4));
    expect(tags).toEqual(["is32", "s8mk", "il32", "l8mk", "ic11", "ic12", "ic07", "ic13", "ic08", "ic14", "ic09", "ic10"]);
  });

  it("Linux and tray icons exist at the size in their name", () => {
    for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) expect(pngWidth(read(`build/icons/${size}x${size}.png`))).toBe(size);
    const tray = { "tray.png": 16, "tray@1.25x.png": 20, "tray@1.5x.png": 24, "tray@2x.png": 32, "trayTemplate.png": 18, "trayTemplate@2x.png": 36, "tray-linux.png": 32 };
    for (const [file, size] of Object.entries(tray)) expect(pngWidth(read(`build/tray/${file}`))).toBe(size);
  });

  it("the pages' logo and favicon files ship with the app", () => {
    for (const file of ["favicon.ico", "images/favicon-192.png", "images/apple-touch-icon.png"]) {
      expect(existsSync(path.join(appDir, "../web", file))).toBe(true);
    }
  });
});
