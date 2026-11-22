import { normalizeCellRegions } from "./geometry";
import type { CellRecord, Fraction, SubCellRegion } from "./model";
import type { DescribedRun } from "./sequenceDescription";

const PARTS_PER_CELL = 24;

function toTicks(length: Fraction): number {
  if (!Number.isSafeInteger(length.n) || !Number.isSafeInteger(length.d) || length.d < 1 ||
      length.d > PARTS_PER_CELL || PARTS_PER_CELL % length.d !== 0 || length.n <= 0) {
    throw new Error("כל אורך חייב להיות שבר חיובי שניתן לחלק ל-24 חלקים שווים או פחות.");
  }
  return length.n * (PARTS_PER_CELL / length.d);
}

function part(ticks: number): Fraction {
  const divisor = greatestCommonDivisor(ticks, PARTS_PER_CELL);
  return { n: ticks / divisor, d: PARTS_PER_CELL / divisor };
}

function greatestCommonDivisor(a: number, b: number): number {
  let left = Math.abs(a); let right = Math.abs(b);
  while (right) [left, right] = [right, left % right];
  return left || 1;
}

/** Builds one continuous straight sequence. Horizontal Hebrew sequences read right to left. */
export function buildSequenceCells(
  runs: DescribedRun[],
  axis: "horizontal" | "vertical",
  origin: { x: number; y: number },
): CellRecord[] {
  if (!Number.isSafeInteger(origin.x) || !Number.isSafeInteger(origin.y)) throw new Error("נקודת תחילת הציור אינה תקינה.");
  if (!runs.length) return [];
  const lengths = runs.map((run) => toTicks(run.length));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (!Number.isSafeInteger(total)) throw new Error("הרצף ארוך מדי לציור.");
  const regionsByCell = new Map<string, { x: number; y: number; regions: SubCellRegion[] }>();
  let distance = 0;

  runs.forEach((run, runIndex) => {
    const start = distance;
    const end = start + lengths[runIndex]!;
    distance = end;
    if (axis === "horizontal") {
      const right = origin.x * PARTS_PER_CELL - start;
      const left = origin.x * PARTS_PER_CELL - end;
      for (let x = Math.floor(left / PARTS_PER_CELL); x * PARTS_PER_CELL < right; x++) {
        const leftPart = Math.max(left, x * PARTS_PER_CELL);
        const rightPart = Math.min(right, (x + 1) * PARTS_PER_CELL);
        if (rightPart <= leftPart) continue;
        const key = x + "," + origin.y;
        const entry = regionsByCell.get(key) ?? { x, y: origin.y, regions: [] };
        entry.regions.push({
          xStart: part(leftPart - x * PARTS_PER_CELL),
          xEnd: part(rightPart - x * PARTS_PER_CELL),
          yStart: { n: 0, d: 1 },
          yEnd: { n: 1, d: 1 },
          typeId: run.typeId,
        });
        regionsByCell.set(key, entry);
      }
    } else {
      const top = origin.y * PARTS_PER_CELL + start;
      const bottom = origin.y * PARTS_PER_CELL + end;
      for (let y = Math.floor(top / PARTS_PER_CELL); y * PARTS_PER_CELL < bottom; y++) {
        const topPart = Math.max(top, y * PARTS_PER_CELL);
        const bottomPart = Math.min(bottom, (y + 1) * PARTS_PER_CELL);
        if (bottomPart <= topPart) continue;
        const key = origin.x + "," + y;
        const entry = regionsByCell.get(key) ?? { x: origin.x, y, regions: [] };
        entry.regions.push({
          xStart: { n: 0, d: 1 },
          xEnd: { n: 1, d: 1 },
          yStart: part(topPart - y * PARTS_PER_CELL),
          yEnd: part(bottomPart - y * PARTS_PER_CELL),
          typeId: run.typeId,
        });
        regionsByCell.set(key, entry);
      }
    }
  });

  return [...regionsByCell.values()].map(({ x, y, regions }) => ({
    x,
    y,
    regions: normalizeCellRegions(regions),
  }));
}
