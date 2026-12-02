import { describe, expect, it } from "vitest";
import type { OverlayCell } from "../domain/model";
import { layoutOverlayRunLabels } from "./overlayRunLabels";

const row = (count: number, angle: number): OverlayCell[] => Array.from({ length: count }, (_, index) => ({
  id: `cell-${index}`, x: 2 + Math.cos(angle) * index, y: 3 + Math.sin(angle) * index, angle, typeId: "built",
}));

describe("diagonal overlay run labels", () => {
  it("labels a straight diagonal sequence once with its total length", () => {
    expect(layoutOverlayRunLabels(row(5, Math.PI / 4))).toEqual([expect.objectContaining({ length: 5 })]);
  });

  it("labels a single diagonal cell and keeps separated runs distinct", () => {
    expect(layoutOverlayRunLabels(row(1, Math.PI / 4))).toEqual([expect.objectContaining({ length: 1 })]);
    const separated = [...row(2, Math.PI / 4), { ...row(1, Math.PI / 4)[0]!, id: "far", x: 8, y: 9 }];
    expect(layoutOverlayRunLabels(separated).map((label) => label.length)).toEqual([2, 1]);
  });
});
