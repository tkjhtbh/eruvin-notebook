import { describe, expect, it } from "vitest";
import { validateNotebookBackup } from "../storage/backupStorage";
import { CELL_TYPES, DOORFRAME, nextQuickType } from "./cellTypes";
import { buildDiagonalStroke, analyzeDiagonals } from "./diagonals";
import { summarizeDrawings } from "./drawingSummary";
import { canonicalizeGeometry, computeRuns } from "./geometry";
import { fullCell, type CellRecord } from "./model";
import { withDrawingTags } from "./tagRegistry";
import { doorframeShapes, postTargetAt, togglePost, FRAME_INSET } from "./tzuratHapetach";
import { buildVectorScene } from "./vectorScene";
import { renderVectorSceneToSvg } from "./vectorSvg";

const row = (from: number, to: number, y = 0, type = DOORFRAME) => Array.from({ length: to - from }, (_, index) => fullCell(from + index, y, type));
const byKey = (cells: CellRecord[]) => new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell]));

describe("tzurat hapetach (D-133)", () => {
  it("survives a backup round trip, and a malformed post is rejected", () => {
    const backup = (cells: unknown[]) => ({
      format: "eruvin-notebook-backup", schemaVersion: 5, exportedAt: "2026-12-06T00:00:00.000Z", cellTypes: [...CELL_TYPES],
      geometries: [], explanations: [], collections: [], customTags: [], links: [], personalNotes: [],
      drafts: [{ id: "active-board", cells, updatedAt: "2026-12-06T00:00:00.000Z" }],
    });
    const cells = row(0, 4); cells[2] = togglePost(cells[2]!, "horizontal");
    expect(validateNotebookBackup(JSON.parse(JSON.stringify(backup(cells)))).drafts?.[0]?.cells[2]?.post).toEqual({ horizontal: true });
    expect(() => validateNotebookBackup(backup([{ ...cells[2], post: { horizontal: "yes" } }]))).toThrow();
  });

  it("is cancelled, and never produced, by the quick switch", () => {
    expect(nextQuickType(DOORFRAME)).toBe("built");
    expect([null, "built", "open", DOORFRAME].map((value) => nextQuickType(value))).not.toContain(DOORFRAME);
  });

  it("draws one beam with a post at each end of a run", () => {
    const shapes = doorframeShapes(row(0, 6));
    expect(shapes.lines).toEqual([{ x1: FRAME_INSET, y1: 0.5, x2: 6 - FRAME_INSET, y2: 0.5 }]);
    expect(shapes.posts).toHaveLength(2);
  });

  it("splits a run at a hand-added post, sharing it", () => {
    const cells = row(0, 8);
    const target = postTargetAt(byKey(cells), { x: 3, y: 0 }, { x: 3.9, y: 0.5 })!;
    expect(target).toEqual({ x: 4, y: 0, direction: "horizontal", present: false });
    cells[4] = togglePost(cells[4]!, "horizontal");
    const shapes = doorframeShapes(cells);
    expect(shapes.lines).toHaveLength(2);
    expect(shapes.posts.map((post) => post.x).sort((a, b) => a - b)).toEqual([FRAME_INSET, 4, 8 - FRAME_INSET]);
    expect(computeRuns(cells, "horizontal").map((run) => run.length)).toEqual([4, 4]);
    expect(canonicalizeGeometry(cells).cells[4]!.post).toEqual({ horizontal: true });
    expect(togglePost(cells[4]!, "horizontal").post).toBeUndefined();
  });

  it("turns at a corner with one shared post and leaves the corner uncounted", () => {
    const cells = [...row(0, 4), fullCell(3, 1, DOORFRAME), fullCell(3, 2, DOORFRAME)];
    const shapes = doorframeShapes(cells);
    expect(shapes.lines).toHaveLength(2);
    expect(shapes.posts).toHaveLength(3);
    expect(summarizeDrawings(cells)!.total).toEqual({ total: 5, built: 0, open: 0, doorframe: 5 });
  });

  it("is a third number beside built and open", () => {
    const cells = [...row(0, 3, 0, "built"), ...row(3, 5, 0, "open"), ...row(5, 9)];
    expect(summarizeDrawings(cells)!.total).toEqual({ total: 9, built: 3, open: 2, doorframe: 4 });
    expect(summarizeDrawings(row(0, 3, 0, "built"))!.total).toEqual({ total: 3, built: 3, open: 0 });
  });

  it("gives a lone cell a short beam along the wall it stands in", () => {
    const upright = doorframeShapes([fullCell(0, 0, "built"), fullCell(0, 1, DOORFRAME), fullCell(0, 2, "built")]);
    expect(upright.lines).toEqual([{ x1: 0.5, y1: 1 + FRAME_INSET, x2: 0.5, y2: 2 - FRAME_INSET }]);
    expect(doorframeShapes([fullCell(0, 0, DOORFRAME)]).posts).toHaveLength(2);
  });

  it("works on a diagonal", () => {
    let id = 0;
    const overlays = buildDiagonalStroke({ x: 0, y: 0 }, { x: 4, y: 4 }, DOORFRAME, () => `p${id++}`);
    const shapes = doorframeShapes([], analyzeDiagonals([], overlays));
    expect(shapes.lines).toHaveLength(1);
    expect(shapes.posts).toHaveLength(2);
  });

  it("is exported with beam and posts in both modes", () => {
    const cells = row(0, 4);
    for (const diagramMode of ["cells", "lines"] as const) {
      const svg = renderVectorSceneToSvg(buildVectorScene({ cells }), { cells, diagramMode });
      expect(svg.match(/id="frame-beam-/g)).toHaveLength(1);
      expect(svg.match(/id="frame-post-/g)).toHaveLength(2);
      expect(svg).not.toContain('id="centerline-');
    }
  });

  it("adds its tag once, only to drawings that have one", () => {
    expect(withDrawingTags(["חצר"], { cells: row(0, 2) })).toEqual(["חצר", "צורת הפתח"]);
    expect(withDrawingTags(["צורת הפתח"], { cells: row(0, 2) })).toEqual(["צורת הפתח"]);
    expect(withDrawingTags(["חצר"], { cells: row(0, 2, 0, "open") })).toEqual(["חצר"]);
  });
});
