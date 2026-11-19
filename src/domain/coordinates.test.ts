import { describe, expect, it } from "vitest";
import { chooseDragDirection, constrainCellToDragDirection, screenToWorld, worldToScreen, type Camera } from "./coordinates";

const camera: Camera = { offsetX: 400, offsetY: 250, cellSize: 32 };

describe("world/screen coordinates", () => {
  it("corrects slight drift but frees the stroke when it starts to lean", () => {
    expect(chooseDragDirection({ x: 0, y: 0 }, { x: 160, y: 80 }, 32)).toBe("horizontal");
    expect(chooseDragDirection({ x: 0, y: 0 }, { x: 80, y: 160 }, 32)).toBe("vertical");
    expect(chooseDragDirection({ x: 0, y: 0 }, { x: 160, y: 125 }, 32)).toBe("free");
    expect(chooseDragDirection({ x: 0, y: 0 }, { x: 120, y: 120 }, 32)).toBe("free");
    expect(chooseDragDirection({ x: 0, y: 0 }, { x: 8, y: 7 }, 32)).toBeUndefined();
  });

  it("constrains cells to the chosen stroke axis", () => {
    expect(constrainCellToDragDirection({ x: 2, y: 3 }, { x: 8, y: 7 }, "horizontal")).toEqual({ x: 8, y: 3 });
    expect(constrainCellToDragDirection({ x: 2, y: 3 }, { x: 8, y: 7 }, "vertical")).toEqual({ x: 2, y: 7 });
  });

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
