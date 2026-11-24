import { describe, expect, it } from "vitest";
import { paintPngBackground, pngDimensionsForViewBox, setPng300DpiMetadata, WORD_PNG_LONG_EDGE } from "./pngExport";

function pngChunk(type: string, data: number[] = []): number[] {
  return [0, 0, 0, data.length, ...[...type].map((character) => character.charCodeAt(0)), ...data, 0, 0, 0, 0];
}

function chunksOf(png: Uint8Array): Array<{ type: string; data: Uint8Array }> {
  const chunks = [];
  for (let offset = 8; offset < png.length;) {
    const length = new DataView(png.buffer, png.byteOffset + offset, 4).getUint32(0);
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    chunks.push({ type, data: png.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
  }
  return chunks;
}

describe("Word PNG dimensions", () => {
  it("uses 300 DPI with a 150 mm long edge and preserves aspect ratio", () => {
    expect(WORD_PNG_LONG_EDGE).toBe(1772);
    expect(pngDimensionsForViewBox(4, 2)).toEqual({ width: 1772, height: 886 });
  });

  it("keeps a compact 48 mm inline PNG at 300 DPI", () => {
    expect(pngDimensionsForViewBox(4, 2, 48)).toEqual({ width: 567, height: 284 });
  });

  it("rejects empty and invalid view boxes", () => {
    expect(() => pngDimensionsForViewBox(0, 2)).toThrow("מידות התרשים");
    expect(() => pngDimensionsForViewBox(Number.NaN, 2)).toThrow("מידות התרשים");
  });

  it("paints a white background by default and keeps transparent PNGs clear", () => {
    const calls: unknown[][] = [];
    const context = { fillStyle: "", fillRect: (...args: [number, number, number, number]) => calls.push(args) };
    paintPngBackground(context, 100, 50, "white");
    expect(context.fillStyle).toBe("#ffffff");
    expect(calls).toEqual([[0, 0, 100, 50]]);
    paintPngBackground(context, 100, 50, "transparent");
    expect(calls).toHaveLength(1);
  });

  it("writes one 300 DPI pHYs chunk before image data", () => {
    const input = new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10,
      ...pngChunk("IHDR", Array(13).fill(0)),
      ...pngChunk("IDAT", [1, 2, 3]),
      ...pngChunk("IEND"),
    ]);
    const chunks = chunksOf(setPng300DpiMetadata(input));
    expect(chunks.map((chunk) => chunk.type)).toEqual(["IHDR", "pHYs", "IDAT", "IEND"]);
    expect(chunks.filter((chunk) => chunk.type === "pHYs")).toHaveLength(1);
    const phys = chunks.find((chunk) => chunk.type === "pHYs")!.data;
    const view = new DataView(phys.buffer, phys.byteOffset, phys.byteLength);
    expect(view.getUint32(0)).toBe(11_811);
    expect(view.getUint32(4)).toBe(11_811);
    expect(phys[8]).toBe(1);
  });

  it("rejects malformed PNG data instead of exporting it", () => {
    expect(() => setPng300DpiMetadata(new Uint8Array([1, 2, 3]))).toThrow("PNG");
  });
});
