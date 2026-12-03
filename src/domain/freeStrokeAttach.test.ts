import { describe, expect, it } from "vitest";
import { fullCell, type DiagramGeometry } from "./model";
import { strokeTouchesCells, type FreeStroke } from "./freeStrokes";
import { composeParts, splitBoardIntoDrawings } from "./multiDrawing";

const key = (x: number, y: number) => `${x},${y}`;
const stroke = (id: string, points: Array<[number, number]>): FreeStroke => ({
  id, kind: "pen", color: "#263544", width: 2, points: points.map(([x, y]) => ({ x, y })),
});

describe("free strokes attach to the drawing they touch (D-104)", () => {
  it("counts a touch within half the stroke width, and nothing farther away", () => {
    const cellKeys = new Set([key(0, 0)]);
    expect(strokeTouchesCells(stroke("a", [[1.05, 0.5], [3, 0.5]]), cellKeys, 0.1)).toBe(true);
    expect(strokeTouchesCells(stroke("b", [[1.5, 0.5], [3, 0.5]]), cellKeys, 0.1)).toBe(false);
  });

  it("gives a stroke to each drawing it touches and leaves a far stroke on the board only", () => {
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(10, 0, "built")];
    const touchesFirst = stroke("first", [[0.5, 0.5], [0.5, 3]]);
    const far = stroke("far", [[30, 30], [31, 31]]);
    const drawings = splitBoardIntoDrawings({ cells, overlayCells: [], annotations: [], strokes: [touchesFirst, far] });
    expect(drawings).toHaveLength(2);
    const left = drawings.find((drawing) => drawing.cells.some((cell) => cell.x === 0))!;
    const right = drawings.find((drawing) => drawing.cells.some((cell) => cell.x === 10))!;
    expect(left.strokes?.map((item) => item.id)).toEqual(["first"]);
    expect(right.strokes ?? []).toEqual([]);
  });

  it("moves a part's strokes together with its cells when parts are composed", () => {
    const geometry: DiagramGeometry = {
      id: "g", geometryVersion: 2, fingerprint: "", createdAt: "",
      cells: [fullCell(0, 0, "built")], strokes: [stroke("s", [[0.5, 0.5], [0.5, 1]])],
    };
    const board = composeParts([{ explanationId: "part-1", x: 4, y: 2, geometry }]);
    expect(board.cells.map((cell) => [cell.x, cell.y])).toEqual([[4, 2]]);
    expect(board.strokes?.[0].points).toEqual([{ x: 4.5, y: 2.5 }, { x: 4.5, y: 3 }]);
  });
});
