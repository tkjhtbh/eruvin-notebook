import { describe, expect, it } from "vitest";
import { canonicalizeGeometry, computeRuns, cornerCellKeys, fingerprintGeometry, openCornerCellKeys } from "./geometry";
import { fullCell, type CellRecord } from "./model";
import { validateNotebookBackup } from "../storage/backupStorage";
import { CELL_TYPES } from "./cellTypes";

// Only the wall itself: the top row for horizontal runs, the left column for vertical ones.
const lengths = (cells: CellRecord[], direction: "horizontal" | "vertical") => computeRuns(cells, direction).filter((run) => run.line === 0).map((run) => run.length).sort((a, b) => a - b);
// L: top row 0..4, left column 1..3; (0,0) is a dark corner counted nowhere.
const lShape = () => [...[0, 1, 2, 3, 4].map((x) => fullCell(x, 0, "built")), ...[1, 2, 3].map((y) => fullCell(0, y, "built"))];
const withCount = (cells: CellRecord[], x: number, y: number, count: CellRecord["count"]) => cells.map((cell) => cell.x === x && cell.y === y ? { ...cell, count } : cell);

describe("manual count override (D-091)", () => {
  it("leaves automatic counting untouched without overrides", () => {
    expect(lengths(lShape(), "horizontal")).toEqual([4]);
    expect(lengths(lShape(), "vertical")).toEqual([3]);
    expect(cornerCellKeys(lShape())).toEqual(new Set(["0,0"]));
  });

  it("counts a dark corner in one direction only when told so", () => {
    const cells = withCount(lShape(), 0, 0, { horizontal: "count" });
    expect(lengths(cells, "horizontal")).toEqual([5]);
    expect(lengths(cells, "vertical")).toEqual([3]);
    expect(cornerCellKeys(cells).has("0,0")).toBe(false);
  });

  it("skips a cell in the middle of a wall, splitting the run", () => {
    const cells = withCount(lShape(), 2, 0, { horizontal: "skip" });
    expect(lengths(cells, "horizontal")).toEqual([1, 2]);
  });

  it("marks a cell skipped both ways as not counted", () => {
    const built = withCount(lShape(), 4, 0, { horizontal: "skip", vertical: "skip" });
    expect(cornerCellKeys(built).has("4,0")).toBe(true);
    const open = [fullCell(0, 0, "open"), fullCell(1, 0, "open")].map((cell, index) => index === 1 ? { ...cell, count: { horizontal: "skip" as const, vertical: "skip" as const } } : cell);
    expect(openCornerCellKeys(open)).toEqual(new Set(["1,0"]));
  });

  it("keeps old fingerprints and changes it only when an override exists", async () => {
    const plain = lShape();
    expect(canonicalizeGeometry(plain).canonicalJson).not.toContain("\"h\"");
    const overridden = withCount(plain, 0, 0, { horizontal: "count" });
    expect(await fingerprintGeometry(overridden)).not.toBe(await fingerprintGeometry(plain));
    expect(canonicalizeGeometry(overridden).cells.find((cell) => cell.x === 0 && cell.y === 0)?.count).toEqual({ horizontal: "count" });
    expect(canonicalizeGeometry(withCount(plain, 0, 0, {})).canonicalJson).toBe(canonicalizeGeometry(plain).canonicalJson);
  });

  it("accepts schema 1 and 2 backups and rejects a malformed override", () => {
    const backup = (schemaVersion: number, cells: unknown[]) => ({
      format: "eruvin-notebook-backup", schemaVersion, exportedAt: "2026-12-03T00:00:00.000Z", cellTypes: [...CELL_TYPES],
      geometries: [], explanations: [], collections: [], customTags: [], links: [], personalNotes: [],
      drafts: [{ id: "active-board", cells, updatedAt: "2026-12-03T00:00:00.000Z" }],
    });
    expect(validateNotebookBackup(backup(1, lShape())).drafts?.[0]?.cells).toHaveLength(8);
    expect(validateNotebookBackup(backup(2, withCount(lShape(), 0, 0, { vertical: "skip" }))).drafts?.[0]?.cells[0]?.count).toEqual({ vertical: "skip" });
    expect(() => validateNotebookBackup(backup(2, withCount(lShape(), 0, 0, { vertical: "maybe" as never })))).toThrow();
    expect(validateNotebookBackup(backup(3, lShape())).drafts?.[0]?.cells).toHaveLength(8);
    expect(validateNotebookBackup(backup(4, lShape())).drafts?.[0]?.cells).toHaveLength(8);
    expect(validateNotebookBackup(backup(5, lShape())).drafts?.[0]?.cells).toHaveLength(8);
    expect(() => validateNotebookBackup(backup(6, lShape()))).toThrow();
  });
});
