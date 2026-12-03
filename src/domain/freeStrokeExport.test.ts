import { describe, expect, it } from "vitest";
import { fullCell } from "./model";
import type { FreeStroke } from "./freeStrokes";
import { buildVectorScene } from "./vectorScene";
import { renderVectorSceneToSvg } from "./vectorSvg";

const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built")];
const stroke: FreeStroke = { id: "s1", kind: "marker", color: "#c62828", width: 8, points: [{ x: 0.5, y: 0.5 }, { x: 3.5, y: 2 }] };

describe("free strokes in export (D-103)", () => {
  it("adds strokes above the figure without changing the figure's cells or labels", () => {
    const plain = buildVectorScene({ cells });
    const withStroke = buildVectorScene({ cells }, { strokes: [stroke] });
    expect(withStroke.primitives.filter((item) => item.kind !== "stroke")).toEqual(plain.primitives);
    const strokePrimitive = withStroke.primitives.find((item) => item.kind === "stroke");
    expect(strokePrimitive).toMatchObject({ kind: "stroke", color: "#c62828", width: 0.25, opacity: 0.4 });
  });

  it("widens the bounds to cover a stroke that lies outside the figure", () => {
    const scene = buildVectorScene({ cells }, { strokes: [{ ...stroke, points: [{ x: 5, y: 4 }, { x: 6, y: 4 }] }] });
    expect(scene.bounds?.maxX).toBe(6);
    expect(scene.bounds?.maxY).toBe(4);
  });

  it("writes strokes into the SVG after the figure and keeps the counts unchanged", () => {
    const plainSvg = renderVectorSceneToSvg(buildVectorScene({ cells }), { cells });
    const svg = renderVectorSceneToSvg(buildVectorScene({ cells }, { strokes: [stroke] }), { cells, showDimensions: true });
    expect(svg).toContain('id="free-stroke-s1"');
    expect(svg.indexOf("free-stroke-s1")).toBeGreaterThan(svg.indexOf('<g id="diagram"'));
    expect(plainSvg).not.toContain("free-stroke");
  });
});
