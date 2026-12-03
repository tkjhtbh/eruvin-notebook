import { describe, expect, it } from "vitest";
import { findStrokeAt, sanitizeFreeStrokes, strokeBounds, strokeHit, translateStroke, type FreeStroke } from "./freeStrokes";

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
});
