import { describe, expect, it } from "vitest";
import type { FreeStroke, FreeStrokePoint } from "./freeStrokes";
import { cornerAngle, insertStrokePoint, isHandDrawn, lockAngle, moveStrokePoint, nearestSide, removeStrokePoint, resizeStroke, sideMeasure, snapDrawingPoint, straightenStroke } from "./strokeEditing";

const stroke = (points: number[][], extra: Partial<FreeStroke> = {}): FreeStroke => ({ id: "s", kind: "pen", color: "#263544", width: 2, points: points.map(([x, y]) => ({ x: x!, y: y! })), ...extra });
const triangle = stroke([[0, 0], [4, 0], [4, 3]], { closed: true });

describe("correcting a free drawing (D-168)", () => {
  it("moves, adds and removes a corner of a clicked shape", () => {
    expect(moveStrokePoint(triangle, 1, { x: 5, y: -1 }).points).toEqual([{ x: 0, y: 0 }, { x: 5, y: -1 }, { x: 4, y: 3 }]);
    const side = nearestSide(triangle, { x: 2.1, y: 1.6 })!;
    expect(side.index).toBe(2);
    const four = insertStrokePoint(triangle, side.index, { x: 0, y: 3 });
    expect(four.points).toHaveLength(4);
    expect(removeStrokePoint(four, 3)).toEqual(triangle);
  });

  it("opens a closed shape that is left with two points, and never goes below two", () => {
    const two = removeStrokePoint(triangle, 2);
    expect(two.closed).toBeUndefined();
    expect(removeStrokePoint(two, 0)).toBe(two);
  });

  it("tells drawing by hand from a clicked shape, and leaves it alone", () => {
    const hand = stroke(Array.from({ length: 40 }, (_, index) => [index * 0.2, Math.sin(index)* 0.1]));
    expect(isHandDrawn(hand)).toBe(true);
    expect(isHandDrawn(triangle)).toBe(false);
    expect(straightenStroke(hand, true)).toBe(hand);
  });

  it("stretches from one side while the other stays", () => {
    const wide = resizeStroke(triangle, { x: 1, y: 0 }, { x: 8, y: 9 });
    expect(wide.points).toEqual([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 3 }]);
    expect(resizeStroke(triangle, { x: 1, y: 1 }, { x: 8, y: 3 }, true).points[2]).toEqual({ x: 8, y: 6 });
    expect(resizeStroke(triangle, { x: 1, y: 0 }, { x: -5, y: 0 }).points[1]!.x).toBeCloseTo(0.1);
  });
});

describe("help with exact drawing (D-168)", () => {
  const own: FreeStrokePoint[] = [{ x: 0.3, y: 0.3 }];
  it("snaps to a point, then in line with one, then to the squares", () => {
    expect(snapDrawingPoint({ x: 0.4, y: 0.4 }, own, [], 0.25).point).toEqual({ x: 0.3, y: 0.3 });
    const aligned = snapDrawingPoint({ x: 5.1, y: 0.4 }, own, [], 0.25);
    expect(aligned).toEqual({ point: { x: 5, y: 0.3 }, guides: [{ x: 0.3, y: 0.3 }] });
    expect(snapDrawingPoint({ x: 5.45, y: 3.25 }, own, [], 0.25).point).toEqual({ x: 5.5, y: 3.25 });
  });

  it("locks to 45 degrees and measures sides and corners", () => {
    const locked = lockAngle({ x: 0, y: 0 }, { x: 3, y: 0.2 });
    expect(locked.y).toBeCloseTo(0);
    expect(cornerAngle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 2 })).toBeCloseTo(90);
    expect(sideMeasure({ x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 0 })).toBe("אורך 3 · זווית 90°");
    expect(sideMeasure({ x: 0, y: 0 }, { x: -2, y: 0 })).toBe("אורך 2 · זווית 0°");
  });

  it("turns a nearly straight frame into an exact rectangle on the squares", () => {
    const frame = straightenStroke(stroke([[0.1, 0.1], [6.2, 0.3], [5.9, 4.1], [0.1, 3.9]], { closed: true }), true);
    expect(frame).toMatchObject({ closed: true, points: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }] });
  });

  it("straightens the corners of a clicked shape and leaves real slants alone", () => {
    const fixed = straightenStroke(stroke([[0, 0], [5, 0.3], [5.2, 4], [2, 6]]), false);
    expect(fixed.points[0]!.y).toBeCloseTo(fixed.points[1]!.y);
    expect(fixed.points[1]!.x).toBeCloseTo(fixed.points[2]!.x);
    expect(fixed.points).toHaveLength(4);
    expect(Math.abs(fixed.points[3]!.y - fixed.points[2]!.y)).toBeGreaterThan(1.5);
  });
});
