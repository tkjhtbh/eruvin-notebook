import { describe, expect, it } from "vitest";
import { EMPTY_HISTORY, recordAction, redo, undo } from "./history";
import { fullCell } from "./model";

describe("drawing history", () => {
  it("undoes and redoes an action containing several changed cells", () => {
    const a = fullCell(-2, 1, "built");
    const b = fullCell(-1, 1, "open");
    const action = { label: "ציור", changes: [
      { key: "-2,1", after: a },
      { key: "-1,1", after: b },
    ] };
    const painted = new Map([["-2,1", a], ["-1,1", b]]);
    const undone = undo(recordAction(EMPTY_HISTORY, action), painted);
    expect(undone.cells.size).toBe(0);
    const redone = redo(undone.history, undone.cells);
    expect(redone.cells).toEqual(painted);
  });

  it("clears the redo branch after a new action", () => {
    const cell = fullCell(0, 0, "built");
    const action = { label: "ציור", changes: [{ key: "0,0", after: cell }] };
    const afterUndo = undo(recordAction(EMPTY_HISTORY, action), new Map([["0,0", cell]]));
    const branched = recordAction(afterUndo.history, { label: "ציור חדש", changes: [{ key: "2,0", after: fullCell(2, 0, "open") }] });
    expect(branched.future).toEqual([]);
  });

  it("undoes and redoes edits in the independent diagonal and text layers", () => {
    const before = { overlayCells: [], annotations: [] };
    const after = {
      overlayCells: [{ id: "overlay-1", x: 1, y: 2, angle: 0.7, typeId: "built" }],
      annotations: [{ id: "text-1", x: 3, y: 4, text: "מבוי", fontSize: 16, bold: true, italic: false, underline: false, color: "#123456" }],
    };
    const action = { label: "שכבת-על", changes: [], layersBefore: before, layersAfter: after };
    const first = undo(recordAction(EMPTY_HISTORY, action), new Map(), after);
    expect(first.layers).toEqual(before);
    const second = redo(first.history, first.cells, first.layers);
    expect(second.layers).toEqual(after);
  });
});
