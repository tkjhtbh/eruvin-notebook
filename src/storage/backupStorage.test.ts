import { describe, expect, it } from "vitest";
import { CELL_TYPES } from "../domain/cellTypes";
import { fullCell, type LibraryBackup } from "../domain/model";
import { validateNotebookBackup } from "./backupStorage";

function validBackup(): LibraryBackup {
  const geometry = {
    id: "geometry-1", geometryVersion: 1, fingerprint: "hash", createdAt: "2026-01-01T00:00:00.000Z",
    cells: [fullCell(-1, 2, "built")],
  };
  return {
    format: "eruvin-notebook-backup", schemaVersion: 1, exportedAt: "2026-01-01T00:00:00.000Z",
    cellTypes: [...CELL_TYPES], geometries: [geometry],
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
  it("accepts free strokes in a draft and refuses broken ones (D-101)", () => {
    const good = validBackup();
    good.drafts![0].strokes =[{ id: "s1", kind: "marker", color: "#1565c0", width: 8, points: [{ x: 0.5, y: 1.25 }, { x: 2, y: 3 }] }];
    expect(validateNotebookBackup(good).drafts![0].strokes?.[0].id).toBe("s1");
    const bad = validBackup();
    bad.drafts![0].strokes =[{ id: "s2", kind: "crayon", color: "#000000", width: 2, points: [{ x: 0, y: 0 }] }] as never;
    expect(() => validateNotebookBackup(bad)).toThrow();
  });

  it("accepts a complete backup and retains private notes and active draft", () => {
    const parsed = validateNotebookBackup(validBackup());
    expect(parsed.explanations).toHaveLength(2);
    expect(parsed.personalNotes[0].content).toBe("פרטי");
    expect(parsed.drafts?.[0].cells).toHaveLength(1);
    expect(parsed.drafts?.[0].title).toBe("ציור חדש");
    expect(parsed.drafts?.[0].explanation).toBe("הסבר על הלוח");
    expect(parsed.links[0].condition).toContain("אם המבוי");
  });

  it("retains linked Otzaria source metadata and still accepts older free-text sources", () => {
    const backup = validBackup();
    backup.explanations[0].sourceReference = { bookUid: "id:42", bookId: "עירובין", type: "text", title: "רש\"י עירובין", reference: "עירובין דף כג", index: 123, isPdf: false, bookPath: "ש\"ס, בבלי" };
    const parsed = validateNotebookBackup(backup);
    expect(parsed.explanations[0].sourceReference?.bookUid).toBe("id:42");
    expect(parsed.explanations[1].sourceReference).toBeUndefined();
  });

  it("preserves diagonal overlay cells and formatted canvas text", () => {
    const backup = validBackup();
    const overlayCells = [{ id: "diagonal-1", x: 1.25, y: -0.5, angle: 0.7, typeId: "built" }];
    const annotations = [{ id: "note-1", x: 2, y: 1, text: "מבוי", fontSize: 18, bold: true, italic: false, underline: true, color: "#123456" }];
    backup.geometries[0].overlayCells = overlayCells;
    backup.geometries[0].annotations = annotations;
    backup.drafts![0]!.overlayCells = overlayCells;
    backup.drafts![0]!.annotations = annotations;
    const parsed = validateNotebookBackup(backup);
    expect(parsed.geometries[0].overlayCells).toEqual(overlayCells);
    expect(parsed.drafts?.[0].annotations).toEqual(annotations);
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

  it("still loads schema 1 and 2 files (no multi-drawing fields) and rejects unknown newer files", () => {
    for (const schemaVersion of [1, 2]) {
      const parsed = validateNotebookBackup({ ...validBackup(), schemaVersion });
      expect(parsed.schemaVersion).toBe(4);
      expect(parsed.explanations.every((item) => item.kind === undefined && item.parts === undefined)).toBe(true);
      expect(parsed.links).toHaveLength(1);
    }
    expect(() => validateNotebookBackup({ ...validBackup(), schemaVersion: 5 })).toThrow("גרסתו אינה נתמכת");
  });

  it("accepts a multi-drawing card and rejects parts on an ordinary card", () => {
    const backup = validBackup();
    backup.schemaVersion = 3;
    backup.explanations.push({ ...backup.explanations[1]!, id: "multi-1", kind: "multi", parts: [{ explanationId: "explanation-1", x: 0, y: 0 }, { explanationId: "explanation-2", x: -5, y: 0 }] });
    expect(validateNotebookBackup(backup).explanations[2]!.parts).toHaveLength(2);
    const broken = validBackup();
    broken.explanations[0]!.parts = [{ explanationId: "explanation-2", x: 0, y: 0 }];
    expect(() => validateNotebookBackup(broken)).toThrow("קובץ הגיבוי פגום: הסברים");
  });
});
