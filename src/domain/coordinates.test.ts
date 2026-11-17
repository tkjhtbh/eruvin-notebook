import { describe, expect, it } from "vitest";
import { screenToWorld, worldToScreen, type Camera } from "./coordinates";

const camera: Camera = { offsetX: 400, offsetY: 250, cellSize: 32 };

describe("world/screen coordinates", () => {
  it("round trips positive and negative world cell origins", () => {
    for (const point of [{ x: 0, y: 0 }, { x: 8, y: 5 }, { x: -12, y: -7 }]) {
      expect(screenToWorld(worldToScreen(point, camera), camera)).toEqual(point);
    }
  });

  it("uses floor so points left and above the origin belong to negative cells", () => {
    expect(screenToWorld({ x: 399, y: 249 }, camera)).toEqual({ x: -1, y: -1 });
    expect(screenToWorld({ x: 368, y: 218 }, camera)).toEqual({ x: -1, y: -1 });
  });
});
