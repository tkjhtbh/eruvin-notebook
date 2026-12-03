import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { fullCell, type CellRecord, type LibraryBackup } from "../domain/model";
import { splitBoardIntoDrawings } from "../domain/multiDrawing";
import { createNotebookBackup, importNotebookBackup, validateNotebookBackup } from "./backupStorage";
import { DATABASE_VERSION, openNotebookDatabase } from "./draftStorage";
import { describeBoardDrawings, placedPartsOf, saveBoard } from "./boardSave";
import { deleteExplanation, detachPart, dissolveMultiCard, loadLibrary, mergeIntoMultiCard, saveExplanation, saveMultiCard, type ExplanationInput, type MultiPartInput } from "./libraryStorage";

const input = (title: string): ExplanationInput => ({ title, source: "עירובין ב", tags: [], content: `הסבר ${title}`, personalNote: "" });
const row = (y: number, from: number, to: number): CellRecord[] => Array.from({ length: to - from + 1 }, (_, index) => fullCell(from + index, y, "built"));

function boardParts(cells: CellRecord[], ids: Array<string | undefined> = []): MultiPartInput[] {
  return splitBoardIntoDrawings({ cells, overlayCells: [], annotations: [] }).map((drawing, index) => ({
    explanationId: ids[index], layers: drawing, origin: drawing.origin,
  }));
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  (window as unknown as { indexedDB: IDBFactory }).indexedDB = globalThis.indexedDB;
});

describe("database version", () => {
  it("opens as version 7 and upgrades a version 6 database without losing cards", async () => {
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("eruvin-notebook", 6);
      request.onupgradeneeded = () => {
        for (const name of ["drafts", "geometries", "explanations", "personalNotes", "collections", "customTags", "links", "feedbackNotes"]) request.result.createObjectStore(name, { keyPath: "id" });
        request.transaction!.objectStore("geometries").put({ id: "g", geometryVersion: 1, fingerprint: "f", cells: [fullCell(0, 0, "built")], createdAt: "" });
        request.transaction!.objectStore("explanations").put({ id: "e", geometryId: "g", title: "ישן", source: "", tags: [], content: "", visibility: "private", createdAt: "", updatedAt: "" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    old.close();
    expect(DATABASE_VERSION).toBe(7);
    const database = await openNotebookDatabase();
    expect(database.version).toBe(7);
    database.close();
    const library = await loadLibrary();
    expect(library.explanations.map((item) => item.title)).toEqual(["ישן"]);
    expect(library.explanations[0]!.kind).toBeUndefined();
  });
});

describe("saving a board as a multi-drawing card", () => {
  it("creates one card per drawing plus the multi-drawing card, with automatic names", async () => {
    const cells = [...row(0, 0, 2), ...row(5, 0, 1)];
    const parts = boardParts(cells);
    parts[1]!.title = "המבוי";
    const saved = await saveMultiCard(input("חצר ומבוי"), parts);
    const library = await loadLibrary();
    expect(library.explanations).toHaveLength(3);
    expect(saved.container.kind).toBe("multi");
    expect(saved.container.parts?.map((part) => [part.x, part.y])).toEqual([[0, 0], [0, 5]]);
    expect(saved.parts.map((part) => part.title)).toEqual(["חצר ומבוי — ציור 1", "המבוי"]);
    expect(saved.parts[0]!.source).toBe("עירובין ב");
    expect(library.geometries.find((item) => item.id === saved.container.geometryId)?.cells).toHaveLength(5);
  });

  it("updates the same part cards when the board is saved again, and keeps removed drawings in the library", async () => {
    const first = await saveMultiCard(input("כרטיס"), boardParts([...row(0, 0, 2), ...row(5, 0, 1)]));
    const [a, b] = first.parts;
    // The first drawing grows by one cell; the second is erased from the board.
    const again = await saveMultiCard(input("כרטיס"), boardParts(row(0, 0, 3), [a!.id]), first.container.id);
    expect(again.parts.map((part) => part.id)).toEqual([a!.id]);
    const library = await loadLibrary();
    expect(library.explanations.find((item) => item.id === a!.id)?.geometryId).not.toBe(a!.geometryId);
    expect(library.explanations.some((item) => item.id === b!.id)).toBe(true);
    expect(library.explanations.find((item) => item.id === first.container.id)?.parts).toHaveLength(1);
    // The old combined drawing and the old drawing of "a" are not left behind.
    expect(library.geometries.some((item) => item.id === first.container.geometryId)).toBe(false);
    expect(library.geometries.some((item) => item.id === a!.geometryId)).toBe(false);
  });

  it("keeps the gaps between drawings when a drawing grows in its own card (D-103)", async () => {
    const first = await saveMultiCard(input("כרטיס"), boardParts([...row(0, 0, 2), ...row(0, 5, 6), ...row(4, 0, 1)]));
    const place = (id: string, parts = first.container.parts!) => parts.find((item) => item.explanationId === id)!;
    const at = (x: number, y: number) => first.parts.find((part) => place(part.id).x === x && place(part.id).y === y);
    const [left, right, below] = [at(0, 0), at(5, 0), at(0, 4)];
    // Edited alone, the left drawing grows by two cells to the right and one row down.
    const result = await saveExplanation([...row(0, 0, 4), fullCell(0, 1, "built")], { ...input(left!.title) }, left!.id);
    expect(result.kind === "saved" && result.movedInContainers).toEqual([]);
    let parts = (await loadLibrary()).explanations.find((item) => item.id === first.container.id)!.parts!;
    expect([place(left!.id, parts), place(right!.id, parts), place(below!.id, parts)].map((item) => [item.x, item.y])).toEqual([[0, 0], [7, 0], [0, 5]]);
    // The right drawing grows by one cell on its left: it stays where it was, and the drawings on its left move with it.
    await saveExplanation(row(0, -1, 1), { ...input(right!.title) }, right!.id);
    parts = (await loadLibrary()).explanations.find((item) => item.id === first.container.id)!.parts!;
    expect([place(left!.id, parts), place(right!.id, parts), place(below!.id, parts)].map((item) => [item.x, item.y])).toEqual([[-1, 0], [6, 0], [-1, 5]]);
    const library = await loadLibrary();
    const combined = library.geometries.find((item) => item.id === library.explanations.find((item) => item.id === first.container.id)!.geometryId)!;
    expect(splitBoardIntoDrawings({ cells: combined.cells, overlayCells: [], annotations: [] })).toHaveLength(3);
  });

  it("refuses to overwrite a multi-drawing card as an ordinary card", async () => {
    const first = await saveMultiCard(input("כרטיס"), boardParts([...row(0, 0, 1), ...row(4, 0, 1)]));
    await expect(saveExplanation(row(0, 0, 1), input("כרטיס"), first.container.id)).rejects.toThrow("כרטיס מרובה ציורים");
  });
});

describe("merge, detach, dissolve and delete", () => {
  async function twoCards() {
    const a = await saveExplanation(row(0, 0, 2), input("א"));
    const b = await saveExplanation(row(0, 0, 0), input("ב"));
    if (a.kind !== "saved" || b.kind !== "saved") throw new Error("setup failed");
    return [a.explanation, b.explanation] as const;
  }

  it("merges cards into a new multi-drawing card without copying them", async () => {
    const [a, b] = await twoCards();
    const merged = await mergeIntoMultiCard([a.id, b.id], { title: "יחד" });
    const library = await loadLibrary();
    expect(library.explanations).toHaveLength(3);
    expect(merged.parts?.map((part) => part.explanationId)).toEqual([a.id, b.id]);
    const combined = library.geometries.find((item) => item.id === merged.geometryId)!;
    expect(splitBoardIntoDrawings({ cells: combined.cells, overlayCells: [], annotations: [] })).toHaveLength(2);
    await expect(mergeIntoMultiCard([a.id], { title: "לבד" })).rejects.toThrow("לפחות שני");
  });

  it("detaches a part, and a card left with no parts becomes an ordinary card", async () => {
    const [a, b] = await twoCards();
    const merged = await mergeIntoMultiCard([a.id, b.id], { title: "יחד" });
    await detachPart(merged.id, a.id);
    let container = (await loadLibrary()).explanations.find((item) => item.id === merged.id)!;
    expect(container.parts?.map((part) => part.explanationId)).toEqual([b.id]);
    expect((await loadLibrary()).geometries.find((item) => item.id === container.geometryId)?.cells).toHaveLength(1);
    await detachPart(merged.id, b.id);
    container = (await loadLibrary()).explanations.find((item) => item.id === merged.id)!;
    expect(container.kind).toBeUndefined();
    expect(container.parts).toBeUndefined();
    expect((await loadLibrary()).explanations).toHaveLength(3);
  });

  it("dissolving deletes only the multi-drawing card", async () => {
    const [a, b] = await twoCards();
    const merged = await mergeIntoMultiCard([a.id, b.id], { title: "יחד" });
    await dissolveMultiCard(merged.id);
    const library = await loadLibrary();
    expect(library.explanations.map((item) => item.title).sort()).toEqual(["א", "ב"]);
    expect(library.geometries.some((item) => item.id === merged.geometryId)).toBe(false);
  });

  it("deleting a part card removes it from every multi-drawing card", async () => {
    const [a, b] = await twoCards();
    const merged = await mergeIntoMultiCard([a.id, b.id], { title: "יחד" });
    await deleteExplanation(a.id);
    const container = (await loadLibrary()).explanations.find((item) => item.id === merged.id)!;
    expect(container.parts?.map((part) => part.explanationId)).toEqual([b.id]);
  });
});

describe("backup round trip", () => {
  it("exports schema 3 with the parts and restores them into an empty notebook", async () => {
    const saved = await saveMultiCard(input("כרטיס"), boardParts([...row(0, 0, 1), ...row(3, 0, 1)]));
    const backup = await createNotebookBackup([], {});
    expect(backup.schemaVersion).toBe(3);
    const json = JSON.parse(JSON.stringify(backup)) as LibraryBackup;
    globalThis.indexedDB = new IDBFactory();
    (window as unknown as { indexedDB: IDBFactory }).indexedDB = globalThis.indexedDB;
    await importNotebookBackup(json);
    const container = (await loadLibrary()).explanations.find((item) => item.id === saved.container.id)!;
    expect(container.kind).toBe("multi");
    expect(container.parts).toEqual(saved.container.parts);
  });

  it("repairs a multi-drawing card that points at a missing card, at itself or at another multi card, instead of refusing the file", async () => {
    const saved = await saveMultiCard(input("כרטיס"), boardParts([...row(0, 0, 1), ...row(3, 0, 1)]));
    const backup = JSON.parse(JSON.stringify(await createNotebookBackup([], {}))) as LibraryBackup;
    const container = backup.explanations.find((item) => item.id === saved.container.id)!;
    const keep = container.parts![1]!.explanationId;
    container.parts![0]!.explanationId = "missing";
    container.parts!.push({ explanationId: container.id, x: 0, y: 0 });
    let parsed = validateNotebookBackup(backup);
    expect(parsed.explanations.find((item) => item.id === container.id)!.parts!.map((part) => part.explanationId)).toEqual([keep]);
    expect(container.parts).toHaveLength(3); // the file read is not changed
    container.parts = [{ explanationId: "missing", x: 0, y: 0 }];
    parsed = validateNotebookBackup(backup);
    expect(parsed.explanations.find((item) => item.id === container.id)!.kind).toBeUndefined();
  });
});

describe("saving the board (D-096)", () => {
  const layers = (cells: CellRecord[]) => ({ cells, overlayCells: [], annotations: [] });

  it("saves a board with two drawings as a multi-drawing card by default", async () => {
    const result = await saveBoard({ layers: layers([...row(0, 0, 2), ...row(4, 0, 0)]), input: input("לוח") });
    expect(result.kind === "saved" && result.mode).toBe("multi");
    expect((await loadLibrary()).explanations).toHaveLength(3);
  });

  it("keeps today's behaviour with the switch „כרטיס אחד לכל הלוח”", async () => {
    const result = await saveBoard({ layers: layers([...row(0, 0, 2), ...row(4, 0, 0)]), input: input("לוח"), mode: "single" });
    expect(result.kind === "saved" && result.mode).toBe("single");
    const library = await loadLibrary();
    expect(library.explanations).toHaveLength(1);
    expect(library.explanations[0]!.kind).toBeUndefined();
  });

  it("saves one drawing as an ordinary card", async () => {
    const result = await saveBoard({ layers: layers(row(0, 0, 2)), input: input("לוח") });
    expect(result.kind === "saved" && result.mode).toBe("single");
  });

  it("names drawings from the save window, reuses parts on the next save and adds new drawings as new parts", async () => {
    const first = await saveBoard({ layers: layers([...row(0, 0, 2), ...row(4, 0, 0)]), input: input("לוח"), partDetails: [{ title: "עליון", content: "א" }, { title: "", content: "" }] });
    if (first.kind !== "saved") throw new Error("not saved");
    let library = await loadLibrary();
    const board = [...row(0, 0, 2), ...row(4, 0, 0), ...row(8, 3, 5)];
    const described = describeBoardDrawings(layers(board), first.explanation.id, library);
    expect(described.map((item) => item.title)).toEqual(["עליון", "לוח — ציור 2", ""]);
    const second = await saveBoard({ layers: layers(board), input: input("לוח"), explanationId: first.explanation.id, baseGeometryId: first.geometry.id });
    expect(second.kind === "saved" && second.partCount).toBe(3);
    library = await loadLibrary();
    expect(library.explanations).toHaveLength(4);
    expect(library.explanations.find((item) => item.id === first.explanation.id)?.parts).toHaveLength(3);
  });

  it("turns a multi-drawing card into one ordinary card on request; its drawings stay in the library", async () => {
    const first = await saveBoard({ layers: layers([...row(0, 0, 2), ...row(4, 0, 0)]), input: input("לוח") });
    if (first.kind !== "saved") throw new Error("not saved");
    await saveBoard({ layers: layers([...row(0, 0, 2), ...row(4, 0, 0)]), input: input("לוח"), explanationId: first.explanation.id, baseGeometryId: first.geometry.id, mode: "single" });
    const library = await loadLibrary();
    expect(library.explanations).toHaveLength(3);
    expect(library.explanations.find((item) => item.id === first.explanation.id)?.kind).toBeUndefined();
  });
});

describe("old links (D-099)", () => {
  it("keeps links from an old schema 2 backup through import and the next export, without any screen", async () => {
    const a = await saveExplanation(row(0, 0, 1), input("א"));
    const b = await saveExplanation(row(0, 0, 2), input("ב"));
    if (a.kind !== "saved" || b.kind !== "saved") throw new Error("setup failed");
    const backup = JSON.parse(JSON.stringify(await createNotebookBackup([], {}))) as LibraryBackup;
    backup.schemaVersion = 2;
    backup.links = [{ id: "link-1", fromExplanationId: a.explanation.id, toExplanationId: b.explanation.id, condition: "אם כך אז כך", createdAt: "2026-01-01T00:00:00.000Z" }];
    globalThis.indexedDB = new IDBFactory();
    (window as unknown as { indexedDB: IDBFactory }).indexedDB = globalThis.indexedDB;
    await importNotebookBackup(backup);
    const again = await createNotebookBackup([], {});
    expect(again.schemaVersion).toBe(3);
    expect(again.links.map((link) => link.condition)).toEqual(["אם כך אז כך"]);
    // Deleting a linked card still removes its old link, so the next backup stays valid.
    await deleteExplanation(a.explanation.id);
    const afterDelete = await createNotebookBackup([], {});
    expect(afterDelete.links).toHaveLength(0);
    expect(() => validateNotebookBackup(JSON.parse(JSON.stringify(afterDelete)))).not.toThrow();
  });
});

describe("edge cases between a multi-drawing card and its drawings (D-101, D-102)", () => {
  const layers = (cells: CellRecord[]) => ({ cells, overlayCells: [], annotations: [] });
  const board = () => [...row(0, 0, 3), ...row(5, 0, 1)];
  async function start() {
    const result = await saveBoard({ layers: layers(board()), input: input("לוח"), partDetails: [{ title: "קיר", content: "הסבר חשוב" }, { title: "לחי", content: "" }] });
    if (result.kind !== "saved") throw new Error("not saved");
    return result;
  }

  it("asks before erasing a drawing changes its card; kept, it comes back when drawn again on the same place (D-102)", async () => {
    const first = await start();
    const wallId = (await loadLibrary()).explanations.find((item) => item.title === "קיר")!.id;
    const asked = await saveBoard({ layers: layers(row(5, 0, 1)), input: input("לוח"), explanationId: first.explanation.id, mode: "multi" });
    expect(asked.kind === "conflicts" && asked.conflicts.map((item) => [item.kind, item.title])).toEqual([["erased", "קיר"]]);
    // Nothing was saved before the answer.
    expect((await loadLibrary()).explanations.find((item) => item.id === first.explanation.id)!.parts).toHaveLength(2);
    const erased = await saveBoard({ layers: layers(row(5, 0, 1)), input: input("לוח"), explanationId: first.explanation.id, mode: "multi", decisions: { [wallId]: "keep" } });
    if (erased.kind !== "saved") throw new Error("not saved");
    expect(erased.newlyRemoved.map((item) => item.title)).toEqual(["קיר"]);
    expect((await loadLibrary()).explanations.find((item) => item.id === wallId)?.content).toBe("הסבר חשוב");
    const redrawn = await saveBoard({ layers: layers([...row(0, 0, 4), ...row(5, 0, 1)]), input: input("לוח"), explanationId: first.explanation.id, mode: "multi", removedParts: erased.removedParts });
    if (redrawn.kind !== "saved") throw new Error("not saved");
    expect(redrawn.restored.map((item) => item.title)).toEqual(["קיר"]);
    expect((await loadLibrary()).explanations).toHaveLength(3);
  });

  it("deletes the card of an erased drawing only when the user says so", async () => {
    const first = await start();
    const wallId = (await loadLibrary()).explanations.find((item) => item.title === "קיר")!.id;
    const result = await saveBoard({ layers: layers(row(5, 0, 1)), input: input("לוח"), explanationId: first.explanation.id, mode: "multi", decisions: { [wallId]: "delete" } });
    if (result.kind !== "saved") throw new Error("not saved");
    expect(result.deleted.map((item) => item.title)).toEqual(["קיר"]);
    expect(result.removedParts).toEqual([]);
    expect((await loadLibrary()).explanations.some((item) => item.id === wallId)).toBe(false);
  });

  it("a card nobody wrote in follows the board without a question", async () => {
    const first = await saveBoard({ layers: layers(board()), input: input("לוח") });
    if (first.kind !== "saved") throw new Error("not saved");
    const result = await saveBoard({ layers: layers(row(0, 0, 3)), input: input("לוח"), explanationId: first.explanation.id, mode: "multi" });
    if (result.kind !== "saved") throw new Error("not saved");
    expect(result.deleted.map((item) => item.title)).toEqual(["לוח — ציור 2"]);
    expect((await loadLibrary()).explanations).toHaveLength(2);
  });

  it("asks about joining two drawings; kept, undoing the join brings the card back", async () => {
    const first = await start();
    const jointId = (await loadLibrary()).explanations.find((item) => item.title === "לחי")!.id;
    const joined = [...row(0, 0, 3), fullCell(0, 1, "built"), fullCell(0, 2, "built"), fullCell(0, 3, "built"), fullCell(0, 4, "built"), ...row(5, 0, 1)];
    const asked = await saveBoard({ layers: layers(joined), input: input("לוח"), explanationId: first.explanation.id, mode: "multi" });
    expect(asked.kind === "conflicts" && asked.conflicts.map((item) => [item.kind, item.title, item.intoTitle])).toEqual([["joined", "לחי", "קיר"]]);
    const afterJoin = await saveBoard({ layers: layers(joined), input: input("לוח"), explanationId: first.explanation.id, mode: "multi", decisions: { [jointId]: "keep" } });
    if (afterJoin.kind !== "saved") throw new Error("not saved");
    const undone = await saveBoard({ layers: layers(board()), input: input("לוח"), explanationId: first.explanation.id, mode: "multi", removedParts: afterJoin.removedParts });
    if (undone.kind !== "saved") throw new Error("not saved");
    expect(undone.restored.map((item) => item.title)).toEqual(["לחי"]);
    expect((await loadLibrary()).explanations).toHaveLength(3);
  });

  it("asks about a drawing cut in two: one card, or a card for every piece", async () => {
    const first = await start();
    const wallId = (await loadLibrary()).explanations.find((item) => item.title === "קיר")!.id;
    const cut = [fullCell(0, 0, "built"), fullCell(2, 0, "built"), fullCell(3, 0, "built"), ...row(5, 0, 1)];
    const asked = await saveBoard({ layers: layers(cut), input: input("לוח"), explanationId: first.explanation.id, mode: "multi" });
    expect(asked.kind === "conflicts" && asked.conflicts.map((item) => [item.kind, item.pieces])).toEqual([["split", 2]]);
    const together = await saveBoard({ layers: layers(cut), input: input("לוח"), explanationId: first.explanation.id, mode: "multi", decisions: { [wallId]: "together" } });
    expect(together.kind === "saved" && together.partCount).toBe(2);
    const apart = await saveBoard({ layers: layers(cut), input: input("לוח"), explanationId: first.explanation.id, mode: "multi", decisions: { [wallId]: "apart" } });
    expect(apart.kind === "saved" && apart.partCount).toBe(3);
    const library = await loadLibrary();
    expect(library.explanations.find((item) => item.id === wallId)!.content).toBe("הסבר חשוב");
    expect(library.explanations).toHaveLength(4);
  });

  it("asks about a drawing whose card was deleted in the library, and about the board's own deleted card", async () => {
    const first = await start();
    const library = await loadLibrary();
    const wall = library.explanations.find((item) => item.title === "קיר")!;
    const knownParts = placedPartsOf(first.explanation, library).map((part) => ({ ...part, title: library.explanations.find((item) => item.id === part.explanationId)!.title }));
    await deleteExplanation(wall.id);
    const options = { layers: layers(board()), input: input("לוח"), explanationId: first.explanation.id, mode: "multi" as const, knownParts };
    const asked = await saveBoard(options);
    expect(asked.kind === "conflicts" && asked.conflicts.map((item) => [item.kind, item.title, item.drawing?.cells.length])).toEqual([["partDeleted", "קיר", 4]]);
    const saved = await saveBoard({ ...options, decisions: { [wall.id]: "newCard" } });
    expect(saved.kind === "saved" && saved.partCount).toBe(2);
    await deleteExplanation(first.explanation.id);
    const gone = await saveBoard({ layers: layers(board()), input: input("לוח"), explanationId: first.explanation.id, mode: "multi" });
    expect(gone.kind === "conflicts" && gone.conflicts.map((item) => item.kind)).toEqual(["cardDeleted"]);
    const again = await saveBoard({ layers: layers(board()), input: input("לוח"), explanationId: first.explanation.id, mode: "multi", decisions: { board: "newCard" } });
    expect(again.kind === "saved" && again.explanation.id).not.toBe(first.explanation.id);
  });

  it("a drawing's own card stays one card even with several drawings, and storage refuses to nest it", async () => {
    const first = await start();
    const wall = (await loadLibrary()).explanations.find((item) => item.title === "קיר")!;
    const alone = await saveBoard({ layers: layers([...row(0, 0, 3), ...row(4, 0, 0)]), input: input("קיר"), explanationId: wall.id, mode: "multi" });
    expect(alone.kind === "saved" && alone.mode).toBe("single");
    await expect(saveMultiCard(input("קיר"), boardParts([...row(0, 0, 3), ...row(4, 0, 0)]), wall.id)).rejects.toThrow("חלק מכרטיס מרובה ציורים");
    const container = (await loadLibrary()).explanations.find((item) => item.id === first.explanation.id)!;
    expect(container.parts).toHaveLength(2);
  });

  it("keeps the board's memory of removed drawings through a backup", async () => {
    const backup = JSON.parse(JSON.stringify(await createNotebookBackup([], { removedParts: [{ explanationId: "gone", x: 1, y: 2 }] }))) as LibraryBackup;
    expect(validateNotebookBackup(backup).drafts?.at(-1)?.removedParts).toEqual([{ explanationId: "gone", x: 1, y: 2 }]);
  });
});
