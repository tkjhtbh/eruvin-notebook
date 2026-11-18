import { describe, expect, it } from "vitest";
import { pngDimensionsForViewBox, WORD_PNG_LONG_EDGE } from "./pngExport";

describe("Word PNG dimensions", () => {
  it("uses 300 DPI with a 150 mm long edge and preserves aspect ratio", () => {
    expect(WORD_PNG_LONG_EDGE).toBe(1772);
    expect(pngDimensionsForViewBox(4, 2)).toEqual({ width: 1772, height: 886 });
  });

  it("rejects empty and invalid view boxes", () => {
    expect(() => pngDimensionsForViewBox(0, 2)).toThrow("מידות התרשים");
    expect(() => pngDimensionsForViewBox(Number.NaN, 2)).toThrow("מידות התרשים");
  });
});
