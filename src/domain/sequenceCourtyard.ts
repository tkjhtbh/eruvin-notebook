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

function totalTicks(runs: DescribedRun[]): number {
  return runs.reduce((sum, run) => {
    if (!Number.isSafeInteger(run.length.n) || !Number.isSafeInteger(run.length.d) || run.length.n <= 0 || run.length.d < 1 || run.length.d > P || P % run.length.d !== 0) {
      throw new Error("אורכי צלע חייבים להיות שברים חיוביים מדויקים שניתנים לחלוקה ל-24 חלקים.");
    }
    return sum + run.length.n * (P / run.length.d);
  }, 0);
}
function endpointType(runs: DescribedRun[], fromStart: boolean): string | undefined {
  const run = fromStart ? runs[0] : runs[runs.length - 1];
  return run?.typeId;
}

export function buildCourtyardCells(input: {
  width: number; height: number;
  north: DescribedRun[]; east: DescribedRun[]; south: DescribedRun[]; west: DescribedRun[];
  origin: { x: number; y: number };
}): CellRecord[] {
  const { width: w, height: h, origin } = input;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 2 || h < 2) throw new Error("מידות החצר חייבות להיות לפחות 2 על 2 קוביות שלמות.");
  const interiorWidth = w - 2; const interiorHeight = h - 2;
  const sides: [Side, DescribedRun[]][] = [["north", input.north], ["east", input.east], ["south", input.south], ["west", input.west]];
  const byKey = new Map<string, CellRecord>();
  for (const [side, runs] of sides) {
    const axisLength = side === "north" || side === "south" ? interiorWidth : interiorHeight;
    if (totalTicks(runs) > axisLength * P) throw new Error(`הרצף בצלע ${side} ארוך ממידת החצר.`);
    const sideOrigin = side === "south" ? { x: origin.x + 1, y: origin.y + h - 1 }
      : side === "east" ? { x: origin.x + w - 1, y: origin.y + 1 }
      : side === "west" ? { x: origin.x, y: origin.y + 1 }
      : { x: origin.x + 1, y: origin.y };
    const cells = buildSide(runs, side, interiorWidth, interiorHeight, sideOrigin);
    for (const cell of cells) {
      const key = `${cell.x},${cell.y}`;
      const prior = byKey.get(key);
      if (prior && JSON.stringify(prior.regions) !== JSON.stringify(cell.regions)) throw new Error("שתי רוחות נותנות ערכים שונים לאותה קוביית פינה. עדכן את הרצפים כך שהפינה תהיה זהה.");
      byKey.set(key, cell);
    }
  }

  const northLength = totalTicks(input.north); const eastLength = totalTicks(input.east);
  const southLength = totalTicks(input.south); const westLength = totalTicks(input.west);
  const addCorner = (x: number, y: number, typeId: string | undefined) => {
    if (!typeId) return;
    byKey.set(`${x},${y}`, { x, y, regions: normalizeCellRegions([{ xStart: { n: 0, d: 1 }, xEnd: { n: 1, d: 1 }, yStart: { n: 0, d: 1 }, yEnd: { n: 1, d: 1 }, typeId }]) });
  };
  if (northLength > 0 && westLength === interiorHeight * P) addCorner(origin.x, origin.y, endpointType(input.north, true));
  if (northLength === interiorWidth * P && eastLength > 0) addCorner(origin.x + w - 1, origin.y, endpointType(input.north, false));
  if (eastLength === interiorHeight * P && southLength > 0) addCorner(origin.x + w - 1, origin.y + h - 1, endpointType(input.south, true));
  if (southLength === interiorWidth * P && westLength > 0) addCorner(origin.x, origin.y + h - 1, endpointType(input.south, false));
  return [...byKey.values()];
}
