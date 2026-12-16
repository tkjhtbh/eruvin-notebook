import { describe, expect, it } from "vitest";
import { strokeBodyWidth, strokeFrameWidth, findStrokeAt, outlinePoints, pointInPolygon, sanitizeFreeStrokes, strokeBounds, strokeHit, strokeTouchesCells, translateStroke, type FreeStroke } from "./freeStrokes";

const line: FreeStroke = { id: "a", kind: "pen", color: "#c62828", width: 4, points: [{ x: 0, y: 0 }, { x: 4, y: 0 }] };

describe("free strokes", () => {
  it("hits points near the line and misses points far away", () => {
    expect(strokeHit(line, { x: 2, y: 0.1 }, 0.2)).toBe(true);
    expect(strokeHit(line, { x: 2, y: 1 }, 0.2)).toBe(false);
    expect(strokeHit(line, { x: 5, y: 0 }, 0.2)).toBe(false);
  });

  it("returns the top-most stroke under the point", () => {
    const top: FreeStroke = { ...line, id: "b" };
    expect(findStrokeAt([line, top], { x: 1, y: 0 }, 0.2)?.id).toBe("b");
    expect(findStrokeAt([line], { x: 1, y: 3 }, 0.2)).toBeUndefined();
  });

  it("moves a stroke without changing the original", () => {
    const moved = translateStroke(line, 1.5, -2);
    expect(moved.points).toEqual([{ x: 1.5, y: -2 }, { x: 5.5, y: -2 }]);
    expect(line.points[0]).toEqual({ x: 0, y: 0 });
    expect(strokeBounds(moved)).toEqual({ minX: 1.5, minY: -2, maxX: 5.5, maxY: -2 });
  });

  it("accepts valid strokes and refuses broken ones", () => {
    expect(sanitizeFreeStrokes([line])).toEqual([line]);
    expect(sanitizeFreeStrokes(undefined)).toBeUndefined();
    expect(sanitizeFreeStrokes([{ ...line, color: "red" }])).toBeUndefined();
    expect(sanitizeFreeStrokes([{ ...line, kind: "crayon" }])).toBeUndefined();
    expect(sanitizeFreeStrokes([{ ...line, points: [] }])).toBeUndefined();
    expect(sanitizeFreeStrokes([{ ...line, points: [{ x: Number.NaN, y: 0 }] }])).toBeUndefined();
    expect(sanitizeFreeStrokes([{ ...line, width: 0 }])).toBeUndefined();
  });

  it("closes a shape: the closing side and the inside are hit", () => {
    const square: FreeStroke = { id: "s", kind: "pen", color: "#263544", width: 2, closed: true, points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] };
    expect(outlinePoints(square)).toHaveLength(5);
    expect(strokeHit(square, { x: 0, y: 2 }, 0.2)).toBe(true);
    // A closed shape is hit inside too, so it can be selected by clicking its middle.
    expect(strokeHit(square, { x: 2, y: 2 }, 0.2)).toBe(true);
    expect(strokeHit({ ...square, fill: "#bbdefb" }, { x: 2, y: 2 }, 0.2)).toBe(true);
    expect(strokeHit({ ...square, fill: "#bbdefb" }, { x: 6, y: 2 }, 0.2)).toBe(false);
  });

  it("does not treat an open line as a shape, even with a fill value", () => {
    const open: FreeStroke = { id: "o", kind: "pen", color: "#263544", width: 2, fill: "#bbdefb", points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }] };
    expect(outlinePoints(open)).toHaveLength(3);
    expect(strokeHit(open, { x: 2, y: 2 }, 0.2)).toBe(false);
  });

  it("tests points inside a polygon", () => {
    const triangle = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 0, y: 6 }];
    expect(pointInPolygon({ x: 1, y: 1 }, triangle)).toBe(true);
    expect(pointInPolygon({ x: 4, y: 4 }, triangle)).toBe(false);
  });

  it("counts the closing side when checking cell touches", () => {
    const square: FreeStroke = { id: "t", kind: "pen", color: "#263544", width: 2, closed: true, points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] };
    expect(strokeTouchesCells(square, new Set(["0,2"]), 0.1)).toBe(true);
  });

  it("keeps shape fields when valid and refuses bad ones", () => {
    const shape = { ...line, closed: true, fill: "#bbdefb" };
    expect(sanitizeFreeStrokes([shape])).toEqual([shape]);
    expect(sanitizeFreeStrokes([{ ...line, closed: "yes" }])).toBeUndefined();
    expect(sanitizeFreeStrokes([{ ...line, fill: "blue" }])).toBeUndefined();
    // Older drawings have no shape fields and come back unchanged.
    expect(sanitizeFreeStrokes([line])).toEqual([line]);
  });

  it("gives the body a narrower width inside a frame, and none without a body color", () => {
    expect(strokeFrameWidth(14)).toBe(3);
    expect(strokeBodyWidth({ width: 14, fill: "#c62828" })).toBe(8);
    expect(strokeBodyWidth({ width: 14, fill: undefined })).toBe(0);
    expect(strokeBodyWidth({ width: 1, fill: "#c62828" })).toBeLessThan(1);
  });
});
