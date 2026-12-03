import { computeRuns, findDrawingComponent, isFullRegion, type CellRun } from "./geometry";
import type { CellRecord } from "./model";
import { findRectangleOutlines } from "./rectangleOutlines";

export interface LengthSummary { total: number; built: number; open: number }
export interface SideSummary extends LengthSummary { name: "צפון" | "מזרח" | "דרום" | "מערב" }
export interface DrawingSummary {
  /** Number of separate drawings in the selection. */
  drawings: number;
  /** Perimeter length over all selected drawings, each cell counted at most once. */
  total: LengthSummary;
  /** Per side of the drawing; only when exactly one drawing is selected. */
  sides?: SideSummary[];
  /** The single drawing is a closed rectangular courtyard. */
  isRectangle: boolean;
}

const key = (x: number, y: number) => `${x},${y}`;

/**
 * Note 13: a filled area is not part of what is measured — only its outline.
 * A cell whose four neighbours are all occupied lies inside the area and is
 * dropped; walls one or two cells thick are untouched.
 */
export function perimeterCells(cells: readonly CellRecord[]): CellRecord[] {
  const occupied = new Set(cells.map((cell) => key(cell.x, cell.y)));
  return cells.filter((cell) => !(occupied.has(key(cell.x - 1, cell.y)) && occupied.has(key(cell.x + 1, cell.y)) && occupied.has(key(cell.x, cell.y - 1)) && occupied.has(key(cell.x, cell.y + 1))));
}

function measure(runs: CellRun[]): LengthSummary {
  return {
    total: runs.reduce((sum, run) => sum + run.length, 0),
    built: runs.filter((run) => run.typeId === "built").reduce((sum, run) => sum + run.length, 0),
    open: runs.filter((run) => run.typeId === "open").reduce((sum, run) => sum + run.length, 0),
  };
}

/** Counts every cell once even though it lies on both a horizontal and a vertical run (D-089). */
function uniqueLength(horizontal: CellRun[], vertical: CellRun[]): LengthSummary {
  const unique = new Map<string, { typeId: string; length: number }>();
  for (const [direction, runs] of [["horizontal", horizontal], ["vertical", vertical]] as const) {
    for (const run of runs) {
      for (let position = Math.floor(run.start); position <= Math.ceil(run.start + run.length) - 1; position++) {
        const length = Math.max(0, Math.min(run.start + run.length, position + 1) - Math.max(run.start, position));
        if (length <= 0) continue;
        const id = `${direction === "horizontal" ? key(position, run.line) : key(run.line, position)}:${run.typeId}`;
        const previous = unique.get(id);
        if (!previous || length > previous.length) unique.set(id, { typeId: run.typeId, length });
      }
    }
  }
  return [...unique.values()].reduce((sum, item) => ({
    total: sum.total + item.length,
    built: sum.built + (item.typeId === "built" ? item.length : 0),
    open: sum.open + (item.typeId === "open" ? item.length : 0),
  }), { total: 0, built: 0, open: 0 });
}

export function summarizeDrawings(selection: readonly CellRecord[]): DrawingSummary | undefined {
  if (!selection.length) return undefined;
  const remaining = new Map(selection.map((cell) => [key(cell.x, cell.y), cell]));
  const total: LengthSummary = { total: 0, built: 0, open: 0 };
  let drawings = 0;
  let single: CellRecord[] = [];
  while (remaining.size) {
    const first = remaining.values().next().value as CellRecord;
    const drawing = findDrawingComponent(remaining.values(), first.x, first.y);
    for (const cell of drawing) remaining.delete(key(cell.x, cell.y));
    drawings++;
    single = drawing;
    const outline = perimeterCells(drawing);
    const part = uniqueLength(computeRuns(outline, "horizontal"), computeRuns(outline, "vertical"));
    total.total += part.total; total.built += part.built; total.open += part.open;
  }
  if (drawings !== 1) return { drawings, total, isRectangle: false };

  const outline = perimeterCells(single);
  const horizontal = computeRuns(outline, "horizontal");
  const vertical = computeRuns(outline, "vertical");
  const rectangle = findRectangleOutlines(outline).find((item) => {
    const width = item.maxX - item.minX + 1;
    const height = item.maxY - item.minY + 1;
    return outline.length === 2 * width + 2 * height - 4 && outline.every((cell) =>
      cell.x >= item.minX && cell.x <= item.maxX && cell.y >= item.minY && cell.y <= item.maxY &&
      cell.regions.length === 1 && isFullRegion(cell.regions[0]!));
  });
  const bounds = rectangle ?? {
    minX: Math.min(...outline.map((cell) => cell.x)), maxX: Math.max(...outline.map((cell) => cell.x)),
    minY: Math.min(...outline.map((cell) => cell.y)), maxY: Math.max(...outline.map((cell) => cell.y)),
  };
  const sides: SideSummary[] = [
    { name: "צפון", ...measure(horizontal.filter((run) => run.line === bounds.minY)) },
    { name: "מזרח", ...measure(vertical.filter((run) => run.line === bounds.maxX)) },
    { name: "דרום", ...measure(horizontal.filter((run) => run.line === bounds.maxY)) },
    { name: "מערב", ...measure(vertical.filter((run) => run.line === bounds.minX)) },
  ];
  return { drawings: 1, total, sides, isRectangle: Boolean(rectangle) };
}
