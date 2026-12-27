import { describe, expect, it } from "vitest";
import { LECHI } from "./cellTypes";
import { analyzeDiagonals, buildDiagonalStroke, diagonalDrawingGroups, pieceCorners } from "./diagonals";
import { computeRuns, cornerCellKeys } from "./geometry";
import { findLechiPlacement, orphanLechis, piecesOverlap, upgradeLechis } from "./lechi";
import { fullCell, type CellRecord, type OverlayCell } from "./model";

const map = (cells: CellRecord[]) => new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell]));
const wall = [0, 1, 2].map((x) => fullCell(x, 0, "built"));

describe("lechi placement (D-163)", () => {
  const place = (x: number, y: number, cells = wall) => findLechiPlacement({ x, y }, map(cells), analyzeDiagonals(cells, []));

  it("lies flush on the face of a wall, parallel to it", () => {
    expect(place(1.5, 1.2)).toEqual({ x: 1.5, y: 1.166667, angle: 0 });
  });

  it("continues the wall past its end at its full width, lying on the end face", () => {
    expect(place(3.5, 0.5)).toEqual({ x: 3.166667, y: 0.5, angle: Math.PI / 2 });
  });

  it("lays down a lechi that was left standing on its narrow end", () => {
    const standing: OverlayCell = { id: "s", x: 3.5, y: 0.5, angle: 0, typeId: LECHI };
    const upgraded = upgradeLechis(map(wall), analyzeDiagonals(wall, [standing]), () => "new");
    expect(upgraded.pieces).toEqual([{ id: "s", x: 3.166667, y: 0.5, angle: Math.PI / 2, typeId: LECHI }]);
    expect(upgradeLechis(map(wall), analyzeDiagonals(wall, upgraded.pieces), () => "new").pieceIds.size).toBe(0);
  });

  it("goes nowhere when far, and does not stand against a parutz wall", () => {
    expect(place(10, 10)).toBeUndefined();
    expect(place(3.5, 0.5, [0, 1, 2].map((x) => fullCell(x, 0, "open")))).toBeUndefined();
  });

  it("is a third of a cell thick, and turns a whole-cell lechi into a strip", () => {
    const old = map([...wall, fullCell(3, 0, LECHI)]);
    const upgraded = upgradeLechis(old, analyzeDiagonals([...old.values()], []), () => "l");
    expect(upgraded.cellKeys).toEqual(["3,0"]);
    expect(upgraded.pieces).toEqual([{ id: "l", x: 3.166667, y: 0.5, angle: Math.PI / 2, typeId: LECHI }]);
    const xs = pieceCorners(upgraded.pieces[0]!).map((point) => point.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1 / 3);
  });

  it("turns with a diagonal wall and belongs to its drawing", () => {
    const diagonal = buildDiagonalStroke({ x: 0, y: 0 }, { x: 4, y: 4 }, "built");
    const analysis = analyzeDiagonals([], diagonal);
    const found = findLechiPlacement({ x: 3.2, y: 1.8 }, new Map(), analysis);
    expect(found).toBeDefined();
    if (!found) return;
    expect(found.angle).toBeCloseTo(Math.PI / 4);
    const lechi: OverlayCell = { id: "l", x: found.x, y: found.y, angle: found.angle, typeId: LECHI };
    expect(diagonal.some((piece) => piecesOverlap(lechi, piece))).toBe(false);
    const after = analyzeDiagonals([], [...diagonal, lechi]);
    expect(after.visible.find((piece) => piece.id === "l")).toEqual(lechi);
    const groups = diagonalDrawingGroups([], after).strokeGroup;
    expect(groups.get("l")).toBe(groups.get(diagonal[0]!.strokeId!));
  });
});

describe("lechi needs an omed and is not counted (D-164)", () => {
  const lechi = fullCell(3, 0, LECHI);

  it("keeps a lechi beside a wall, and drops it once the wall is gone or parutz", () => {
    expect(orphanLechis(map([...wall, lechi]), []).cellKeys).toEqual([]);
    expect(orphanLechis(map([...wall.slice(0, 2), lechi]), []).cellKeys).toEqual(["3,0"]);
    expect(orphanLechis(map([fullCell(2, 0, "open"), lechi]), []).cellKeys).toEqual(["3,0"]);
    expect(orphanLechis(map([fullCell(2, 1, "built"), lechi]), []).cellKeys).toEqual(["3,0"]);
  });

  it("drops a rotated lechi once its diagonal is gone", () => {
    const diagonal = buildDiagonalStroke({ x: 0, y: 0 }, { x: 4, y: 4 }, "built");
    const found = findLechiPlacement({ x: 3.2, y: 1.8 }, new Map(), analyzeDiagonals([], diagonal));
    if (!found) throw new Error("no placement");
    const rotated: OverlayCell = { id: "l", x: found.x, y: found.y, angle: found.angle, typeId: LECHI };
    expect(orphanLechis(new Map(), [...diagonal, rotated]).overlayIds.size).toBe(0);
    expect([...orphanLechis(new Map(), [rotated]).overlayIds]).toEqual(["l"]);
    expect(analyzeDiagonals([], [...diagonal, rotated]).sides.some((side) => side.typeId === LECHI)).toBe(false);
  });

  it("has no number and does not change the wall's numbers", () => {
    for (const extra of [fullCell(3, 0, LECHI), fullCell(2, 1, LECHI), fullCell(1, 1, LECHI)]) {
      for (const direction of ["horizontal", "vertical"] as const) {
        expect(computeRuns([...wall, extra], direction)).toEqual(computeRuns(wall, direction));
      }
      expect(cornerCellKeys([...wall, extra])).toEqual(cornerCellKeys(wall));
    }
  });
});
