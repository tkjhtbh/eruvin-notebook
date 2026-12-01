import { describe, expect, it } from "vitest";
import { fullCell } from "./model";
import { findRectangleOutlines } from "./rectangleOutlines";

describe("findRectangleOutlines", () => {
  it("measures only the wall cells between the corner tiles", () => {
    const cells = [
      ...Array.from({ length: 5 }, (_, x) => fullCell(x, 0, "built")),
      ...Array.from({ length: 2 }, (_, y) => fullCell(0, y + 1, "built")),
      ...Array.from({ length: 2 }, (_, y) => fullCell(4, y + 1, "built")),
      ...Array.from({ length: 5 }, (_, x) => fullCell(x, 3, "built")),
    ];
    expect(findRectangleOutlines(cells)).toEqual([{ minX: 0, maxX: 4, minY: 0, maxY: 3, width: 3, height: 2 }]);
  });
});
