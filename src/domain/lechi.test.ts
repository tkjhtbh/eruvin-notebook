import { describe, expect, it } from "vitest";
import { LECHI } from "./cellTypes";
import { analyzeDiagonals, buildDiagonalStroke, diagonalDrawingGroups } from "./diagonals";
import { findLechiPlacement, piecesOverlap } from "./lechi";
import { fullCell, type CellRecord, type OverlayCell } from "./model";

const map = (cells: CellRecord[]) => new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell]));
const wall = [0, 1, 2].map((x) => fullCell(x, 0, "built"));

describe("lechi placement (D-163)", () => {
  const place = (x: number, y: number, cells = wall) => findLechiPlacement({ x, y }, map(cells), analyzeDiagonals(cells, []));

  it("takes the free cell under the mouse next to a standing wall", () => {
    expect(place(3.5, 0.5)).toEqual({ kind: "cell", x: 3, y: 0 });
    expect(place(1.5, 1.4)).toEqual({ kind: "cell", x: 1, y: 1 });
  });

  it("jumps to the wall from close by, and nowhere when far", () => {
    expect(place(1.5, 2.2)).toEqual({ kind: "cell", x: 1, y: 1 });
    expect(place(10, 10)).toBeUndefined();
  });

  it("never takes a standing cell, and does not stand against a parutz wall", () => {
    expect(place(1.5, 0.5)).not.toEqual({ kind: "cell", x: 1, y: 0 });
    expect(place(3.5, 0.5, [0, 1, 2].map((x) => fullCell(x, 0, "open")))).toBeUndefined();
  });

  it("turns with a diagonal wall and belongs to its drawing", () => {
    const diagonal = buildDiagonalStroke({ x: 0, y: 0 }, { x: 4, y: 4 }, "built");
    const analysis = analyzeDiagonals([], diagonal);
    const found = findLechiPlacement({ x: 3.2, y: 1.8 }, new Map(), analysis);
    expect(found?.kind).toBe("piece");
    if (found?.kind !== "piece") return;
    expect(found.angle).toBeCloseTo(Math.PI / 4);
    const lechi: OverlayCell = { id: "l", x: found.x, y: found.y, angle: found.angle, typeId: LECHI };
    expect(diagonal.some((piece) => piecesOverlap(lechi, piece))).toBe(false);
    const after = analyzeDiagonals([], [...diagonal, lechi]);
    expect(after.visible.find((piece) => piece.id === "l")).toEqual(lechi);
    const groups = diagonalDrawingGroups([], after).strokeGroup;
    expect(groups.get("l")).toBe(groups.get(diagonal[0]!.strokeId!));
  });
});
