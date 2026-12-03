import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { fullCell, type CellRecord } from "../domain/model";
import type { FreeStroke } from "../domain/freeStrokes";
import { saveBoard } from "./boardSave";
import { loadLibrary, type ExplanationInput } from "./libraryStorage";

const input = (title: string): ExplanationInput => ({ title, source: "עירובין ב", tags: [], content: `הסבר ${title}`, personalNote: "" });
const row = (y: number, from: number, to: number): CellRecord[] => Array.from({ length: to - from + 1 }, (_, index) => fullCell(from + index, y, "built"));
const stroke = (id: string, points: Array<[number, number]>): FreeStroke => ({ id, kind: "pen", color: "#c62828", width: 2, points: points.map(([x, y]) => ({ x, y })) });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  (window as unknown as { indexedDB: IDBFactory }).indexedDB = globalThis.indexedDB;
});

describe("free strokes saved with their drawing (D-104)", () => {
  it("stores a touching stroke with its drawing and leaves a far stroke off the library", async () => {
    const cells = [...row(0, 0, 2), ...row(10, 0, 2)];
    const touching = stroke("touching", [[1, 0.5], [1, 3]]);
    const far = stroke("far", [[40, 40], [41, 41]]);
    await saveBoard({ layers: { cells, overlayCells: [], annotations: [], strokes: [touching, far] }, input: input("לוח") });
    const library = await loadLibrary();
    // The part drawing and the whole-board geometry both carry the touching stroke; the far one is in neither.
    const withStrokes = library.geometries.filter((geometry) => geometry.strokes?.length);
    expect(withStrokes.length).toBeGreaterThan(0);
    for (const geometry of withStrokes) expect(geometry.strokes?.map((item) => item.id)).toEqual(["touching"]);
  });
});
