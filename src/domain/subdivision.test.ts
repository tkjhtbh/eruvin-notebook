import { describe, expect, it } from "vitest";
import { createSplitCell } from "./subdivision";

describe("fractional cell splits", () => {
  it("creates exact vertical thirds with one built third and two open thirds", () => {
    const cell = createSplitCell(-2, 5, 3, 1, "vertical", "start");
    expect(cell.regions).toHaveLength(3);
    expect(cell.regions.map((region) => region.typeId)).toEqual(["built", "open", "open"]);
    expect(cell.regions[0]!.xEnd).toEqual({ n: 1, d: 3 });
    expect(cell.regions[2]!.xStart).toEqual({ n: 2, d: 3 });
  });

  it("supports horizontal strips and built parts at the end", () => {
    const cell = createSplitCell(1, 2, 4, 1, "horizontal", "end");
    expect(cell.regions.map((region) => region.typeId)).toEqual(["open", "open", "open", "built"]);
    expect(cell.regions[3]!.yStart).toEqual({ n: 3, d: 4 });
  });

  it("reduces slider ratios to their simplest exact fraction", () => {
    const cell = createSplitCell(0, 0, 24, 8, "horizontal", "start");
    expect(cell.regions).toHaveLength(3);
    expect(cell.regions[0]!.yEnd).toEqual({ n: 1, d: 3 });
  });

  it("rejects empty sides or excessive denominators", () => {
    expect(() => createSplitCell(0, 0, 3, 0, "vertical", "start")).toThrow();
    expect(() => createSplitCell(0, 0, 25, 2, "vertical", "start")).toThrow();
  });
});
