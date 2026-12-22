import { describe, it, expect } from "vitest";
import { sdSafeFileName } from "../src/rom-name.js";

describe("sdSafeFileName", () => {
  it("keeps names that need no URL encoding", () => {
    expect(sdSafeFileName("pitfall.a26")).toBe("pitfall.a26");
    expect(sdSafeFileName("Final_Fantasy_V-(J).sfc")).toBe("Final_Fantasy_V-(J).sfc");
  });
  it("turns spaces and other unsafe characters into single underscores", () => {
    expect(sdSafeFileName("Super Mario Bros. (World).nes")).toBe("Super_Mario_Bros._(World).nes");
    expect(sdSafeFileName("Zelda [!] & Link, v1.1.sfc")).toBe("Zelda_!_Link_v1.1.sfc");
  });
  it("drops accents and paths, keeps the extension", () => {
    expect(sdSafeFileName("C:\\games\\Pokémon Rouge.gb")).toBe("Pokemon_Rouge.gb");
    expect(sdSafeFileName("???.d64")).toBe("game.d64");
  });
  it("never needs encoding", () => {
    for (const n of ["a b.sfc", "x%28y%29.nes", "ü+ö=ä.adf"]) {
      const safe = sdSafeFileName(n);
      expect(encodeURIComponent(safe)).toBe(safe);
      expect(safe).not.toMatch(/\.\./);
    }
  });
});
