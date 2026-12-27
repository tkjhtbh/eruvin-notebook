import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { fullCell } from "../domain/model";
import type { FreeStroke } from "../domain/freeStrokes";
import { loadLibrary, saveExplanation, type ExplanationInput } from "./libraryStorage";

const input: ExplanationInput = { title: "לוח", source: "עירובין ב", tags: [], content: "הסבר", personalNote: "" };
const cells = [fullCell(0, 0, "built")];
const line: FreeStroke = { id: "s", kind: "pen", color: "#c62828", width: 4, points: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 3 }] };

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  (window as unknown as { indexedDB: IDBFactory }).indexedDB = globalThis.indexedDB;
});

describe("restyling a saved line is kept", () => {
  it.each([{ dashed: true }, { fill: "#bbdefb" }, { closed: true }])("saves a change of %o only", async (patch) => {
    const first = await saveExplanation(cells, input, undefined, undefined, undefined, { strokes: [line] });
    if (first.kind !== "saved") throw new Error(first.kind);
    await saveExplanation(cells, input, first.explanation.id, first.explanation.geometryId, undefined, { strokes: [{ ...line, ...patch }] });
    const library = await loadLibrary();
    const geometry = library.geometries.find((item) => item.id === library.explanations[0].geometryId);
    expect(geometry?.strokes?.[0]).toMatchObject(patch);
  });
});
