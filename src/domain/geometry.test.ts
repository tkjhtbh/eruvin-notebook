import { describe, expect, it } from "vitest";
import { canonicalizeGeometry, computeRuns, countByType, findConnectedComponent, fingerprintGeometry, measureRectangle, normalizeCellRegions, rectanglePerimeter, resizeCellDrawing, spansTwoDimensions, summarizeLine } from "./geometry";
import { fullCell, type CellRecord, type Fraction, type SubCellRegion } from "./model";

const f = (n: number, d = 1): Fraction => ({ n, d });
const region = (xStart: Fraction, xEnd: Fraction, yStart: Fraction, yEnd: Fraction, typeId = "built"): SubCellRegion => ({ xStart, xEnd, yStart, yEnd, typeId });

describe("canonical cell regions", () => {
  it("merges one full region, two halves, four quarters, and three equal thirds", () => {
    const full = [region(f(0), f(1), f(0), f(1))];
    const halves = [region(f(0), f(1, 2), f(0), f(1)), region(f(1, 2), f(1), f(0), f(1))];
    const quarters = [
      region(f(0), f(1, 2), f(0), f(1, 2)), region(f(1, 2), f(1), f(0), f(1, 2)),
      region(f(0), f(1, 2), f(1, 2), f(1)), region(f(1, 2), f(1), f(1, 2), f(1)),
    ];
    const thirds = [
      region(f(0), f(1, 3), f(0), f(1)), region(f(1, 3), f(2, 3), f(0), f(1)), region(f(2, 3), f(1), f(0), f(1)),
    ];
    for (const parts of [halves, quarters, thirds]) expect(normalizeCellRegions(parts)).toEqual(full);
  });

  it("keeps two different halves and emits the documented canonical form", async () => {
    const cells = [{ x: 0, y: 0, regions: [
      region(f(0), f(1, 2), f(0), f(1), "built"), region(f(1, 2), f(1), f(0), f(1), "open"),
    ] }];
    expect(canonicalizeGeometry(cells).canonicalJson).toBe('{"v":1,"cells":[[0,0,[["0/1","1/2","0/1","1/1","built"],["1/2","1/1","0/1","1/1","open"]]]]}');
    await expect(fingerprintGeometry(cells)).resolves.toBe("921ebef34247fa3a1a1a6932aeb04764bd34d3095ccae29fce0deb7c9be08fb5");
  });

  it("normalizes two decompositions of an L-shaped region identically", () => {
    const byColumns = [
      region(f(0), f(1, 2), f(0), f(1)), region(f(1, 2), f(1), f(0), f(1, 2)),
    ];
    const byRows = [
      region(f(0), f(1), f(0), f(1, 2)), region(f(0), f(1, 2), f(1, 2), f(1)),
    ];
    expect(normalizeCellRegions(byColumns)).toEqual(normalizeCellRegions(byRows));
  });

  it("rejects overlaps and invalid denominators", () => {
    expect(() => normalizeCellRegions([
      region(f(0), f(2, 3), f(0), f(1)), region(f(1, 3), f(1), f(0), f(1)),
    ])).toThrow("חופפים");
    expect(() => normalizeCellRegions([region(f(0), f(1, 25), f(0), f(1))])).toThrow("בין 1 ל-24");
  });

  it("produces the documented whole-cell fingerprint and ignores translation", async () => {
    const shape = [fullCell(0, 0, "built"), fullCell(1, 0, "open")];
    const translated = [fullCell(-5, 7, "built"), fullCell(-4, 7, "open")];
    const expected = "090bf28be73ddeb1e1e7cb89b3379f5a7a45eb32931d0855915e0c8aae9ea0e5";
    await expect(fingerprintGeometry(shape)).resolves.toBe(expected);
    await expect(fingerprintGeometry(translated)).resolves.toBe(expected);
  });

  it("keeps rotations, reflections, and type changes distinct", async () => {
    const lShape = [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(0, 1, "built")];
    const rotated = [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(1, 1, "built")];
    const changed = [fullCell(0, 0, "open"), fullCell(1, 0, "built"), fullCell(0, 1, "built")];
    expect(await fingerprintGeometry(lShape)).not.toBe(await fingerprintGeometry(rotated));
    expect(await fingerprintGeometry(lShape)).not.toBe(await fingerprintGeometry(changed));
    await expect(fingerprintGeometry([])).resolves.toBeUndefined();
  });

  it("normalizes random 6×6 partitions independently of their decomposition", () => {
    let seed = 0x4e7b;
    const random = () => { seed = (seed * 48271) % 0x7fffffff; return seed / 0x7fffffff; };
    for (let trial = 0; trial < 100; trial++) {
      const grid = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => {
        const value = Math.floor(random() * 3);
        return value === 2 ? null : value === 0 ? "built" : "open";
      }));
      const fine: SubCellRegion[] = [];
      const rowRuns: SubCellRegion[] = [];
      for (let y = 0; y < 6; y++) {
        let x = 0;
        while (x < 6) {
          const typeId = grid[y]![x];
          if (typeId === null) { x++; continue; }
          const start = x++;
          while (x < 6 && grid[y]![x] === typeId) x++;
          rowRuns.push(region(f(start, 6), f(x, 6), f(y, 6), f(y + 1, 6), typeId));
        }
      }
      for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
        const typeId = grid[y]![x];
        if (typeId !== null) fine.push(region(f(x, 6), f(x + 1, 6), f(y, 6), f(y + 1, 6), typeId));
      }
      expect(normalizeCellRegions(fine)).toEqual(normalizeCellRegions(rowRuns));
    }
  });
});

describe("connected cell components", () => {
  it("finds same-type cells connected by edges and ignores other types or diagonal contact", () => {
    const cells = [
      fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(1, 1, "built"),
      fullCell(2, 1, "open"), fullCell(0, 2, "built"),
    ];
    expect(findConnectedComponent(cells, 0, 0).map(({ x, y }) => `${x},${y}`)).toEqual(["0,0", "1,0", "1,1"]);
  });

  it("returns an empty component for an unmarked or subdivided starting cell", () => {
    expect(findConnectedComponent([], 0, 0)).toEqual([]);
    expect(findConnectedComponent([{ x: 0, y: 0, regions: [
      region(f(0), f(1, 2), f(0), f(1)), region(f(1, 2), f(1), f(0), f(1), "open"),
    ] }], 0, 0)).toEqual([]);
  });

  it("recognizes only components that span more than one row and column", () => {
    expect(spansTwoDimensions([fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(1, 1, "built")])).toBe(true);
    expect(spansTwoDimensions([fullCell(0, 0, "built"), fullCell(1, 0, "built")])).toBe(false);
  });
});

describe("courtyard rectangle", () => {
  it("creates only the boundary of the selected rectangle", () => {
    expect(rectanglePerimeter({ x: 0, y: 0 }, { x: 3, y: 2 })).toEqual([
      { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 },
      { x: 0, y: 1 }, { x: 3, y: 1 },
      { x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 },
    ]);
  });

  it("rejects selections without interior area", () => {
    expect(rectanglePerimeter({ x: 0, y: 0 }, { x: 3, y: 0 })).toBeUndefined();
    expect(rectanglePerimeter({ x: 2, y: 2 }, { x: 0, y: 0 })).toHaveLength(8);
  });
});

describe("drawing resize", () => {
  it("scales a marked shape to the requested dimensions and keeps its cell types", () => {
    const resized = resizeCellDrawing([fullCell(-2, 4, "built"), fullCell(-1, 4, "open")], 4, 2);
    expect(resized).toHaveLength(8);
    expect(resized.filter((cell) => cell.y === 4).map((cell) => cell.regions[0]!.typeId)).toEqual(["built", "built", "open", "open"]);
    expect(resized[0]).toMatchObject({ x: -2, y: 4 });
  });

  it("rejects invalid or excessive dimensions", () => {
    expect(() => resizeCellDrawing([], 0, 1)).toThrow();
    expect(() => resizeCellDrawing([], 400, 400)).toThrow();
  });
});

describe("counts, rectangle measurements, and runs", () => {
  const cells = [
    fullCell(-2, 0, "open"), fullCell(-1, 0, "open"),
    fullCell(0, 0, "built"), fullCell(1, 0, "built"),
    fullCell(2, 0, "open"), fullCell(3, 0, "open"), fullCell(4, 0, "open"),
    fullCell(5, 0, "built"), fullCell(6, 0, "built"),
    fullCell(-2, 1, "built"),
  ];

  it("counts marked cells by stable type id", () => {
    expect(countByType(cells)).toEqual({ byType: { open: 5, built: 5 }, marked: 10 });
  });

  it("measures a rectangle correctly across zero and reports empty cells", () => {
    expect(measureRectangle(cells, { minX: -2, maxX: 2, minY: 0, maxY: 1 })).toEqual({
      width: 5, height: 2, area: 10, byType: { open: 3, built: 3 }, marked: 6, empty: 4,
    });
  });

  it("finds horizontal runs, gaps, adjacent type changes, and negative coordinates", () => {
    expect(computeRuns(cells, "horizontal").filter((run) => run.line === 0)).toEqual([
      { typeId: "open", line: 0, start: -1, length: 1 },
      { typeId: "built", line: 0, start: 0, length: 2 },
      { typeId: "open", line: 0, start: 2, length: 3 },
      { typeId: "built", line: 0, start: 5, length: 2 },
    ]);
  });

  it("adds exact partial-cell width to a horizontal run", () => {
    const partial: CellRecord = { x: 2, y: 0, regions: [
      region(f(0), f(1, 4), f(0), f(1), "built"), region(f(1, 4), f(1), f(0), f(1), "open"),
    ] };
    expect(computeRuns([fullCell(0, 0, "built"), fullCell(1, 0, "built"), partial], "horizontal")).toContainEqual({
      typeId: "built", line: 0, start: 0, length: 2.25,
    });
  });

  it("returns no runs for an empty board and handles ten thousand marked cells", () => {
    expect(computeRuns([], "horizontal")).toEqual([]);
    const large = Array.from({ length: 10_000 }, (_, index) => fullCell(index % 200, Math.floor(index / 200), "built"));
    const runs = computeRuns(large, "horizontal", { includeCorners: true });
    expect(runs).toHaveLength(50);
    expect(runs.every((run) => run.length === 200)).toBe(true);
    expect(countByType(large).byType.built).toBe(10_000);
  });

  it("finds vertical runs and measures a partial cell's occupied strip", () => {
    const column = [fullCell(-3, -2, "open"), fullCell(-3, -1, "open"), fullCell(-3, 0, "open"), fullCell(-3, 2, "open")];
    expect(computeRuns(column, "vertical")).toEqual([
      { typeId: "open", line: -3, start: -2, length: 3 }, { typeId: "open", line: -3, start: 2, length: 1 },
    ]);
    const partial: CellRecord = { x: -3, y: 0, regions: [region(f(0), f(1, 2), f(0), f(1), "open")] };
    expect(computeRuns([column[0]!, column[1]!, partial, column[3]!], "vertical")).toEqual([
      { typeId: "open", line: -3.25, start: 0, length: 1, thickness: 0.5 },
      { typeId: "open", line: -3, start: -2, length: 2 },
      { typeId: "open", line: -3, start: 2, length: 1 },
    ]);
  });

  it("excludes a shared full-cell corner from both wall run lengths", () => {
    const cells = [
      ...Array.from({ length: 4 }, (_, x) => fullCell(x, 0, "built")),
      ...[1, 2, 3].map((y) => fullCell(3, y, "built")),
    ];
    expect(computeRuns(cells, "horizontal").filter((run) => run.line === 0)).toEqual([{ typeId: "built", line: 0, start: 0, length: 3 }]);
    expect(computeRuns(cells, "vertical").filter((run) => run.line === 3)).toEqual([{ typeId: "built", line: 3, start: 1, length: 3 }]);
    expect(computeRuns(cells, "horizontal", { includeCorners: true })).toContainEqual({ typeId: "built", line: 0, start: 0, length: 4 });
  });

  it("counts a built corner where it meets an open wall but never counts the open cells", () => {
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(2, 0, "built"), fullCell(2, 1, "open"), fullCell(2, 2, "open")];
    expect(computeRuns(cells, "horizontal").filter((run) => run.line === 0)).toEqual([{ typeId: "built", line: 0, start: 0, length: 3 }]);
    expect(computeRuns(cells, "vertical").filter((run) => run.line === 2)).toEqual([{ typeId: "open", line: 2, start: 1, length: 2 }]);
  });

  it("summarizes a selected line including empty gaps", () => {
    expect(summarizeLine(cells, { minX: -2, maxX: 6, minY: 0, maxY: 0 })).toEqual([
      { typeId: null, length: 1 }, { typeId: "open", length: 1 }, { typeId: "built", length: 2 }, { typeId: "open", length: 3 }, { typeId: "built", length: 2 },
    ]);
    expect(summarizeLine([fullCell(-1, -2, "built"), fullCell(-1, 0, "open")], { minX: -1, maxX: -1, minY: -2, maxY: 0 })).toEqual([
      { typeId: "built", length: 1 }, { typeId: null, length: 1 }, { typeId: "open", length: 1 },
    ]);
  });
});
