import { describe, expect, it } from "vitest";
import { fullCell, type DiagramExplanation, type DiagramGeometry } from "./model";
import { exportEntries, multiCardExplanationText } from "./multiExport";
import { composeParts, containersOf, groupDrawingsByPart, keepGaps, layoutSideBySide, matchDrawingsToParts, placeGeometry, planMerge, resolvePartCollisions, splitBoardIntoDrawings } from "./multiDrawing";

const geometry = (id: string, cells: Array<[number, number]>): DiagramGeometry => ({ id, geometryVersion: 1, fingerprint: id, createdAt: "", cells: cells.map(([x, y]) => fullCell(x, y, "built")) });
const card = (id: string, geometryId: string, extra: Partial<DiagramExplanation> = {}): DiagramExplanation => ({ id, geometryId, title: id, source: "", tags: [], content: "", visibility: "private", createdAt: "", updatedAt: "", ...extra });
const text = (id: string, x: number, y: number) => ({ id, x, y, text: "t", fontSize: 16, bold: false, italic: false, underline: false, color: "#000000" });

describe("splitting a board into drawings", () => {
  it("finds every separate drawing and gives texts and diagonals to the nearest one", () => {
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "open"), fullCell(10, 5, "built"), fullCell(10, 6, "built")];
    const drawings = splitBoardIntoDrawings({ cells, overlayCells: [{ id: "d", x: 11.5, y: 7.2, angle: 0.78, typeId: "built" }], annotations: [text("near-first", 2.5, 0.5), text("far", 30, 30)] });
    expect(drawings).toHaveLength(2);
    expect(drawings[0]!.cells.map((cell) => cell.x)).toEqual([0, 1]);
    expect(drawings[0]!.annotations.map((item) => item.id)).toEqual(["near-first"]);
    expect(drawings[1]!.overlayCells.map((item) => item.id)).toEqual(["d"]);
    expect(drawings[1]!.annotations.map((item) => item.id)).toEqual(["far"]);
    expect(drawings[1]!.origin).toEqual({ x: 10, y: 5 });
  });

  it("treats a board with only texts as one drawing and an empty board as none", () => {
    expect(splitBoardIntoDrawings({ cells: [], overlayCells: [], annotations: [text("a", 1, 1), text("b", 9, 9)] })).toHaveLength(1);
    expect(splitBoardIntoDrawings({ cells: [], overlayCells: [], annotations: [] })).toHaveLength(0);
  });
});

describe("placing and matching parts", () => {
  it("puts a stored geometry back where it was drawn", () => {
    const placed = placeGeometry(geometry("g", [[0, 0], [1, 0]]), -4, 7);
    expect(placed.cells.map((cell) => [cell.x, cell.y])).toEqual([[-4, 7], [-3, 7]]);
  });

  it("matches each drawing to the part with the most shared cells; new drawings get none", () => {
    const parts = [
      { explanationId: "a", x: 0, y: 0, geometry: geometry("ga", [[0, 0], [1, 0], [2, 0]]) },
      { explanationId: "b", x: 10, y: 0, geometry: geometry("gb", [[0, 0], [0, 1]]) },
    ];
    // "a" grew by a cell, "b" lost a cell, and a brand-new drawing was added.
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(2, 0, "built"), fullCell(3, 0, "built"), fullCell(10, 0, "built"), fullCell(20, 20, "open")];
    const drawings = splitBoardIntoDrawings({ cells, overlayCells: [], annotations: [] });
    const matched = matchDrawingsToParts(drawings, parts);
    expect(drawings.map((drawing, index) => [drawing.origin.x, matched[index]])).toEqual([[10, "b"], [0, "a"], [20, undefined]]);
  });

  it("keeps a drawing that was cut in two as one card, and recognises a moved drawing by its shape (D-101)", () => {
    const parts = [
      { explanationId: "a", x: 0, y: 0, geometry: geometry("ga", [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]) },
      { explanationId: "dot", x: 0, y: 5, geometry: geometry("gd", [[0, 0]]) },
    ];
    // "a" lost its middle cell; the dot moved one cell to the left.
    const drawings = splitBoardIntoDrawings({ cells: [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(3, 0, "built"), fullCell(4, 0, "built"), fullCell(-1, 5, "built")], overlayCells: [], annotations: [] });
    const matched = matchDrawingsToParts(drawings, parts);
    expect(matched).toEqual(["a", "a", "dot"]);
    const groups = groupDrawingsByPart(drawings, matched);
    expect(groups.map((group) => [group.explanationId, group.cells.length])).toEqual([["a", 4], ["dot", 1]]);
  });

  it("keeps a diagonal stroke whole and makes a free diagonal its own drawing (D-101)", () => {
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(6, 6, "built"), fullCell(7, 6, "built")];
    const stroke = [1, 2, 3, 4, 5].map((i) => ({ id: `s${i}`, strokeId: "s", x: 1.5 + i, y: 0.5 + i, angle: 0.785398, typeId: "built" }));
    const free = [{ id: "f1", strokeId: "f", x: 20.5, y: 20.5, angle: 0.785398, typeId: "open" }, { id: "f2", strokeId: "f", x: 21.5, y: 21.5, angle: 0.785398, typeId: "open" }];
    const touching = [{ id: "g1", strokeId: "g", x: 22.5, y: 20.5, angle: -0.785398, typeId: "open" }];
    const drawings = splitBoardIntoDrawings({ cells, overlayCells: [...stroke, ...free, ...touching], annotations: [] });
    expect(drawings.map((drawing) => drawing.overlayCells.map((item) => item.id).join(","))).toEqual(["s1,s2,s3,s4,s5", "", "f1,f2,g1"]);
  });
});

describe("keeping parts apart", () => {
  it("moves a part that grew into its neighbour and reports it", () => {
    const parts = [
      { explanationId: "a", x: 0, y: 0, geometry: geometry("ga", [[0, 0], [1, 0], [2, 0]]) },
      { explanationId: "b", x: 3, y: 0, geometry: geometry("gb", [[0, 0]]) }, // touches "a"
    ];
    const { positions, moved } = resolvePartCollisions(parts);
    expect(moved).toEqual(["b"]);
    expect(positions[0]).toEqual({ x: 0, y: 0 });
    const composed = composeParts(parts.map((part, index) => ({ ...part, ...positions[index]! })));
    expect(splitBoardIntoDrawings({ ...composed })).toHaveLength(2);
  });

  it("leaves well-separated parts alone, even inside each other's outline", () => {
    const ring = geometry("ring", [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [0, 1], [4, 1], [0, 2], [4, 2], [0, 3], [4, 3], [0, 4], [1, 4], [2, 4], [3, 4], [4, 4]]);
    const parts = [{ explanationId: "ring", x: 0, y: 0, geometry: ring }, { explanationId: "dot", x: 2, y: 2, geometry: geometry("dot", [[0, 0]]) }];
    expect(resolvePartCollisions(parts).moved).toEqual([]);
  });
});

describe("keeping the gaps between drawings (D-103)", () => {
  it("moves only the drawings beside the changed one, by as much as it grew or shrank on that side", () => {
    const parts = [
      { explanationId: "a", x: 0, y: 0, geometry: geometry("ga2", [[0, 0]]) }, // was 3 cells wide, now 1
      { explanationId: "right", x: 6, y: 0, geometry: geometry("r", [[0, 0]]) },
      { explanationId: "under", x: 1, y: 3, geometry: geometry("u", [[0, 0]]) }, // under "a": not beside it
    ];
    const moved = keepGaps(parts, { explanationId: "a", oldGeometry: geometry("ga", [[0, 0], [1, 0], [2, 0]]), shift: { x: 0, y: 0 } });
    expect(moved.map((part) => [part.x, part.y])).toEqual([[0, 0], [4, 0], [1, 3]]);
  });
});

describe("merging cards", () => {
  it("uses the chosen cards themselves, takes the parts of a chosen multi card and drops duplicates", () => {
    const geometries = [geometry("g1", [[0, 0], [1, 0]]), geometry("g2", [[0, 0]]), geometry("g3", [[0, 0]]), geometry("gm", [[0, 0]])];
    const explanations = [card("c1", "g1"), card("c2", "g2"), card("c3", "g3"), card("m", "gm", { kind: "multi", parts: [{ explanationId: "c2", x: 0, y: 0 }, { explanationId: "c3", x: 5, y: 0 }] })];
    const parts = planMerge([explanations[0]!, explanations[3]!, explanations[1]!], explanations, geometries);
    expect(parts.map((part) => part.explanationId)).toEqual(["c1", "c2", "c3"]);
    expect(parts[0]).toEqual({ explanationId: "c1", x: -2, y: 0 });
    expect(parts[1]!.x).toBeLessThan(parts[0]!.x - 1);
    expect(containersOf("c3", explanations).map((item) => item.id)).toEqual(["m"]);
  });

  it("lays drawings out right to left without touching", () => {
    const positions = layoutSideBySide([geometry("a", [[0, 0], [1, 0], [2, 0]]), geometry("b", [[0, 0]])]);
    expect(positions).toEqual([{ x: -3, y: 0 }, { x: -7, y: 0 }]);
  });
});

describe("export of multi-drawing cards (D-100)", () => {
  const geometries = [geometry("g1", [[0, 0]]), geometry("g2", [[0, 0], [1, 0]]), geometry("gm", [[0, 0], [3, 0], [4, 0]])];
  const explanations = [
    card("p1", "g1", { title: "מבוי", content: "הסבר המבוי" }),
    card("p2", "g2", { title: "לחי", content: "" }),
    card("m", "gm", { title: "מבוי עם לחי", content: "הכלל", kind: "multi", parts: [{ explanationId: "p1", x: 0, y: 0 }, { explanationId: "p2", x: 3, y: 0 }] }),
  ];

  it("Word text holds the card's explanation and then each drawing's", () => {
    expect(multiCardExplanationText(explanations[2]!, explanations)).toBe("הכלל\n1. מבוי: הסבר המבוי\n2. לחי");
  });

  it("exports a multi-drawing card as one drawing by default, or each drawing separately, without doubles", () => {
    expect(exportEntries(new Set(["m"]), explanations, geometries, false).map((entry) => [entry.title, entry.geometry.id])).toEqual([["מבוי עם לחי", "gm"]]);
    expect(exportEntries(new Set(["m", "p1"]), explanations, geometries, true).map((entry) => entry.title)).toEqual(["מבוי", "לחי"]);
  });
});
