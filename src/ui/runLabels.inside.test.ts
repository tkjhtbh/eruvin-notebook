import { describe, expect, it } from "vitest";
import { toInsideCellLabels, type RunLabel } from "./runLabels";

describe("toInsideCellLabels", () => {
  const base = { typeId: "built", length: 3 };

  it("puts a horizontal label in the centre of its own row", () => {
    // A horizontal run on line 5: the top label sits at 4.75, the bottom label at 6.25.
    const top: RunLabel = { ...base, direction: "horizontal", centerX: 2.5, centerY: 4.75, side: "top" };
    const bottom: RunLabel = { ...base, direction: "horizontal", centerX: 2.5, centerY: 6.25, side: "bottom" };
    expect(toInsideCellLabels([top, bottom]).map((label) => label.centerY)).toEqual([5.5, 5.5]);
  });

  it("puts a vertical label in the centre of its own column", () => {
    // A vertical run on line 3: the left label sits at 2.75, the right label at 4.25.
    const left: RunLabel = { ...base, direction: "vertical", centerX: 2.75, centerY: 1.5, side: "left" };
    const right: RunLabel = { ...base, direction: "vertical", centerX: 4.25, centerY: 1.5, side: "right" };
    expect(toInsideCellLabels([left, right]).map((label) => label.centerX)).toEqual([3.5, 3.5]);
  });

  it("keeps the along-run position and the length", () => {
    const label: RunLabel = { ...base, direction: "horizontal", centerX: 7.5, centerY: 4.75, side: "top" };
    expect(toInsideCellLabels([label])[0]).toMatchObject({ centerX: 7.5, length: 3 });
  });
});
