import { describe, expect, it } from "vitest";
import { cornerCellKeys, computeRuns, openCornerCellKeys } from "./geometry";
import { buildCourtyardCells } from "./sequenceCourtyard";
import type { DescribedRun } from "./sequenceDescription";

const run = (typeId: "built" | "open", n: number): DescribedRun => ({ typeId, length: { n, d: 1 } });

describe("buildCourtyardCells", () => {
  it("places side lengths between shared corners and counts neither endpoint", () => {
    const cells = buildCourtyardCells({
      width: 5, height: 4, origin: { x: -2, y: 7 },
      north: [run("built", 3)], east: [run("built", 2)],
      south: [run("open", 3)], west: [run("built", 2)],
    });
    const corners = cornerCellKeys(cells);
    expect(corners).toEqual(new Set(["-2,7", "2,7"]));
    expect(openCornerCellKeys(cells)).toEqual(new Set(["-2,10", "2,10"]));
    expect(cells).toHaveLength(14);
    expect(computeRuns(cells, "horizontal")).toEqual(expect.arrayContaining([
      { typeId: "built", line: 7, start: -1, length: 3 },
      { typeId: "open", line: 10, start: -1, length: 3 },
    ]));
  });

  it("adds a corner only when both adjoining sides reach the junction", () => {
    const cells = buildCourtyardCells({
      width: 5, height: 4, origin: { x: 0, y: 0 },
      north: [run("built", 3)], east: [run("built", 2)],
      south: [], west: [run("built", 2)],
    });
    expect(cornerCellKeys(cells)).toEqual(new Set(["0,0", "4,0"]));
  });

  it("rejects a side that exceeds the space between its corners", () => {
    expect(() => buildCourtyardCells({
      width: 5, height: 4, origin: { x: 0, y: 0 },
      north: [run("built", 4)], east: [], south: [], west: [],
    })).toThrow("הרצף בצלע north ארוך ממידת החצר.");
  });
});
