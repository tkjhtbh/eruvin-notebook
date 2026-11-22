import { normalizeCellRegions } from "./geometry";
import type { CellRecord, Fraction, SubCellRegion } from "./model";
import type { DescribedRun } from "./sequenceDescription";

const P = 24;
type Side = "north" | "east" | "south" | "west";
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a || 1;

function buildSide(runs: DescribedRun[], side: Side, width: number, height: number, origin: { x: number; y: number }): CellRecord[] {
  const horizontal = side === "north" || side === "south";
  const reversed = side === "south" || side === "west";
  const limit = (horizontal ? width : height) * P;
  let distance = 0;
  const cells = new Map<string, { x: number; y: number; regions: SubCellRegion[] }>();
  for (const run of runs) {
    const len = run.length.n * (P / run.length.d);
    const start = distance;
    distance += len;
    // Clip an unfinished side to its declared dimensions while preserving its reading direction.
    const from = Math.max(0, reversed ? limit - distance : start);
    const to = Math.min(limit, reversed ? limit - (distance - len) : distance);
    if (to <= from || from >= limit) continue;
    for (let coord = Math.floor(from / P); coord * P < to; coord++) {
      const segmentStart = Math.max(from, coord * P);
      const segmentEnd = Math.min(to, (coord + 1) * P);
      const x = horizontal ? origin.x + coord : origin.x;
      const y = horizontal ? origin.y : origin.y + coord;
      const key = `${x},${y}`;
      const entry = cells.get(key) ?? { x, y, regions: [] };
      const startFrac = { n: segmentStart - coord * P, d: P };
      const endFrac = { n: segmentEnd - coord * P, d: P };
      const simplify = (f: Fraction): Fraction => { const d = gcd(f.n, f.d); return { n: f.n / d, d: f.d / d }; };
      entry.regions.push(horizontal
        ? { xStart: simplify(startFrac), xEnd: simplify(endFrac), yStart: { n: 0, d: 1 }, yEnd: { n: 1, d: 1 }, typeId: run.typeId }
        : { xStart: { n: 0, d: 1 }, xEnd: { n: 1, d: 1 }, yStart: simplify(startFrac), yEnd: simplify(endFrac), typeId: run.typeId });
      cells.set(key, entry);
    }
  }
  return [...cells.values()].map(({ x, y, regions }) => ({ x, y, regions: normalizeCellRegions(regions) }));
}

export function buildCourtyardCells(input: {
  width: number; height: number;
  north: DescribedRun[]; east: DescribedRun[]; south: DescribedRun[]; west: DescribedRun[];
  origin: { x: number; y: number };
}): CellRecord[] {
  const { width: w, height: h, origin } = input;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 2 || h < 2) throw new Error("מידות החצר חייבות להיות לפחות 2 על 2 קוביות שלמות.");
  const sides: [Side, DescribedRun[]][] = [["north", input.north], ["east", input.east], ["south", input.south], ["west", input.west]];
  const byKey = new Map<string, CellRecord>();
  for (const [side, runs] of sides) {
    const axisLength = side === "north" || side === "south" ? w : h;
    const total = runs.reduce((sum, run) => sum + run.length.n / run.length.d, 0);
    if (total > axisLength) throw new Error(`הרצף בצלע ${side} ארוך ממידת החצר.`);
    const sideOrigin = side === "south" ? { x: origin.x, y: origin.y + h - 1 }
      : side === "east" ? { x: origin.x + w - 1, y: origin.y }
      : side === "west" ? { x: origin.x, y: origin.y }
      : origin;
    const cells = buildSide(runs, side, w, h, sideOrigin);
    for (const cell of cells) {
      const key = `${cell.x},${cell.y}`;
      const prior = byKey.get(key);
      if (prior && JSON.stringify(prior.regions) !== JSON.stringify(cell.regions)) throw new Error("שתי רוחות נותנות ערכים שונים לאותה קוביית פינה. עדכן את הרצפים כך שהפינה תהיה זהה.");
      byKey.set(key, cell);
    }
  }
  return [...byKey.values()];
}
