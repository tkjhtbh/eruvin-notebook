import { BEAM, DOORFRAME } from "./cellTypes";
import type { DiagonalAnalysis, Pt } from "./diagonals";
import { isFullRegion } from "./geometry";
import type { CellRecord } from "./model";

/**
 * Tzurat hapetach (D-133): a run of cells drawn with a beam along its middle and
 * a thick round post at each end. Everything here is display geometry in cell
 * units; the posts never add to a run's length.
 */

export interface FrameLine { x1: number; y1: number; x2: number; y2: number }
export interface FrameShapes { lines: FrameLine[]; posts: Pt[] }

/** Sizes in cell units, shared by the board, the previews and the export. */
export const FRAME_INSET = 0.22;
export const FRAME_LINE_WIDTH = 0.1;
export const FRAME_POST_RADIUS = 0.2;
/** Beam (D-162): a third of a cell thick, over the whole length of its run. */
export const BEAM_WIDTH = 1 / 3;
export const BEAM_COLOR = "#5b3413";

type Direction = "horizontal" | "vertical";

const key = (x: number, y: number) => `${x},${y}`;

function isWholeCellOf(cell: CellRecord | undefined, typeId: string): boolean {
  return Boolean(cell && cell.regions.length === 1 && cell.regions[0]!.typeId === typeId && isFullRegion(cell.regions[0]!));
}

export function isDoorframeCell(cell: CellRecord | undefined): boolean {
  return isWholeCellOf(cell, DOORFRAME);
}

export function doorframeShapes(cells: readonly CellRecord[], analysis?: DiagonalAnalysis, inset = FRAME_INSET): FrameShapes {
  return runShapes(cells, analysis, DOORFRAME, inset, 0);
}

/** The beam lines (D-162): edge to edge, and at a turn they overlap by half a width so the corner is filled. */
export function beamLines(cells: readonly CellRecord[], analysis?: DiagonalAnalysis): FrameLine[] {
  return runShapes(cells, analysis, BEAM, 0, BEAM_WIDTH / 2).lines;
}

function runShapes(cells: readonly CellRecord[], analysis: DiagonalAnalysis | undefined, typeId: string, inset: number, turnReach: number): FrameShapes {
  const lines: FrameLine[] = [];
  const posts = new Map<string, Pt>();
  const addPost = (point: Pt) => posts.set(`${point.x.toFixed(3)},${point.y.toFixed(3)}`, point);
  const addLine = (from: Pt, to: Pt) => { lines.push({ x1: from.x, y1: from.y, x2: to.x, y2: to.y }); addPost(from); addPost(to); };

  const all = new Map(cells.map((cell) => [key(cell.x, cell.y), cell]));
  const member = (cell: CellRecord | undefined) => isWholeCellOf(cell, typeId);
  const frames = cells.filter(member);
  const isFrame = (x: number, y: number) => member(all.get(key(x, y)));

  /** The directions in which a frame cell carries a beam. A lone cell follows the wall it stands in. */
  const directions = (cell: CellRecord): Record<Direction, boolean> => {
    const horizontal = isFrame(cell.x - 1, cell.y) || isFrame(cell.x + 1, cell.y);
    const vertical = isFrame(cell.x, cell.y - 1) || isFrame(cell.x, cell.y + 1);
    if (horizontal || vertical) return { horizontal, vertical };
    const besideHorizontal = all.has(key(cell.x - 1, cell.y)) || all.has(key(cell.x + 1, cell.y));
    const besideVertical = all.has(key(cell.x, cell.y - 1)) || all.has(key(cell.x, cell.y + 1));
    const upright = besideVertical && !besideHorizontal;
    return { horizontal: !upright, vertical: upright };
  };

  for (const direction of ["horizontal", "vertical"] as const) {
    const flat = direction === "horizontal";
    const along = (cell: CellRecord) => flat ? cell.x : cell.y;
    const across = (cell: CellRecord) => flat ? cell.y : cell.x;
    const members = frames.filter((cell) => directions(cell)[direction]).sort((a, b) => across(a) - across(b) || along(a) - along(b));
    const runs: CellRecord[][] = [];
    for (const cell of members) {
      const run = runs.at(-1);
      const previous = run?.at(-1);
      if (previous && across(previous) === across(cell) && along(cell) === along(previous) + 1 && !cell.post?.[direction]) run!.push(cell);
      else runs.push([cell]);
    }
    for (const run of runs) {
      const first = run[0]!; const last = run.at(-1)!;
      const turns = (cell: CellRecord) => directions(cell)[flat ? "vertical" : "horizontal"] || Boolean(analysis?.gridJointKeys.has(key(cell.x, cell.y)));
      const before = all.get(key(first.x - (flat ? 1 : 0), first.y - (flat ? 0 : 1)));
      const after = all.get(key(last.x + (flat ? 1 : 0), last.y + (flat ? 0 : 1)));
      // A post added by hand sits exactly on the boundary the two runs share.
      const start = first.post?.[direction] && member(before) ? along(first) : along(first) + (turns(first) ? 0.5 - turnReach : inset);
      const end = after?.post?.[direction] && member(after) ? along(last) + 1 : along(last) + (turns(last) ? 0.5 + turnReach : 1 - inset);
      const line = across(first) + 0.5;
      addLine(flat ? { x: start, y: line } : { x: line, y: start }, flat ? { x: end, y: line } : { x: line, y: end });
    }
  }

  for (const side of analysis?.sides ?? []) {
    if (side.typeId !== typeId) continue;
    const dx = side.end.x - side.start.x; const dy = side.end.y - side.start.y;
    const length = Math.hypot(dx, dy) || 1;
    const pulled = (point: Pt, sign: number): Pt => analysis!.joints.some((joint) => Math.hypot(joint.vertex.x - point.x, joint.vertex.y - point.y) < 1e-3)
      ? point
      : { x: point.x + sign * dx / length * inset, y: point.y + sign * dy / length * inset };
    addLine(pulled(side.start, 1), pulled(side.end, -1));
  }
  return { lines, posts: [...posts.values()] };
}

export interface PostTarget { x: number; y: number; direction: Direction; present: boolean }

/**
 * The boundary inside a beam nearest to `point`, where a post can be added or
 * removed. `x`,`y` is the cell that stores it: the one right of / below the boundary.
 */
export function postTargetAt(cells: ReadonlyMap<string, CellRecord>, cell: { x: number; y: number }, point: { x: number; y: number }): PostTarget | undefined {
  if (!isDoorframeCell(cells.get(key(cell.x, cell.y)))) return undefined;
  const fx = point.x - cell.x; const fy = point.y - cell.y;
  const candidates = [
    { x: cell.x, y: cell.y, direction: "horizontal" as const, distance: fx, neighbour: key(cell.x - 1, cell.y) },
    { x: cell.x + 1, y: cell.y, direction: "horizontal" as const, distance: 1 - fx, neighbour: key(cell.x + 1, cell.y) },
    { x: cell.x, y: cell.y, direction: "vertical" as const, distance: fy, neighbour: key(cell.x, cell.y - 1) },
    { x: cell.x, y: cell.y + 1, direction: "vertical" as const, distance: 1 - fy, neighbour: key(cell.x, cell.y + 1) },
  ].filter((item) => isDoorframeCell(cells.get(item.neighbour))).sort((a, b) => a.distance - b.distance);
  const best = candidates[0];
  if (!best) return undefined;
  return { x: best.x, y: best.y, direction: best.direction, present: Boolean(cells.get(key(best.x, best.y))?.post?.[best.direction]) };
}

/** The same cell with the post on its left (horizontal) or top (vertical) boundary switched. */
export function togglePost(cell: CellRecord, direction: Direction): CellRecord {
  const { post, ...rest } = cell;
  const next = { ...post, [direction]: !post?.[direction] };
  return next.horizontal || next.vertical
    ? { ...rest, post: { ...(next.horizontal ? { horizontal: true } : {}), ...(next.vertical ? { vertical: true } : {}) } }
    : rest;
}
