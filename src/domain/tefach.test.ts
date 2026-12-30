import { describe, expect, it } from "vitest";
import type { Point } from "./coordinates";
import { dimensionLabels } from "./dimensionLabels";
import { summarizeDrawings } from "./drawingSummary";
import { canonicalizeGeometry, computeRuns, cornerCellKeys } from "./geometry";
import { formatLength } from "./lengthFormat";
import { fullCell, type CellRecord } from "./model";
import { createSplitCell } from "./subdivision";
import { extendTefachStroke, paintTefachim, tefachStrokeRects, typeAtTefach, type TefachStroke } from "./tefach";

const board = (cells: CellRecord[] = []) => new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell]));

/** Drags through tefach positions, like the board does. */
function drag(base: Map<string, CellRecord>, path: Point[], thickness = 6, target: string | null = "built") {
  let stroke: TefachStroke = { start: path[0]!, thickness, legs: [] };
  let result = paintTefachim(base, tefachStrokeRects(stroke, path[0]!), target);
  for (const step of path.slice(1)) {
    const point = { x: step.x + 0.5, y: step.y + 0.5 };
    stroke = extendTefachStroke(stroke, point);
    result = paintTefachim(base, tefachStrokeRects(stroke, point), target);
  }
  return result;
}
const labels = (cells: Map<string, CellRecord>) => dimensionLabels([...cells.values()]).map((item) => `${item.direction[0]}${formatLength(item.run.length)}`).sort();
const total = (cells: Map<string, CellRecord>) => formatLength(summarizeDrawings([...cells.values()])!.total.total);

describe("length format", () => {
  it("writes amot, a dot and tefachim", () => {
    expect([2, 13 / 6, 0.5, 1 / 6, 2 + 5 / 6, 0].map(formatLength)).toEqual(["2", "2.1", "0.3", "0.1", "2.5", "0"]);
  });
  it("carries sums and keeps parts of a tefach exact", () => {
    expect(formatLength(5 / 6 + 1 / 6)).toBe("1");
    expect(formatLength(0.1 + 0.2 + 0.7)).toBe("1");
    expect(formatLength(1 / 24)).toContain("0.0¼");
    expect(formatLength(2.25)).toContain("2.1½");
    expect(formatLength(2.2)).toBe("2+1/5");
  });
});

describe("tefachim mode (D-173)", () => {
  it("fills one tefach on a click, also at negative positions", () => {
    const cells = drag(board(), [{ x: -1, y: 8 }]);
    expect([...cells.keys()]).toEqual(["-1,1"]);
    expect(typeAtTefach(cells, { x: -1, y: 8 })).toBe("built");
    expect(typeAtTefach(cells, { x: -2, y: 8 })).toBeNull();
    expect(labels(cells)).toEqual(["h0.1"]);
    expect(total(cells)).toBe("0.1");
  });

  it("drags a wall one amah thick that ends at a tefach: 2.1", () => {
    const cells = drag(board(), [{ x: 0, y: 2 }, { x: 4, y: 3 }, { x: 12, y: 4 }]);
    expect(cells.get("0,0")).toEqual(fullCell(0, 0, "built"));
    expect(labels(cells)).toEqual(["h2.1"]);
    expect(total(cells)).toBe("2.1");
  });

  it("shortens the wall when the pointer comes back", () => {
    expect(labels(drag(board(), [{ x: 0, y: 2 }, { x: 20, y: 2 }, { x: 8, y: 2 }]))).toEqual(["h1.3"]);
  });

  it("turns a whole corner and keeps the tefachim at both ends", () => {
    const cells = drag(board(), [{ x: 3, y: 2 }, { x: 14, y: 2 }, { x: 14, y: 12 }, { x: 14, y: 19 }]);
    expect(cells.get("2,0")).toEqual(fullCell(2, 0, "built"));
    expect(cornerCellKeys(cells.values())).toEqual(new Set(["2,0"]));
    expect(labels(cells)).toEqual(["h1.3", "v2.2"]);
    // Pulling back into the first wall undoes the turn.
    expect(labels(drag(board(), [{ x: 0, y: 2 }, { x: 14, y: 2 }, { x: 14, y: 12 }, { x: 13, y: 3 }]))).toEqual(["h2.2"]);
  });

  it("draws a wall one tefach thick", () => {
    const cells = drag(board(), [{ x: 0, y: 2 }, { x: 5, y: 2 }, { x: 12, y: 2 }], 1);
    expect(labels(cells)).toEqual(["h2.1"]);
    expect(total(cells)).toBe("2.1");
    expect(summarizeDrawings([...cells.values()])!.sides![0]).toMatchObject({ name: "צפון" });
    expect(formatLength(summarizeDrawings([...cells.values()])!.sides![0]!.total)).toBe("2.1");
  });

  it("keeps a thick wall whole when a thin wall goes on from its last square", () => {
    const thick = drag(board(), [{ x: 0, y: 0 }, { x: 6, y: 0 }]);
    const cells = drag(thick, [{ x: 7, y: 0 }, { x: 12, y: 0 }, { x: 17, y: 0 }], 1);
    expect(labels(cells)).toEqual(["h1.1", "h1.5"]);
    expect(total(cells)).toBe("3");
  });

  it("does not turn the end of a wall into a corner because of a thin wall below it", () => {
    const cells = drag(board([0, 1, 2].map((x) => fullCell(x, 0, "built"))), [{ x: 14, y: 6 }, { x: 14, y: 12 }, { x: 14, y: 20 }], 1);
    expect(cornerCellKeys(cells.values()).size).toBe(0);
    expect(labels(cells)).toEqual(["h3", "v2.3"]);
  });

  it("opens and erases tefachim inside a built wall, and restores a whole square exactly", () => {
    const wall = board([0, 1, 2].map((x) => fullCell(x, 0, "built")));
    const gap = drag(wall, [{ x: 7, y: 3 }, { x: 8, y: 3 }], 6, "open");
    expect(labels(gap)).toEqual(["h0.2", "h1.1", "h1.3"]);
    const erased = drag(wall, [{ x: 7, y: 3 }, { x: 8, y: 3 }], 6, null);
    expect(labels(erased)).toEqual(["h1.1", "h1.3"]);
    expect(drag(gap, [{ x: 6, y: 3 }, { x: 11, y: 3 }]).get("1,0")).toEqual(fullCell(1, 0, "built"));
  });

  it("shows only the wall and the hole when one tefach is opened inside a wall", () => {
    const wall = drag(board(), [{ x: 0, y: 3 }, { x: 12, y: 3 }]);
    expect(labels(drag(wall, [{ x: 8, y: 2 }], 6, "open"))).toEqual(["h0.1", "h0.4", "h1.2"]);
  });

  it("does not number the thickness of a short end or a short thin stub", () => {
    const wall = drag(board(), [{ x: 0, y: 3 }, { x: 14, y: 3 }]);
    expect(labels(drag(wall, [{ x: 7, y: 2 }, { x: 10, y: 2 }], 6, "open"))).toEqual(["h0.4", "h0.4", "h1.1"]);
    const post = board([0, 1, 2].map((y) => fullCell(0, y, "built")));
    expect(labels(drag(post, [{ x: 6, y: 8 }, { x: 8, y: 8 }, { x: 10, y: 8 }], 1))).toEqual(["h0.5", "v3"]);
  });

  it("keeps older splits exact and replaces a partly painted beam", () => {
    const split = drag(board([createSplitCell(0, 0, 24, 7, "vertical", "start")]), [{ x: 5, y: 0 }]);
    expect(split.get("0,0")!.regions[0]!.xEnd).toEqual({ n: 7, d: 24 });
    expect(drag(board([fullCell(0, 0, "beam")]), [{ x: 0, y: 0 }]).get("0,0")!.regions).toHaveLength(1);
  });

  it("is stored as exact, normalized fractions", () => {
    const cells = [...drag(board(), [{ x: 0, y: 2 }, { x: 5, y: 3 }, { x: 12, y: 4 }]).values()];
    expect(canonicalizeGeometry(cells).cells).toEqual(cells);
    expect(computeRuns(cells, "horizontal")).toHaveLength(1);
  });
});
