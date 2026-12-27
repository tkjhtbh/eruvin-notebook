import { describe, expect, it } from "vitest";
import { fullCell, type LibraryBackup } from "../domain/model";
import { backupSignature, decideFolderStart, hasNotebookContent } from "./folderSync";

const notebook = (cells = [fullCell(0, 0, "built")], extra: object = {}): LibraryBackup => ({
  format: "eruvin-notebook-backup", schemaVersion: 7, exportedAt: "2026-01-01T00:00:00.000Z", cellTypes: [], geometries: [], explanations: [],
  collections: [], customTags: [], personalNotes: [], links: [], drafts: [{ id: "active-board", cells, updatedAt: "2026-01-01T00:00:00.000Z", ...extra }],
} as LibraryBackup);

describe("opening with a data folder (D-171)", () => {
  const base = { localHasContent: true, localSignature: "local", folderSignature: "folder", folderRevision: "r1" };

  it("sends drawings that did not reach the folder instead of deleting them", () => {
    expect(decideFolderStart({ ...base, last: { revision: "r1", signature: "old" } })).toBe("push");
  });
  it("takes the folder when only the folder changed", () => {
    expect(decideFolderStart({ ...base, folderRevision: "r2", last: { revision: "r1", signature: "local" } })).toBe("load");
  });
  it("keeps a copy when both changed, or when the past is unknown", () => {
    expect(decideFolderStart({ ...base, folderRevision: "r2", last: { revision: "r1", signature: "old" } })).toBe("keepAndLoad");
    expect(decideFolderStart(base)).toBe("keepAndLoad");
  });
  it("never lets an empty browser overwrite the folder", () => {
    expect(decideFolderStart({ ...base, localHasContent: false, last: { revision: "r1", signature: "old" } })).toBe("load");
  });
  it("ignores save times and empty fields, but not a changed drawing", async () => {
    const first = await backupSignature(notebook());
    expect(await backupSignature(notebook(undefined, { updatedAt: "2026-02-02T00:00:00.000Z", title: "", strokes: [], explanationId: undefined }))).toBe(first);
    expect(await backupSignature(notebook([fullCell(0, 0, "open")]))).not.toBe(first);
    expect(await backupSignature(notebook([fullCell(1, 0, "built")]))).not.toBe(first);
  });
  it("knows an empty notebook", () => {
    expect(hasNotebookContent(notebook([]))).toBe(false);
    expect(hasNotebookContent(notebook())).toBe(true);
  });
});
