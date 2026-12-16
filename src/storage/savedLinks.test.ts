import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { fullCell } from "../domain/model";
import { createNotebookBackup, importNotebookBackup, replaceNotebookWithBackup, validateNotebookBackup } from "./backupStorage";
import { loadActiveDraft, saveActiveDraft } from "./draftStorage";
import { assignExplanationToCollection, deleteExplanation, loadLibrary, moveExplanationInCollection, saveCollection, saveExplanation, type ExplanationInput } from "./libraryStorage";

const input = (title: string): ExplanationInput => ({ title, source: "", tags: [], content: "", personalNote: "" });
const stroke = { id: "s1", kind: "pen" as const, color: "#c62828", width: 4, points: [{ x: 0, y: 0 }, { x: 2, y: 2 }] };

async function saved(title: string, width: number, id?: string, base?: string) {
  const result = await saveExplanation(Array.from({ length: width }, (_, x) => fullCell(x, 0, "built")), input(title), id, base);
  if (result.kind !== "saved") throw new Error("לא נשמר");
  return result;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  (window as unknown as { indexedDB: IDBFactory }).indexedDB = globalThis.indexedDB;
});

describe("links between saved records (D-151)", () => {
  it("a saved copy loads again after the card on the board was deleted", async () => {
    const card = await saved("נמחק", 3);
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built")];
    await saveActiveDraft(cells, { explanationId: card.explanation.id, baseGeometryId: card.geometry.id, title: "נמחק" });
    await deleteExplanation(card.explanation.id);
    const copy = JSON.parse(JSON.stringify(await createNotebookBackup(cells, { explanationId: card.explanation.id, baseGeometryId: card.geometry.id, title: "נמחק" }))) as unknown;
    await replaceNotebookWithBackup(copy);
    const draft = await loadActiveDraft();
    expect(draft?.cells).toHaveLength(2);
    expect(draft?.title).toBe("נמחק");
    expect(draft?.explanationId).toBeUndefined();
    expect(draft?.baseGeometryId).toBeUndefined();
  });

  it("keeps a valid link between the draft and its card", async () => {
    const card = await saved("קיים", 3);
    const backup = validateNotebookBackup(await createNotebookBackup([], { explanationId: card.explanation.id, baseGeometryId: card.geometry.id }));
    expect(backup.drafts?.[0]).toMatchObject({ explanationId: card.explanation.id, baseGeometryId: card.geometry.id });
  });

  it("does not import over a board with only free drawing unless the user agreed", async () => {
    const backup = await createNotebookBackup([fullCell(0, 0, "built")], {});
    await saveActiveDraft([], { strokes: [stroke] });
    await expect(importNotebookBackup(backup)).rejects.toThrow("למנוע דריסה");
    expect((await loadActiveDraft())?.strokes).toHaveLength(1);
    await importNotebookBackup(backup, { replaceActiveDraft: true });
    expect((await loadActiveDraft())?.cells).toHaveLength(1);
  });

  it("never imports over a library that has cards", async () => {
    const backup = await createNotebookBackup([], {});
    await saved("קיים", 3);
    await expect(importNotebookBackup(backup, { replaceActiveDraft: true })).rejects.toThrow("למנוע דריסה");
  });

  it("saving a changed drawing keeps its card in the collection", async () => {
    const collection = await saveCollection({ title: "מבוי" });
    const card = await saved("ראשון", 3);
    await assignExplanationToCollection(card.explanation.id, collection.id);
    await saved("ראשון", 5, card.explanation.id, card.geometry.id);
    expect((await loadLibrary()).explanations[0]).toMatchObject({ collectionId: collection.id, collectionOrder: 0 });
  });

  it("moves a card inside a collection even when the stored order is missing", async () => {
    const collection = await saveCollection({ title: "מבוי" });
    const first = await saved("א", 3); const second = await saved("ב", 4);
    await assignExplanationToCollection(first.explanation.id, collection.id);
    await assignExplanationToCollection(second.explanation.id, collection.id);
    await moveExplanationInCollection(second.explanation.id, -1);
    const order = (await loadLibrary()).explanations.sort((a, b) => a.collectionOrder! - b.collectionOrder!).map((item) => item.title);
    expect(order).toEqual(["ב", "א"]);
  });
});
