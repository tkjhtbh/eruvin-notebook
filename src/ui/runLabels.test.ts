import { describe, expect, it } from "vitest";
import { layoutRunLabels } from "./runLabels";

describe("automatic run label placement", () => {
  it("shows both long directions and separates labels at a crossing", () => {
    const labels = layoutRunLabels(
      [{ typeId: "built", line: 0, start: -1, length: 3 }],
      [{ typeId: "built", line: 0, start: -1, length: 3 }],
    );
    expect(labels.map((label) => label.direction)).toEqual(["horizontal", "vertical"]);
    expect(labels[0]?.side).toBe("top");
    expect(labels[1]?.side).toBe("left");
    expect(labels[0]?.length).toBe(3);
    expect(labels[1]?.length).toBe(3);
    expect(labels[0]?.centerY).toBe(-0.25);
    expect(labels[1]?.centerX).toBe(-0.25);
  });

  it("places a single row label just outside the run instead of over its cells", () => {
    const labels = layoutRunLabels([{ typeId: "built", line: 4, start: 0, length: 3 }], []);
    expect(labels[0]).toMatchObject({ centerY: 3.75, side: "top" });
  });

  it("shows one for a single-cell run only once across both axes", () => {
    const labels = layoutRunLabels(
      [{ typeId: "open", line: -2, start: 3, length: 1 }],
      [{ typeId: "open", line: 3, start: -2, length: 1 }],
    );
    expect(labels).toHaveLength(1);
    expect(labels[0]).toMatchObject({ direction: "horizontal", length: 1 });
  });

  it("does not clutter a long run with one-cell labels in the crossing direction", () => {
    const horizontal = [{ typeId: "open", line: 4, start: -2, length: 5 }];
    const vertical = Array.from({ length: 5 }, (_, index) => ({ typeId: "open", line: -2 + index, start: 4, length: 1 }));
    expect(layoutRunLabels(horizontal, vertical)).toHaveLength(1);
    expect(layoutRunLabels(horizontal, vertical)[0]?.length).toBe(5);
  });

  it("uses the longer vertical run instead of one-cell horizontal fragments", () => {
    const horizontal = Array.from({ length: 3 }, (_, index) => ({ typeId: "built", line: -2 + index, start: 4, length: 1 }));
    const vertical = [{ typeId: "built", line: 4, start: -2, length: 3 }];
    expect(layoutRunLabels(horizontal, vertical)).toEqual([expect.objectContaining({ direction: "vertical", length: 3 })]);
  });
});
