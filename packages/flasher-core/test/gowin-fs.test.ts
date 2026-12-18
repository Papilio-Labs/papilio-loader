import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isFpgaBitstreamFilename, isGowinFsText, normalizeFpgaImage, parseGowinFs } from "../src/gowin-fs.js";
import { detectBinaryImageType } from "../src/image-type.js";

function gowinBinSample(): Uint8Array {
  const data = new Uint8Array(32);
  data.fill(0xff, 0, 22);
  data[22] = 0xa5;
  data[23] = 0xc3;
  for (let i = 24; i < 32; i++) data[i] = i * 7;
  return data;
}

function toBits(byte: number): string {
  return byte.toString(2).padStart(8, "0");
}

/** Render bytes the way Gowin writes a .fs: comment header, then lines of bits. */
function toFs(data: Uint8Array, bytesPerLine = 4, lineEnd = "\n"): string {
  const lines = [
    "//Copyright (C)2014-2024 Gowin Semiconductor Corporation.",
    "//All rights reserved.",
    "//Part Number: GW2A-LV18PG256C8/I7",
    "//Device: GW2A-18C",
    "//Created Time: Fri Dec 18 09:00:00 2026",
  ];
  for (let i = 0; i < data.length; i += bytesPerLine) {
    lines.push(Array.from(data.subarray(i, i + bytesPerLine), toBits).join(""));
  }
  return lines.join(lineEnd) + lineEnd;
}

const encode = (text: string) => new TextEncoder().encode(text);

describe("Gowin .fs bitstreams", () => {
  it("packs a .fs into the same bytes as the matching .bin", () => {
    const bin = gowinBinSample();
    const packed = parseGowinFs(toFs(bin));

    expect(Array.from(packed)).toEqual(Array.from(bin));
    expect(detectBinaryImageType(packed)).toBe("fpga");
  });

  it("handles Windows line endings, a byte order mark and trailing blank lines", () => {
    const bin = gowinBinSample();
    const text = "\ufeff" + toFs(bin, 8, "\r\n") + "\r\n\r\n";

    expect(Array.from(parseGowinFs(encode(text)))).toEqual(Array.from(bin));
  });

  it("packs bits across line breaks when a line isn't a whole number of bytes", () => {
    expect(Array.from(parseGowinFs("//x\n1010\n0101\n11110000\n"))).toEqual([0xa5, 0xf0]);
  });

  it("rejects characters other than 0 and 1 and names the line", () => {
    expect(() => parseGowinFs("//header\n11111111\n1111x111\n")).toThrow(/Line 3/);
  });

  it("rejects a bit count that isn't a whole number of bytes", () => {
    expect(() => parseGowinFs("//header\n111111111\n")).toThrow(/whole number of bytes/);
  });

  it("rejects a file with only comments", () => {
    expect(() => parseGowinFs("//only a header\n\n")).toThrow(/no bitstream data/);
  });

  it("tells .fs text apart from binary images", () => {
    expect(isGowinFsText(encode(toFs(gowinBinSample())))).toBe(true);
    expect(isGowinFsText(encode("\r\n  11111111\n"))).toBe(true);
    expect(isGowinFsText(gowinBinSample())).toBe(false);
    expect(isGowinFsText(new Uint8Array([0xe9, 0x03]))).toBe(false);
    expect(isGowinFsText(encode("/not-a-comment"))).toBe(false);
    expect(isGowinFsText(new Uint8Array())).toBe(false);
  });

  it("converts .fs and leaves .bin untouched", () => {
    const bin = gowinBinSample();

    expect(normalizeFpgaImage(bin)).toBe(bin);
    expect(Array.from(normalizeFpgaImage(encode(toFs(bin))))).toEqual(Array.from(bin));
  });

  it("accepts .bin and .fs file names", () => {
    expect(isFpgaBitstreamFilename("core.bin")).toBe(true);
    expect(isFpgaBitstreamFilename("impl/pnr/project.FS")).toBe(true);
    expect(isFpgaBitstreamFilename("core.fs.txt")).toBe(false);
  });
});

describe("parseGowinFs on a full-size bitstream", () => {
  it("packs a .fs made from a real 900 KB .bin back to the same bytes", () => {
    const bin = new Uint8Array(readFileSync(new URL("../../../testing/fpga_gateware_hdmi_test.bin", import.meta.url)));
    const packed = parseGowinFs(toFs(bin, 232));
    expect(packed.length).toBe(bin.length);
    expect(Buffer.from(packed).equals(Buffer.from(bin))).toBe(true);
    expect(detectBinaryImageType(packed)).toBe("fpga");
  });
});
