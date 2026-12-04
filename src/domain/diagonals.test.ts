import { describe, expect, it } from "vitest";
import { analyzeDiagonals, buildDiagonalStroke, drawingAtPoint, strokesOfDrawings, upgradeLegacyDiagonals, diagonalTotals, drawingWithDiagonals, jointPolygon, snapCellTo45, withoutDiagonalPiece } from "./diagonals";
import { computeRuns, cornerCellKeys } from "./geometry";
import { fullCell, type CellRecord, type OverlayCell } from "./model";
import { summarizeDrawings } from "./drawingSummary";
import { buildVectorScene } from "./vectorScene";
import { renderVectorSceneToSvg } from "./vectorSvg";
import { splitBoardIntoDrawings } from "./multiDrawing";

let counter = 0;
const ids = () => `id-${counter++}`;

/** Right triangle: a top wall x 0..10, a left wall y 0..10, and a diagonal between their far ends. */
function triangle(): { cells: CellRecord[]; overlays: OverlayCell[] } {
  const cells: CellRecord[] = [];
  for (let x = 0; x <= 10; x++) cells.push(fullCell(x, 0, "built"));
  for (let y = 1; y <= 10; y++) cells.push(fullCell(0, y, "built"));
  return { cells, overlays: buildDiagonalStroke({ x: 10, y: 0 }, { x: 0, y: 10 }, "built", ids) };
}

describe("diagonal strokes (D-126)", () => {
  it("runs between cell centres, with a cap at each end and whole middle cells", () => {
    const stroke = buildDiagonalStroke({ x: 0, y: 0 }, { x: 3, y: 3 }, "built", ids);
    expect(stroke[0]).toMatchObject({ x: 0.5, y: 0.5, cap: "start" });
    expect(stroke.at(-1)).toMatchObject({ x: 3.5, y: 3.5, cap: "end" });
    // 3·√2 − 1 ≈ 3.24 between the caps: 3 middle cells, slightly longer than a grid cell.
    expect(stroke.filter((piece) => !piece.cap)).toHaveLength(3);
    const free = analyzeDiagonals([], stroke);
    expect(free.sides).toHaveLength(1);
    expect(free.sides[0]!.length).toBe(5); // two free ends count like the end cells of a straight wall
  });

  it("refuses a straight line and snaps Shift-drags to 45°", () => {
    expect(buildDiagonalStroke({ x: 0, y: 0 }, { x: 4, y: 0 }, "built", ids)).toEqual([]);
    expect(snapCellTo45({ x: 0, y: 0 }, { x: 4, y: -3 })).toEqual({ x: 4, y: -4 });
  });

  it("treats the wall cell where a diagonal joins as an uncounted corner, like an L", () => {
    const { cells, overlays } = triangle();
    const analysis = analyzeDiagonals(cells, overlays);
    expect(analysis.gridJointKeys).toEqual(new Set(["10,0", "0,10"]));
    expect(analysis.hiddenCaps.size).toBe(2);
    const counted = analysis.effectiveCells;
    expect(computeRuns(counted, "horizontal").filter((run) => run.length > 1).map((run) => run.length)).toEqual([9]);
    expect(computeRuns(counted, "vertical").filter((run) => run.length > 1).map((run) => run.length)).toEqual([9]);
    expect(analysis.sides.map((side) => side.length)).toEqual([13]);
    expect(cornerCellKeys(counted)).toEqual(new Set(["0,0", "10,0", "0,10"]));
    // The side reaches the corner points, so its line joins the walls' centrelines exactly.
    expect(analysis.sides[0]!.start).toEqual({ x: 10.5, y: 0.5 });
    expect(analysis.sides[0]!.end).toEqual({ x: 0.5, y: 10.5 });
  });

  it("adds the diagonal to the drawing summary as its own wall", () => {
    const { cells, overlays } = triangle();
    const summary = summarizeDrawings(cells, overlays)!;
    expect(summary.drawings).toBe(1);
    expect(summary.total).toEqual({ total: 9 + 9 + 13, built: 31, open: 0 });
    expect(summary.sides!.find((side) => side.name === "אלכסון")).toMatchObject({ total: 13 });
  });

  it("treats two walls joined only by a diagonal as one drawing, with a corner at each end", () => {
    const top = [0, 1, 2, 3, 4].map((x) => fullCell(x, 0, "built"));
    const right = [3, 4, 5, 6].map((y) => fullCell(7, y, "built"));
    const overlays = buildDiagonalStroke({ x: 4, y: 0 }, { x: 7, y: 3 }, "built", ids);
    const cells = [...top, ...right];
    expect(drawingWithDiagonals(cells, overlays, 0, 0)).toHaveLength(9);
    // Only the top wall selected: the diagonal's far end still meets the right wall, so it is a corner there.
    const fromTop = summarizeDrawings(top, overlays, cells)!;
    expect(fromTop.drawings).toBe(1);
    expect(fromTop.sides!.find((side) => side.name === "אלכסון")!.total).toBe(3);
    const whole = summarizeDrawings(cells, overlays, cells)!;
    expect(whole.total.total).toBe(4 + 3 + 3);
    // The right wall's last cell is not listed again as a "south" side of 1.
    expect(whole.sides!.map((side) => side.name)).toEqual(["צפון", "מזרח", "אלכסון"]);
  });

  it("splits a side where a cell is switched to open, and counts each part", () => {
    const { cells, overlays } = triangle();
    const middle = overlays.filter((piece) => !piece.cap)[5]!;
    const mixed = overlays.map((piece) => piece.id === middle.id ? { ...piece, typeId: "open" } : piece);
    const analysis = analyzeDiagonals(cells, mixed);
    expect(analysis.sides.map((side) => [side.typeId, side.length])).toEqual([["built", 5], ["open", 1], ["built", 7]]);
    expect(diagonalTotals(analysis.sides)).toEqual({ total: 13, built: 12, open: 1 });
  });

  it("makes a corner where two diagonals meet, and counts neither end there", () => {
    const first = buildDiagonalStroke({ x: 0, y: 4 }, { x: 4, y: 0 }, "built", ids);
    const second = buildDiagonalStroke({ x: 4, y: 0 }, { x: 8, y: 4 }, "built", ids);
    const analysis = analyzeDiagonals([], [...first, ...second]);
    expect(analysis.joints).toHaveLength(1);
    expect(analysis.joints[0]!.vertex).toEqual({ x: 4.5, y: 0.5 });
    // 4·√2 ≈ 5.66: 5 middle cells (rounded), one free end each.
    expect(analysis.sides.map((side) => side.length)).toEqual([6, 6]);
  });

  it("draws a right-angle corner of two straight arms as exactly the corner cell", () => {
    const polygon = jointPolygon({ vertex: { x: 0.5, y: 0.5 }, arms: [], wallArms: [{ x: 1, y: 0 }, { x: 0, y: 1 }] });
    const rounded = polygon.map((point) => ({ x: Math.round(point.x * 1e6) / 1e6 + 0, y: Math.round(point.y * 1e6) / 1e6 + 0 }));
    expect(rounded).toHaveLength(4);
    expect(rounded).toEqual(expect.arrayContaining([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]));
  });

  it("gives the 45° corner of the triangle one sharp outer point", () => {
    const { cells, overlays } = triangle();
    const joint = analyzeDiagonals(cells, overlays).joints.find((item) => item.cellKey === "10,0")!;
    const polygon = jointPolygon(joint);
    // The top edge of the wall (y = 0) runs on to the tip, and the corner pokes into no wall cell above it.
    const tip = polygon.reduce((best, point) => point.x > best.x ? point : best);
    expect(tip.y).toBeCloseTo(0);
    expect(tip.x).toBeCloseTo(10.5 + 0.5 / Math.tan(Math.PI / 8));
    expect(Math.min(...polygon.map((point) => point.y))).toBeCloseTo(0);
  });

  it("removes a whole stroke when its last middle cell is erased", () => {
    const stroke = buildDiagonalStroke({ x: 0, y: 0 }, { x: 1, y: 1 }, "built", ids);
    const middle = stroke.find((piece) => !piece.cap)!;
    expect(withoutDiagonalPiece(stroke, middle.id)).toEqual([]);
  });

  it("exports the triangle with mitred corners and the diagonal's own number", () => {
    const { cells, overlays } = triangle();
    const scene = buildVectorScene({ cells }, { overlayCells: overlays });
    expect(scene.primitives.filter((item) => item.kind === "polygon" && item.layer === "corner")).toHaveLength(2);
    // The joint cells are not drawn as squares; the corner pieces replace them.
    expect(scene.primitives.some((item) => item.kind === "polygon" && !item.layer && item.cellX === 10 && item.cellY === 0)).toBe(false);
    const labels = scene.primitives.filter((item) => item.kind === "label").map((item) => item.kind === "label" ? item.text : "");
    expect(labels.sort()).toEqual(["9", "9"]);
    const lines = renderVectorSceneToSvg(scene, { cells, overlayCells: overlays, diagramMode: "lines" });
    expect(lines).toContain('x1="10.5" y1="0.5" x2="0.5" y2="10.5"');
    expect(lines).toContain(">13<");
    expect(lines).toContain('id="line-joint-');
  });

  it("selects the whole drawing from a click on its diagonal", () => {
    const top = [0, 1, 2, 3, 4].map((x) => fullCell(x, 0, "built"));
    const right = [3, 4, 5, 6].map((y) => fullCell(7, y, "built"));
    const overlays = buildDiagonalStroke({ x: 4, y: 0 }, { x: 7, y: 3 }, "built", ids);
    const cells = [...top, ...right];
    const middle = overlays.find((piece) => !piece.cap)!;
    const picked = drawingAtPoint(cells, overlays, { x: middle.x, y: middle.y })!;
    expect(picked.cells).toHaveLength(9);
    expect(picked.strokeIds).toEqual([middle.strokeId]);
    expect(strokesOfDrawings(cells, overlays, [{ x: 0, y: 0 }])).toEqual([middle.strokeId]);
  });

  it("keeps walls joined by a diagonal as one drawing when the board is split into cards", () => {
    const top = [0, 1, 2, 3, 4].map((x) => fullCell(x, 0, "built"));
    const right = [3, 4, 5, 6].map((y) => fullCell(7, y, "built"));
    const overlays = buildDiagonalStroke({ x: 4, y: 0 }, { x: 7, y: 3 }, "built", ids);
    const lone = buildDiagonalStroke({ x: 20, y: 20 }, { x: 24, y: 24 }, "built", ids);
    const drawings = splitBoardIntoDrawings({ cells: [...top, ...right], overlayCells: [...overlays, ...lone], annotations: [] });
    expect(drawings).toHaveLength(2);
    expect(drawings[0]!.cells).toHaveLength(9);
    expect(drawings[0]!.overlayCells).toHaveLength(overlays.length);
    expect(drawings[1]!.cells).toHaveLength(0);
    expect(drawings[1]!.overlayCells).toHaveLength(lone.length);
  });

  it("sums a drawing made of diagonals only", () => {
    const first = buildDiagonalStroke({ x: 0, y: 4 }, { x: 4, y: 0 }, "built", ids);
    const second = buildDiagonalStroke({ x: 4, y: 0 }, { x: 8, y: 4 }, "built", ids);
    const summary = summarizeDrawings([], [...first, ...second], [], [first[0]!.strokeId!])!;
    expect(summary.drawings).toBe(1);
    expect(summary.total.total).toBe(12);
    expect(summary.sides!.map((side) => side.name)).toEqual(["אלכסון 1", "אלכסון 2"]);
  });

  it("rebuilds an old diagonal (cells without ends) so it joins the wall it starts from", () => {
    const wall = [0, 1, 2, 3].map((x) => fullCell(x, 0, "built"));
    // The old tool laid whole cells of length 1 from the wall's outer corner (4, 1), down-right at 45°.
    const angle = Math.PI / 4;
    const old = [0, 1, 2].map((index) => ({ id: `old-${index}`, strokeId: "old", x: 4 + Math.cos(angle) * (index + 0.5), y: 1 + Math.sin(angle) * (index + 0.5), angle, typeId: index === 1 ? "open" : "built" }));
    const upgraded = upgradeLegacyDiagonals(wall, old);
    expect(upgraded.some((piece) => piece.cap === "start")).toBe(true);
    expect(upgradeLegacyDiagonals(wall, upgraded)).toEqual(upgraded);
    const analysis = analyzeDiagonals(wall, old);
    expect(analysis.gridJointKeys).toEqual(new Set(["3,0"]));
    expect(analysis.sides.some((side) => side.typeId === "open")).toBe(true);
  });
});
