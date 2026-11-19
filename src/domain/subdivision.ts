import type { CellRecord, Fraction } from "./model";
import { fullCell } from "./model";

export type SplitAxis = "vertical" | "horizontal";
export type BuiltPosition = "start" | "end";

function greatestCommonDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestCommonDivisor(b, a % b);
}

function fraction(n: number, d: number): Fraction {
  return { n, d };
}

/** Creates equal rectangular strips with a built portion and an open portion. */
export function createSplitCell(
  x: number,
  y: number,
  parts: number,
  builtParts: number,
  axis: SplitAxis,
  builtPosition: BuiltPosition,
): CellRecord {
  if (!Number.isSafeInteger(parts) || parts < 2 || parts > 24 ||
      !Number.isSafeInteger(builtParts) || builtParts < 1 || builtParts >= parts) {
    throw new Error("יש לבחור בין 2 ל-24 חלקים, ולפחות חלק אחד מכל סוג.");
  }
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new Error("מיקום המשבצת אינו תקין.");
  const divisor = greatestCommonDivisor(parts, builtParts);
  parts /= divisor;
  builtParts /= divisor;
  const base = fullCell(x, y, "built");
  base.regions = Array.from({ length: parts }, (_, index) => {
    const isBuilt = builtPosition === "start" ? index < builtParts : index >= parts - builtParts;
    const start = fraction(index, parts);
    const end = fraction(index + 1, parts);
    return {
      xStart: axis === "vertical" ? start : fraction(0, 1),
      xEnd: axis === "vertical" ? end : fraction(1, 1),
      yStart: axis === "horizontal" ? start : fraction(0, 1),
      yEnd: axis === "horizontal" ? end : fraction(1, 1),
      typeId: isBuilt ? "built" : "open",
    };
  });
  return base;
}
