import { describe, expect, it } from "vitest";
import { fullCell, type Fraction, type SubCellRegion } from "./model";
import { buildVectorScene } from "./vectorScene";

const f = (n: number, d = 1): Fraction => ({ n, d });
const region = (xStart: Fraction, xEnd: Fraction, yStart: Fraction, yEnd: Fraction, typeId = "built"): SubCellRegion => ({ xStart, xEnd, yStart, yEnd, typeId });

describe("buildVectorScene", () => {
  it("returns an empty scene without made-up bounds", () => {
    expect(buildVectorScene({ cells: [] })).toEqual({ sceneVersion: 1, bounds: null, primitives: [] });
  });

  it("preserves negative coordinates and emits a single shared edge", () => {
    const scene = buildVectorScene({ cells: [fullCell(-2, 3, "built"), fullCell(-1, 3, "built")] });
    expect(scene.bounds).toEqual({ minX: -2, minY: 3, maxX: 0, maxY: 4 });
    const shared = scene.primitives.filter((item) => item.kind === "line" && item.from.x.n === -1 && item.to.x.n === -1);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({ role: "grid" });
  });

  it("preserves fractional regions and marks a boundary between types as a partition", () => {
    const scene = buildVectorScene({ cells: [{ x: 0, y: 0, regions: [
      region(f(0), f(1, 2), f(0), f(1)),
      region(f(1, 2), f(1), f(0), f(1), "open"),
    ] }] });
    expect(scene.primitives.filter((item) => item.kind === "polygon")).toHaveLength(2);
    expect(scene.primitives).toContainEqual(expect.objectContaining({
      kind: "line", from: { x: f(1, 2), y: f(0) }, to: { x: f(1, 2), y: f(1) }, role: "partition",
    }));
  });

  it("emits one dimension label for each horizontal and vertical run", () => {
    const scene = buildVectorScene({ cells: [
      ...Array.from({ length: 4 }, (_, x) => fullCell(x, 0, "built")),
      ...[1, 2, 3].map((y) => fullCell(3, y, "built")),
    ] });
    const labels = scene.primitives.filter((item) => item.kind === "label");
    expect(labels).toHaveLength(2);
    expect(labels).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: "3", direction: "horizontal" }),
      expect.objectContaining({ text: "3", direction: "vertical" }),
    ]));
  });

  it("labels every courtyard wall once, each outside its own wall (D-090)", () => {
    const cells = [
      ...Array.from({ length: 4 }, (_, x) => fullCell(x, 0, "built")),
      ...Array.from({ length: 4 }, (_, x) => fullCell(x, 3, "built")),
      fullCell(0, 1, "built"), fullCell(3, 1, "built"),
      fullCell(0, 2, "built"), fullCell(3, 2, "built"),
    ];
    const labels = buildVectorScene({ cells }).primitives.filter((item) => item.kind === "label");
    expect(labels.map((label) => `${label.direction}:${label.side}:${label.text}`).sort()).toEqual([
      "horizontal:bottom:2", "horizontal:top:2", "vertical:left:2", "vertical:right:2",
    ]);
  });

  it("collapses a thick wall to one outside number", () => {
    const cells = [
      ...Array.from({ length: 5 }, (_, x) => fullCell(x, 0, "built")),
      ...Array.from({ length: 5 }, (_, x) => fullCell(x, 1, "built")),
    ];
    const labels = buildVectorScene({ cells }).primitives.filter((item) => item.kind === "label" && item.direction === "horizontal");
    // Corner cells of the block are excluded by the existing corner rule (D-079),
    // so the measured length is 3; the point here is a single, outer number.
    expect(labels).toEqual([expect.objectContaining({ text: "3", side: "top" })]);
  });

  it("decides the side per drawing, not per board", () => {
    const line = Array.from({ length: 3 }, (_, x) => fullCell(x, 10, "built"));
    const far = Array.from({ length: 3 }, (_, x) => fullCell(x, 0, "built"));
    const labels = buildVectorScene({ cells: [...line, ...far] }).primitives.filter((item) => item.kind === "label");
    expect(labels).toHaveLength(2);
    expect(labels.every((label) => label.kind === "label" && label.side === "top")).toBe(true);
  });

  it("keeps dimensions for disconnected drawings with matching lengths", () => {
    const cells = [
      fullCell(0, 0, "built"), fullCell(1, 0, "built"),
      fullCell(5, 0, "built"), fullCell(6, 0, "built"),
    ];
    expect(buildVectorScene({ cells }).primitives.filter((item) => item.kind === "label")).toHaveLength(2);
  });

  it("labels a fractional extension of a run in amot and tefachim (D-173)", () => {
    const scene = buildVectorScene({ cells: [fullCell(0, 0, "built"), fullCell(1, 0, "built"), { x: 2, y: 0, regions: [
      region(f(0), f(1, 4), f(0), f(1), "built"), region(f(1, 4), f(1), f(0), f(1), "open"),
    ] }] });
    expect(scene.primitives).toContainEqual(expect.objectContaining({ kind: "label", text: "\u200e2.1½\u200e", direction: "horizontal" }));
  });

  it("produces deterministic primitives regardless of cell insertion order", () => {
    const cells = [fullCell(1, 0, "open"), fullCell(0, 0, "built")];
    expect(buildVectorScene({ cells })).toEqual(buildVectorScene({ cells: [...cells].reverse() }));
  });

  it("renders rotated overlay cells and text without changing the straight grid geometry", () => {
    const scene = buildVectorScene({ cells: [fullCell(0, 0, "built")] }, {
      overlayCells: [{ id: "diagonal-1", x: 1.5, y: 0.5, angle: Math.PI / 4, typeId: "open" }],
      annotations: [{ id: "note-1", x: 2, y: 1, text: "מבוי", fontSize: 18, bold: true, italic: false, underline: true, color: "#123456" }],
    });
    expect(scene.primitives.filter((item) => item.kind === "polygon")).toHaveLength(2);
    expect(scene.primitives).toContainEqual(expect.objectContaining({ kind: "polygon", id: "overlay-diagonal-1", layer: "diagonal" }));
    expect(scene.primitives).toContainEqual(expect.objectContaining({ kind: "text", text: "מבוי", bold: true, underline: true }));
    expect(scene.bounds?.minY).toBeLessThan(0);
  });
});
