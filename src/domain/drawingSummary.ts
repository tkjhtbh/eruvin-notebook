import { BEAM, DOORFRAME, LECHI } from "./cellTypes";
import { computeRuns, findDrawingComponent, isFullRegion, type CellRun } from "./geometry";
import type { CellRecord, OverlayCell } from "./model";
import { runRow, visibleRunLabels } from "./dimensionLabels";
import { analyzeDiagonals, diagonalDrawingGroups, diagonalTotals } from "./diagonals";
import { findRectangleOutlines } from "./rectangleOutlines";

/** `doorframe` and `beam` are present only when there is some tzurat hapetach (D-133) or beam (D-162). */
export interface LengthSummary { total: number; built: number; open: number; doorframe?: number; beam?: number }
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
export function perimeterCells(all: readonly CellRecord[]): CellRecord[] {
  const cells = all.filter((cell) => !cell.regions.some((region) => region.typeId === LECHI)); // a lechi is not measured (D-164)
  const occupied = new Set(cells.map((cell) => key(cell.x, cell.y)));
  return cells.filter((cell) => !(occupied.has(key(cell.x - 1, cell.y)) && occupied.has(key(cell.x + 1, cell.y)) && occupied.has(key(cell.x, cell.y - 1)) && occupied.has(key(cell.x, cell.y + 1))));
}

const withExtras = (value: LengthSummary, doorframe: number, beam: number): LengthSummary => ({ ...value, ...(doorframe ? { doorframe } : {}), ...(beam ? { beam } : {}) });

function measure(runs: CellRun[]): LengthSummary {
  return withExtras({
    total: runs.reduce((sum, run) => sum + run.length, 0),
    built: runs.filter((run) => run.typeId === "built").reduce((sum, run) => sum + run.length, 0),
    open: runs.filter((run) => run.typeId === "open").reduce((sum, run) => sum + run.length, 0),
  }, runs.filter((run) => run.typeId === DOORFRAME).reduce((sum, run) => sum + run.length, 0),
  runs.filter((run) => run.typeId === BEAM).reduce((sum, run) => sum + run.length, 0));
}

/**
 * Counts every part of a cell once even though it lies on both a horizontal and a vertical run (D-089):
 * it is measured along the longer of the two, so the end of a wall that is one tefach long counts as
 * one tefach and not as the thickness of the wall (D-173).
 */
function uniqueLength(cells: readonly CellRecord[], horizontal: CellRun[], vertical: CellRun[]): LengthSummary {
  const runsByCell = (runs: CellRun[], isHorizontal: boolean) => {
    const result = new Map<string, CellRun[]>();
    for (const run of runs) for (let position = Math.floor(run.start); position <= Math.ceil(run.start + run.length) - 1; position++) {
      const id = isHorizontal ? key(position, runRow(run)) : key(runRow(run), position);
      const list = result.get(id); if (list) list.push(run); else result.set(id, [run]);
    }
    return result;
  };
  const rows = runsByCell(horizontal, true);
  const columns = runsByCell(vertical, false);
  const sums = new Map<string, number>();
  for (const cell of cells) {
    const id = key(cell.x, cell.y);
    // Measured stretches per direction and type; parallel parts over the same stretch count once.
    const stretches = new Map<string, Array<[number, number]>>();
    for (const region of cell.regions) {
      const x = [cell.x + region.xStart.n / region.xStart.d, cell.x + region.xEnd.n / region.xEnd.d] as const;
      const y = [cell.y + region.yStart.n / region.yStart.d, cell.y + region.yEnd.n / region.yEnd.d] as const;
      const longest = (runs: CellRun[] | undefined, along: readonly [number, number], across: readonly [number, number]) => Math.max(0, ...(runs ?? []).filter((run) =>
        run.typeId === region.typeId && run.start <= along[0] + 1e-6 && run.start + run.length >= along[1] - 1e-6 &&
        Math.abs(run.line + 0.5 - (across[0] + across[1]) / 2) <= (run.thickness ?? 1) / 2 + 1e-6).map((run) => run.length));
      const across = longest(rows.get(id), x, y); const down = longest(columns.get(id), y, x);
      if (!across && !down) continue;
      const isHorizontal = across >= down - 1e-6;
      const name = `${isHorizontal ? "h" : "v"}:${region.typeId}`;
      stretches.set(name, [...(stretches.get(name) ?? []), [...(isHorizontal ? x : y)] as [number, number]]);
    }
    for (const [name, list] of stretches) {
      let end = Number.NEGATIVE_INFINITY; let length = 0;
      for (const [from, to] of list.sort((left, right) => left[0] - right[0])) { length += Math.max(0, to - Math.max(from, end)); end = Math.max(end, to); }
      sums.set(name.slice(2), (sums.get(name.slice(2)) ?? 0) + length);
    }
  }
  return withExtras({ total: [...sums.values()].reduce((sum, length) => sum + length, 0), built: sums.get("built") ?? 0, open: sums.get("open") ?? 0 }, sums.get(DOORFRAME) ?? 0, sums.get(BEAM) ?? 0);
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
    const part = uniqueLength(outline, computeRuns(outline, "horizontal"), computeRuns(outline, "vertical"));
    total.total += part.total; total.built += part.built; total.open += part.open;
    if (part.doorframe) total.doorframe = (total.doorframe ?? 0) + part.doorframe;
    if (part.beam) total.beam = (total.beam ?? 0) + part.beam;
  }
  const drawings = selectedGroups.size;
  if (drawings !== 1) return { drawings, total, isRectangle: false };

  // One drawing may be several wall pieces joined by diagonals: its sides are measured over all of them.
  const outline = attachedSides.length ? perimeterCells(selection) : perimeterCells(single);
  if (!outline.length) {
    const strokes = [...new Set(attachedSides.map((side) => side.strokeId))];
    const sides = strokes.map((strokeId, index) => ({ name: strokes.length > 1 ? `אלכסון ${index + 1}` : "אלכסון", ...diagonalTotals(attachedSides.filter((side) => side.strokeId === strokeId)) }));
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
  // A wall one tefach thick lies on part of its row, so its runs are found by the row (D-173).
  const partial = new Set(outline.filter((cell) => cell.regions.reduce((sum, region) => sum + (region.xEnd.n / region.xEnd.d - region.xStart.n / region.xStart.d) * (region.yEnd.n / region.yEnd.d - region.yStart.n / region.yStart.d), 0) < 1 - 1e-6).map((cell) => key(cell.x, cell.y)));
  const visible = visibleRunLabels(horizontal, vertical);
  const thin = (runs: CellRun[], row: number, isHorizontal: boolean) => runs.filter((run) => run.thickness !== undefined && run.length > run.thickness && runRow(run) === row
    && partial.has(isHorizontal ? key(Math.floor(run.start + 1e-6), row) : key(row, Math.floor(run.start + 1e-6))));
  const rowRuns = (row: number) => [...horizontal.filter((run) => run.line === row), ...thin(visible.horizontal, row, true).filter((run) => run.line !== row)];
  const columnRuns = (column: number) => [...vertical.filter((run) => run.line === column), ...thin(visible.vertical, column, false).filter((run) => run.line !== column)];
  const sides: SideSummary[] = [
    { name: "צפון", ...measure(rowRuns(bounds.minY)) },
    { name: "מזרח", ...measure(columnRuns(bounds.maxX)) },
    { name: "דרום", ...measure(rowRuns(bounds.maxY)) },
    { name: "מערב", ...measure(columnRuns(bounds.minX)) },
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
