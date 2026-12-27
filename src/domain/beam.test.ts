import { describe, expect, it } from "vitest";
import { BEAM, nextQuickType } from "./cellTypes";
import { fullCell } from "./model";
import { withDrawingTags } from "./tagRegistry";
import { BEAM_WIDTH, beamLines, doorframeShapes } from "./tzuratHapetach";
import { buildVectorScene } from "./vectorScene";
import { renderVectorSceneToSvg } from "./vectorSvg";

const row = [0, 1, 2].map((x) => fullCell(x, 0, BEAM));

describe("beam (D-162)", () => {
  it("runs one line edge to edge, with no posts and no tzurat hapetach", () => {
    expect(beamLines(row)).toEqual([{ x1: 0, y1: 0.5, x2: 3, y2: 0.5 }]);
    expect(doorframeShapes(row)).toEqual({ lines: [], posts: [] });
  });

  it("fills the corner where two beams meet", () => {
    const corner = [...row, fullCell(2, 1, BEAM), fullCell(2, 2, BEAM)];
    expect(beamLines(corner)).toContainEqual({ x1: 0, y1: 0.5, x2: 2.5 + BEAM_WIDTH / 2, y2: 0.5 });
    expect(beamLines(corner)).toContainEqual({ x1: 2.5, y1: 0.5 - BEAM_WIDTH / 2, x2: 2.5, y2: 3 });
  });

  it("is exported a third of a cell thick, dark brown in colour and black in monochrome", () => {
    const svg = renderVectorSceneToSvg(buildVectorScene({ cells: row }), { cells: row });
    expect(svg).toContain('stroke="#000000" stroke-width="0.333');
    const colour = renderVectorSceneToSvg(buildVectorScene({ cells: row }), { cells: row, style: "color" });
    expect(colour).toContain('stroke="#5b3413" stroke-width="0.333');
  });

  it("goes back to built in the quick switch, and adds its tag", () => {
    expect(nextQuickType(BEAM)).toBe("built");
    expect(withDrawingTags([], { cells: row })).toEqual(["קורה"]);
  });
});
