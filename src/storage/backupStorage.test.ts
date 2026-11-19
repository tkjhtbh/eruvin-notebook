import { describe, expect, it } from "vitest";
import { CELL_TYPES } from "../domain/cellTypes";
import { fullCell } from "../domain/model";
import { validateNotebookBackup } from "./backupStorage";

function validBackup() {
  const geometry = {
    id: "geometry-1", geometryVersion: 1, fingerprint: "hash", createdAt: "2026-01-01T00:00:00.000Z",
    cells: [fullCell(-1, 2, "built")],
  };
  return {
    format: "eruvin-notebook-backup", schemaVersion: 1, exportedAt: "2026-01-01T00:00:00.000Z",
    cellTypes: CELL_TYPES, geometries: [geometry],
    explanations: [
      { id: "explanation-1", geometryId: geometry.id, title: "מבוי", source: "עירובין דף ה", tags: ["מבוי"], content: "הסבר", visibility: "private", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", collectionId: "collection-1", collectionOrder: 0 },
      { id: "explanation-2", geometryId: geometry.id, title: "חצר", source: "עירובין דף ו", tags: ["חצר"], content: "הסבר נוסף", visibility: "private", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
    ],
    collections: [{ id: "collection-1", title: "סוגיה", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }],
    customTags: [{ id: "my-tag", title: "תגית אישית", createdAt: "2026-01-01T00:00:00.000Z" }],
    links: [{ id: "link-1", fromExplanationId: "explanation-1", toExplanationId: "explanation-2", condition: "אם המבוי כך אז החצר כך", createdAt: "2026-01-01T00:00:00.000Z" }],
    personalNotes: [{ id: "note-1", explanationId: "explanation-1", content: "פרטי", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" }],
    drafts: [{ id: "active-board", cells: [fullCell(0, 0, "open")], updatedAt: "2026-01-01T00:00:00.000Z", title: "ציור חדש", explanation: "הסבר על הלוח" }],
  };
}

describe("notebook backup validation", () => {
  it("accepts a complete backup and retains private notes and active draft", () => {
    const parsed = validateNotebookBackup(validBackup());
    expect(parsed.explanations).toHaveLength(2);
    expect(parsed.personalNotes[0].content).toBe("פרטי");
    expect(parsed.drafts?.[0].cells).toHaveLength(1);
    expect(parsed.drafts?.[0].title).toBe("ציור חדש");
    expect(parsed.drafts?.[0].explanation).toBe("הסבר על הלוח");
    expect(parsed.links[0].condition).toContain("אם המבוי");
  });

  it("rejects a backup with broken references", () => {
    const backup = validBackup();
    backup.explanations[0].geometryId = "missing";
    expect(() => validateNotebookBackup(backup)).toThrow("מפנה לציור או לאוסף חסר");
  });

  it("rejects malformed grid data", () => {
    const backup = validBackup();
    backup.geometries[0].cells[0].regions[0].xStart.d = 0;
    expect(() => validateNotebookBackup(backup)).toThrow("קובץ הגיבוי פגום: ציורים");
  });
});
