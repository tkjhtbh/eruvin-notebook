import { describe, expect, it } from "vitest";
import { CELL_TYPES, nextQuickType } from "./cellTypes";

describe("cell type registry and quick tool", () => {
  it("defines built and open as separate types", () => {
    expect(CELL_TYPES.map(({ id }) => id)).toEqual(["built", "open", "doorframe", "beam", "lechi"]);
  });

  it("cycles empty to built, built to open, and open to built", () => {
    expect(nextQuickType(null)).toBe("built");
    expect(nextQuickType("built")).toBe("open");
    expect(nextQuickType("open")).toBe("built");
  });
});
