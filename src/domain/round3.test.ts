import { describe, expect, it } from "vitest";
import { fullCell, type CanvasText, type CellRecord } from "./model";
import { perimeterCells, summarizeDrawings } from "./drawingSummary";
import { commentOwnership } from "./commentNotes";
import { snapDiagonalEnd, snapDiagonalStart } from "./diagonalSnap";

const outline = (width: number, height: number, top: "built" | "open" = "built", dx = 0): CellRecord[] => {
  const cells: CellRecord[] = [];
  for (let x = 0; x < width; x++) for (let y = 0; y < height; y++) {
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) cells.push(fullCell(x + dx, y, y === 0 ? top : "built"));
  }
  return cells;
};
const filled = (width: number, height: number): CellRecord[] =>
  Array.from({ length: width * height }, (_, index) => fullCell(index % width, Math.floor(index / width), "built"));
const note = (id: string, x: number, y: number): CanvasText => ({ id, x, y, text: "הערה", fontSize: 16, bold: false, italic: false, underline: false, color: "#000", isComment: true });

describe("status-bar summary (notes 6, 13)", () => {
  it("counts only the outline of a filled area", () => {
    expect(perimeterCells(filled(6, 5))).toHaveLength(outline(6, 5).length);
    expect(summarizeDrawings(filled(6, 5))!.total).toEqual(summarizeDrawings(outline(6, 5))!.total);
  });

  it("splits built and open and reports the four sides of one drawing", () => {
    const summary = summarizeDrawings(outline(6, 5, "open"))!;
    expect(summary.drawings).toBe(1);
    expect(summary.isRectangle).toBe(true);
    expect(summary.total.total).toBe(summary.total.built + summary.total.open);
    const side = Object.fromEntries(summary.sides!.map((item) => [item.name, item]));
    expect(side["צפון"]!.open).toBeGreaterThan(0);
    expect(side["צפון"]!.built).toBe(0);
    expect(side["דרום"]!.open).toBe(0);
    expect(side["מזרח"]!.built).toBeGreaterThan(0);
  });

  it("sums several drawings without per-side detail", () => {
    const one = summarizeDrawings(outline(4, 4))!;
    const both = summarizeDrawings([...outline(4, 4), ...outline(4, 4, "built", 10)])!;
    expect(both.drawings).toBe(2);
    expect(both.sides).toBeUndefined();
    expect(both.total.total).toBe(one.total.total * 2);
  });
});

describe("floating notes (note 4)", () => {
  it("attaches a note to the drawing it sits on or beside", () => {
    const cells = [...outline(4, 4), ...outline(4, 4, "built", 10)];
    const { drawingByCell, ownerByNote } = commentOwnership(cells, [note("a", 2, 2), note("b", 14.5, 1), note("far", 40, 40)]);
    expect(ownerByNote.get("a")).toBe(drawingByCell.get("0,0"));
    expect(ownerByNote.get("b")).toBe(drawingByCell.get("10,0"));
    expect(ownerByNote.has("far")).toBe(false);
  });
});

describe("diagonal snapping (notes 10, 11)", () => {
  it("starts on the half-cell lattice", () => {
    expect(snapDiagonalStart({ x: 3.2, y: 4.74 })).toEqual({ x: 3, y: 4.5 });
  });

  it("snaps to 45° and whole cells of true size", () => {
    const end = snapDiagonalEnd({ x: 0, y: 0 }, { x: 2.3, y: 1.9 });
    expect(Math.hypot(end.x, end.y)).toBeCloseTo(3);
    expect(end.x).toBeCloseTo(end.y);
    expect(snapDiagonalEnd({ x: 1, y: 1 }, { x: 1.2, y: 5.1 })).toEqual({ x: 1, y: 5 });
  });
});
