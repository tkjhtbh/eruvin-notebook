import { describe, expect, it } from "vitest";
import { fullCell } from "./model";
import { sanitizeFreeStrokes, type FreeStroke } from "./freeStrokes";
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

  it("writes a closed shape as a polygon frame with a body line inside it, and an open line as a polyline with no body", () => {
    const shape: FreeStroke = { ...stroke, id: "shape", kind: "pen", closed: true, fill: "#bbdefb", points: [{ x: 4.5, y: 0.5 }, { x: 6.5, y: 0.5 }, { x: 6.5, y: 2 }] };
    const svg = renderVectorSceneToSvg(buildVectorScene({ cells }, { strokes: [shape, { ...stroke, id: "line" }] }), { cells });
    expect(svg).toMatch(/<polygon id="free-stroke-shape" points="[^"]+" fill="none" stroke="#c62828"/);
    expect(svg).toMatch(/<polygon id="free-stroke-shape-body" points="[^"]+" fill="none" stroke="#bbdefb"/);
    expect(svg).toMatch(/<polyline id="free-stroke-line" points="[^"]+" fill="none"/);
  });

  it("writes a closed shape without a fill as an unfilled polygon", () => {
    const shape: FreeStroke = { ...stroke, id: "plain", kind: "pen", closed: true, points: [{ x: 4.5, y: 0.5 }, { x: 6.5, y: 0.5 }, { x: 6.5, y: 2 }] };
    const svg = renderVectorSceneToSvg(buildVectorScene({ cells }, { strokes: [shape] }), { cells });
    expect(svg).toMatch(/<polygon id="free-stroke-plain" points="[^"]+" fill="none"/);
  });
});

describe("dashed free strokes", () => {
  const dashed: FreeStroke = { ...stroke, id: "d", kind: "pen", dashed: true, fill: "#bbdefb" };

  it("keeps the flag when read from storage and refuses a bad value", () => {
    expect(sanitizeFreeStrokes([dashed])?.[0].dashed).toBe(true);
    expect(sanitizeFreeStrokes([{ ...dashed, dashed: "yes" }])).toBeUndefined();
  });

  it("exports the same dashes on the frame and the body", () => {
    const svg = renderVectorSceneToSvg(buildVectorScene({ cells }, { strokes: [dashed] }), { cells });
    expect(svg.match(/stroke-dasharray="0\.5 0\.5"/g)).toHaveLength(2);
  });

  it("leaves a continuous line without dashes", () => {
    expect(renderVectorSceneToSvg(buildVectorScene({ cells }, { strokes: [stroke] }), { cells })).not.toContain("stroke-dasharray=\"0.5");
  });
});

describe("arrow (D-166)", () => {
  const arrow: FreeStroke = { id: "a", kind: "pen", color: "#c62828", width: 8, fill: "#bbdefb", dashed: true, arrow: true, points: [{ x: 0, y: 0 }, { x: 3, y: 0 }] };

  it("keeps the flag and exports a solid head in both colors", () => {
    expect(sanitizeFreeStrokes([arrow])?.[0].arrow).toBe(true);
    const svg = renderVectorSceneToSvg(buildVectorScene({ cells }, { strokes: [arrow] }), { cells });
    expect(svg).toContain('id="free-stroke-a-head"');
    expect(svg).toContain('id="free-stroke-a-head-body"');
    expect(svg.match(/stroke-dasharray="0\.5 0\.5"/g)).toHaveLength(2);
  });
});
