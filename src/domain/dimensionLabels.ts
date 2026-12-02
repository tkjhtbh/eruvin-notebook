import { computeRuns, findDrawingComponent, type CellRun } from "./geometry";
import type { CellRecord } from "./model";

export type LabelDirection = "horizontal" | "vertical";
export type LabelSide = "top" | "bottom" | "left" | "right";
/** `along` is the label's center along the run (world units); usually the run's middle. */
export interface DimensionLabel { run: CellRun; direction: LabelDirection; side: LabelSide; component: number; along: number }
interface ComponentBounds { minX: number; maxX: number; minY: number; maxY: number }

const EPSILON = 1e-8;

/** Hides a single-cell run when the perpendicular run already labels that cell (D-086). */
export function visibleRunLabels(horizontalRuns: CellRun[], verticalRuns: CellRun[]): { horizontal: CellRun[]; vertical: CellRun[] } {
  const horizontalSpan = horizontalRuns.length ? Math.max(...horizontalRuns.map((run) => run.start + run.length)) - Math.min(...horizontalRuns.map((run) => run.start)) : 0;
  const verticalSpan = verticalRuns.length ? Math.max(...verticalRuns.map((run) => run.start + run.length)) - Math.min(...verticalRuns.map((run) => run.start)) : 0;
  const preferHorizontal = horizontalSpan >= verticalSpan;
  const keep = (run: CellRun, perpendicular: CellRun[], preferThisAxis: boolean) => {
    if (run.length > 1) return true;
    if (run.length <= 0) return false;
    const along = run.start + run.length / 2;
    const across = run.line + 0.5;
    if (perpendicular.some((candidate) => candidate.length > 1 && candidate.typeId === run.typeId && Math.abs(candidate.line + 0.5 - along) < EPSILON && across >= candidate.start - EPSILON && across <= candidate.start + candidate.length + EPSILON)) return false;
    const crossingSingle = perpendicular.some((candidate) => candidate.length <= 1 && candidate.typeId === run.typeId && Math.abs(candidate.line + 0.5 - along) < EPSILON && Math.abs(candidate.start + candidate.length / 2 - across) < EPSILON);
    return !crossingSingle || preferThisAxis;
  };
  return {
    horizontal: horizontalRuns.filter((run) => keep(run, verticalRuns, preferHorizontal)),
    vertical: verticalRuns.filter((run) => keep(run, horizontalRuns, !preferHorizontal)),
  };
}

/** Assigns every cell to a connected drawing (any type, edge neighbours). */
export function componentIndexByCell(cells: Iterable<CellRecord>): Map<string, number> {
  const list = [...cells].sort((a, b) => a.y - b.y || a.x - b.x);
  const result = new Map<string, number>();
  let index = 0;
  for (const cell of list) {
    if (result.has(`${cell.x},${cell.y}`)) continue;
    for (const connected of findDrawingComponent(list, cell.x, cell.y)) result.set(`${connected.x},${connected.y}`, index);
    index++;
  }
  return result;
}

function runCellKey(run: CellRun, direction: LabelDirection): string {
  const along = Math.floor(run.start + Math.min(run.length, 1) / 2);
  return direction === "horizontal" ? `${along},${run.line}` : `${run.line},${along}`;
}

/**
 * Chooses which side of its own drawing every run label belongs on. The side is
 * decided per connected drawing, so a wall is labelled outside its own shape
 * even when other drawings share the board: a top wall above, a bottom wall
 * below, a left wall to the left, a right wall to the right. A drawing that is a
 * single row is labelled above (user request, D-090).
 */
export function dimensionLabels(cells: CellRecord[], options: { collapseParallel?: boolean; horizontalRuns?: CellRun[]; verticalRuns?: CellRun[] } = {}): DimensionLabel[] {
  if (cells.length === 0) return [];
  const horizontalRuns = options.horizontalRuns ?? computeRuns(cells, "horizontal");
  const verticalRuns = options.verticalRuns ?? computeRuns(cells, "vertical");
  const components = componentIndexByCell(cells);
  const bounds = new Map<number, ComponentBounds>();
  for (const cell of cells) {
    const component = components.get(`${cell.x},${cell.y}`)!;
    const current = bounds.get(component);
    if (!current) bounds.set(component, { minX: cell.x, maxX: cell.x, minY: cell.y, maxY: cell.y });
    else {
      current.minX = Math.min(current.minX, cell.x); current.maxX = Math.max(current.maxX, cell.x);
      current.minY = Math.min(current.minY, cell.y); current.maxY = Math.max(current.maxY, cell.y);
    }
  }
  const byComponent = new Map<number, { horizontal: CellRun[]; vertical: CellRun[] }>();
  const add = (run: CellRun, direction: LabelDirection) => {
    const component = components.get(runCellKey(run, direction)) ?? -1;
    const group = byComponent.get(component) ?? { horizontal: [], vertical: [] };
    group[direction].push(run);
    byComponent.set(component, group);
  };
  horizontalRuns.forEach((run) => add(run, "horizontal"));
  verticalRuns.forEach((run) => add(run, "vertical"));

  const labels: DimensionLabel[] = [];
  for (const component of [...byComponent.keys()].sort((a, b) => a - b)) {
    const group = byComponent.get(component)!;
    const box = bounds.get(component);
    const visible = visibleRunLabels(group.horizontal, group.vertical);
    const sideOf = (run: CellRun, direction: LabelDirection): LabelSide => {
      if (!box) return direction === "horizontal" ? "top" : "left";
      if (direction === "horizontal") return box.minY === box.maxY || run.line - box.minY <= box.maxY - run.line ? "top" : "bottom";
      return run.line - box.minX <= box.maxX - run.line ? "left" : "right";
    };
    for (const direction of ["horizontal", "vertical"] as const) {
      let items = visible[direction].map((run) => {
        const side = sideOf(run, direction);
        return { run, direction, side, component, along: labelAnchor(run, direction, side, components) };
      });
      if (options.collapseParallel) items = collapseParallelRuns(items);
      labels.push(...items);
    }
  }
  return labels;
}

/**
 * The middle of the run, unless a perpendicular wall leaves the run there on
 * the label's side (a cross or a T seen from the stem side). Then the number
 * moves to the middle of the longest stretch whose outer side is free, so it
 * never sits on top of another wall.
 */
function labelAnchor(run: CellRun, direction: LabelDirection, side: LabelSide, occupied: Map<string, number>): number {
  const middle = run.start + run.length / 2;
  const offset = side === "top" || side === "left" ? -1 : 1;
  const blocked = (position: number) => direction === "horizontal"
    ? occupied.has(`${position},${run.line + offset}`)
    : occupied.has(`${run.line + offset},${position}`);
  const first = Math.ceil(run.start - EPSILON);
  const last = Math.floor(run.start + run.length + EPSILON) - 1;
  if (last < first || !blocked(Math.floor(middle - EPSILON)) && !blocked(Math.floor(middle))) return middle;
  let best: { start: number; end: number } | undefined;
  let start: number | undefined;
  for (let position = first; position <= last + 1; position++) {
    const free = position <= last && !blocked(position);
    if (free && start === undefined) start = position;
    if (!free && start !== undefined) {
      if (!best || position - start > best.end - best.start) best = { start, end: position };
      start = undefined;
    }
  }
  return best ? (best.start + best.end) / 2 : middle;
}

/**
 * A wall that is thicker than one cell yields identical runs on adjacent lines.
 * Keep only the run that faces outside, so the export shows one number per wall.
 */
function collapseParallelRuns(items: DimensionLabel[]): DimensionLabel[] {
  const bands = new Map<string, DimensionLabel[]>();
  for (const item of items) {
    const id = `${item.run.typeId}:${item.run.start.toFixed(6)}:${item.run.length.toFixed(6)}`;
    const band = bands.get(id) ?? []; band.push(item); bands.set(id, band);
  }
  const kept: DimensionLabel[] = [];
  for (const band of bands.values()) {
    band.sort((a, b) => a.run.line - b.run.line);
    let segment: DimensionLabel[] = [];
    const flush = () => {
      if (!segment.length) return;
      const outward = segment.filter((item) => item.side === "top" || item.side === "left").length >= segment.length / 2;
      kept.push(outward ? segment[0]! : segment.at(-1)!);
      segment = [];
    };
    for (const item of band) {
      if (segment.length && item.run.line !== segment.at(-1)!.run.line + 1) flush();
      segment.push(item);
    }
    flush();
  }
  return items.filter((item) => kept.includes(item));
}
