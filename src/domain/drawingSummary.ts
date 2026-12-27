import { BEAM, DOORFRAME, LECHI } from "./cellTypes";
import { computeRuns, findDrawingComponent, isFullRegion, type CellRun } from "./geometry";
import type { CellRecord, OverlayCell } from "./model";
import { analyzeDiagonals, diagonalDrawingGroups, diagonalTotals } from "./diagonals";
import { findRectangleOutlines } from "./rectangleOutlines";

/** `doorframe` and `beam` are present only when there is some tzurat hapetach (D-133) or beam (D-162). */
export interface LengthSummary { total: number; built: number; open: number; doorframe?: number; beam?: number; lechi?: number }
export interface SideSummary extends LengthSummary { name: string }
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

const withExtras = (value: LengthSummary, doorframe: number, beam: number, lechi: number): LengthSummary => ({ ...value, ...(doorframe ? { doorframe } : {}), ...(beam ? { beam } : {}), ...(lechi ? { lechi } : {}) });

function measure(runs: CellRun[]): LengthSummary {
  return withExtras({
    total: runs.reduce((sum, run) => sum + run.length, 0),
    built: runs.filter((run) => run.typeId === "built").reduce((sum, run) => sum + run.length, 0),
    open: runs.filter((run) => run.typeId === "open").reduce((sum, run) => sum + run.length, 0),
  }, runs.filter((run) => run.typeId === DOORFRAME).reduce((sum, run) => sum + run.length, 0),
  runs.filter((run) => run.typeId === BEAM).reduce((sum, run) => sum + run.length, 0),
  runs.filter((run) => run.typeId === LECHI).reduce((sum, run) => sum + run.length, 0));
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
  const doorframe = [...unique.values()].reduce((sum, item) => sum + (item.typeId === DOORFRAME ? item.length : 0), 0);
  const beam = [...unique.values()].reduce((sum, item) => sum + (item.typeId === BEAM ? item.length : 0), 0);
  const lechi = [...unique.values()].reduce((sum, item) => sum + (item.typeId === LECHI ? item.length : 0), 0);
  return withExtras([...unique.values()].reduce((sum, item) => ({
    total: sum.total + item.length,
    built: sum.built + (item.typeId === "built" ? item.length : 0),
    open: sum.open + (item.typeId === "open" ? item.length : 0),
  }), { total: 0, built: 0, open: 0 }), doorframe, beam, lechi);
}

/**
 * `overlays` are the board's diagonal cells. A diagonal that meets a selected
 * wall (directly or through other diagonals) is part of that drawing: its
 * number joins the total, and the wall cell where it meets is an uncounted
 * corner (D-126).
 * `boardCells` are all the wall cells on the board (default: the selection): a
 * diagonal's far end may meet a wall outside the selection, and is a corner there.
 * `selectedStrokeIds` are diagonals selected directly (a drawing made of diagonals only).
 */
export function summarizeDrawings(rawSelection: readonly CellRecord[], overlays: readonly OverlayCell[] = [], boardCells: readonly CellRecord[] = rawSelection, selectedStrokeIds: readonly string[] = []): DrawingSummary | undefined {
  if (!rawSelection.length && !selectedStrokeIds.length) return undefined;
  const board = new Map(boardCells.map((cell) => [key(cell.x, cell.y), cell]));
  for (const cell of rawSelection) if (!board.has(key(cell.x, cell.y))) board.set(key(cell.x, cell.y), cell);
  const analysis = analyzeDiagonals([...board.values()], overlays);
  const counted = new Map(analysis.effectiveCells.map((cell) => [key(cell.x, cell.y), cell]));
  const selection = rawSelection.map((cell) => counted.get(key(cell.x, cell.y)) ?? cell);
  const groups = diagonalDrawingGroups([...board.values()], analysis);
  const selectedGroups = new Set(selection.map((cell) => groups.cellGroup.get(key(cell.x, cell.y))!));
  for (const strokeId of selectedStrokeIds) { const group = groups.strokeGroup.get(strokeId); if (group !== undefined) selectedGroups.add(group); }
  if (!selectedGroups.size) return undefined;
  const attachedSides = analysis.sides.filter((side) => selectedGroups.has(groups.strokeGroup.get(side.strokeId)!));
  const remaining = new Map(selection.map((cell) => [key(cell.x, cell.y), cell]));
  const total: LengthSummary = { ...diagonalTotals(attachedSides) };
  let single: CellRecord[] = [];
  while (remaining.size) {
    const first = remaining.values().next().value as CellRecord;
    const drawing = findDrawingComponent(remaining.values(), first.x, first.y);
    for (const cell of drawing) remaining.delete(key(cell.x, cell.y));
    single = drawing;
    const outline = perimeterCells(drawing);
    const part = uniqueLength(computeRuns(outline, "horizontal"), computeRuns(outline, "vertical"));
    total.total += part.total; total.built += part.built; total.open += part.open;
    if (part.doorframe) total.doorframe = (total.doorframe ?? 0) + part.doorframe;
    if (part.beam) total.beam = (total.beam ?? 0) + part.beam;
    if (part.lechi) total.lechi = (total.lechi ?? 0) + part.lechi;
  }
  const drawings = selectedGroups.size;
  if (drawings !== 1) return { drawings, total, isRectangle: false };

  // One drawing may be several wall pieces joined by diagonals: its sides are measured over all of them.
  const outline = attachedSides.length ? perimeterCells(selection) : perimeterCells(single);
  if (!outline.length) {
    const strokes = [...new Set(attachedSides.map((side) => side.strokeId))];
    const sides = strokes.map((strokeId, index) => ({ name: attachedSides.every((side) => side.strokeId !== strokeId || side.typeId === LECHI) ? "לחי" : strokes.length > 1 ? `אלכסון ${index + 1}` : "אלכסון", ...diagonalTotals(attachedSides.filter((side) => side.strokeId === strokeId)) }));
    return { drawings: 1, total, sides, isRectangle: false };
  }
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
  // Every diagonal is its own wall, listed after the directions that have a wall (D-126).
  const strokeIds = [...new Set(attachedSides.map((side) => side.strokeId))];
  if (strokeIds.length) {
    // Without a rectangle the compass bounds may catch the end cell of a perpendicular wall
    // (a "side" of 1 that is already counted in that wall): such a side is dropped.
    const runCells = (runs: CellRun[], horizontalRuns: boolean) => new Set(runs.flatMap((run) => {
      const out: string[] = [];
      for (let p = Math.floor(run.start); p <= Math.ceil(run.start + run.length) - 1; p++) out.push(horizontalRuns ? key(p, run.line) : key(run.line, p));
      return out;
    }));
    const sideCells = [
      runCells(horizontal.filter((run) => run.line === bounds.minY), true),
      runCells(vertical.filter((run) => run.line === bounds.maxX), false),
      runCells(horizontal.filter((run) => run.line === bounds.maxY), true),
      runCells(vertical.filter((run) => run.line === bounds.minX), false),
    ];
    const allRuns = [...horizontal.map((run) => runCells([run], true)), ...vertical.map((run) => runCells([run], false))];
    const keep = sides.map((side, index) => side.total > 0 && ![...sideCells[index]!].every((cellKey) =>
      allRuns.some((cells) => cells.size > sideCells[index]!.size && cells.has(cellKey))));
    sides.splice(0, sides.length, ...sides.filter((_, index) => keep[index]));
  }
  strokeIds.forEach((strokeId, index) => {
    const totals = diagonalTotals(attachedSides.filter((side) => side.strokeId === strokeId));
    sides.push({ name: strokeIds.length > 1 ? `אלכסון ${index + 1}` : "אלכסון", ...totals });
  });
  return { drawings: 1, total, sides, isRectangle: Boolean(rectangle) && strokeIds.length === 0 };
}
