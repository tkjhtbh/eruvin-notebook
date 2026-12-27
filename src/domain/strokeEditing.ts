import { outlinePoints, strokeBounds, type FreeStroke, type FreeStrokePoint } from "./freeStrokes";

/**
 * Correcting a freeform shape after it was drawn, and help with drawing it exactly (D-168).
 * It is for shapes made of corners (freeform shape, straight line, arrow). Drawing by hand is
 * left exactly as it was drawn. Everything here is pure and works in board units (cells).
 * A corrected stroke is still a plain list of points, so nothing changes in the saved data.
 */

type Pt = FreeStrokePoint;

const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const samePoint = (a: Pt, b: Pt) => distance(a, b) < 1e-9;

/** True for a line drawn by hand: many points, close together. A clicked shape has only its corners. */
export function isHandDrawn(stroke: Pick<FreeStroke, "points">): boolean {
  const { points } = stroke;
  if (points.length <= 12) return false;
  const length = points.slice(1).reduce((sum, point, index) => sum + distance(points[index]!, point), 0);
  return length / (points.length - 1) < 0.5;
}

/** Moves one corner; the others stay. */
export function moveStrokePoint(stroke: FreeStroke, index: number, to: Pt): FreeStroke {
  return { ...stroke, points: stroke.points.map((point, at) => at === index ? { x: to.x, y: to.y } : point) };
}

/** Adds a point after `index`. */
export function insertStrokePoint(stroke: FreeStroke, index: number, point: Pt): FreeStroke {
  return { ...stroke, points: [...stroke.points.slice(0, index + 1), point, ...stroke.points.slice(index + 1)] };
}

/** Removes a point. A line keeps at least two points; a closed shape left with two becomes an open line. */
export function removeStrokePoint(stroke: FreeStroke, index: number): FreeStroke {
  if (stroke.points.length <= 2) return stroke;
  const points = stroke.points.filter((_, at) => at !== index);
  const { closed, ...open } = stroke;
  return closed && points.length > 2 ? { ...open, closed, points } : { ...open, points };
}

/** The side of the outline nearest to a point: the index of its first corner, and the place on it. */
export function nearestSide(stroke: FreeStroke, point: Pt): { index: number; point: Pt; distance: number } | undefined {
  const outline = outlinePoints(stroke);
  let best: { index: number; point: Pt; distance: number } | undefined;
  for (let index = 0; index < outline.length - 1; index += 1) {
    const a = outline[index]!; const b = outline[index + 1]!;
    const squared = distance(a, b) ** 2;
    const t = squared ? Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / squared)) : 0;
    const on = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    const away = distance(on, point);
    if (!best || away < best.distance) best = { index, point: on, distance: away };
  }
  return best;
}

/** Which edges a size handle pulls: -1 the low edge, 1 the high edge, 0 neither. */
export interface SizeHandle { x: -1 | 0 | 1; y: -1 | 0 | 1 }
export const SIZE_HANDLES: readonly SizeHandle[] = [
  { x: -1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0 },
  { x: 1, y: 1 }, { x: 0, y: 1 }, { x: -1, y: 1 }, { x: -1, y: 0 },
];
const MIN_SIZE = 0.1;

/** Stretches a stroke so that the pulled edge or corner reaches `to`; the opposite side stays in place. */
export function resizeStroke(stroke: FreeStroke, handle: SizeHandle, to: Pt, keepRatio = false): FreeStroke {
  const { minX, minY, maxX, maxY } = strokeBounds(stroke);
  const axis = (side: -1 | 0 | 1, low: number, high: number, target: number) => {
    const size = high - low;
    if (side === 0 || size < 1e-6) return 1;
    return Math.max(MIN_SIZE, side > 0 ? target - low : high - target) / size;
  };
  let scaleX = axis(handle.x, minX, maxX, to.x);
  let scaleY = axis(handle.y, minY, maxY, to.y);
  if (keepRatio && handle.x !== 0 && handle.y !== 0) scaleX = scaleY = Math.max(scaleX, scaleY);
  const fixedX = handle.x < 0 ? maxX : minX; const fixedY = handle.y < 0 ? maxY : minY;
  return { ...stroke, points: stroke.points.map((point) => ({ x: fixedX + (point.x - fixedX) * scaleX, y: fixedY + (point.y - fixedY) * scaleY })) };
}

export interface SnapResult {
  point: Pt;
  /** The points that `point` was lined up with, for guide lines on the board. */
  guides: Pt[];
}

/**
 * Snaps a point while drawing or correcting, in this order: onto an existing point; in line
 * (across or down) with one of the shape's own points; onto the squares (their lines and middles).
 * `reach` is the pulling distance in board units.
 */
export function snapDrawingPoint(point: Pt, own: readonly Pt[], others: readonly Pt[], reach: number): SnapResult {
  let nearest: Pt | undefined;
  for (const candidate of [...own, ...others]) {
    if (distance(candidate, point) <= reach && (!nearest || distance(candidate, point) < distance(nearest, point))) nearest = candidate;
  }
  if (nearest) return { point: { ...nearest }, guides: [] };
  const guides: Pt[] = [];
  const axis = (key: "x" | "y") => {
    let aligned: Pt | undefined;
    for (const candidate of own) {
      const away = Math.abs(candidate[key] - point[key]);
      if (away <= reach * 0.7 && (!aligned || away < Math.abs(aligned[key] - point[key]))) aligned = candidate;
    }
    if (aligned) { guides.push(aligned); return aligned[key]; }
    const line = Math.round(point[key]);
    if (Math.abs(line - point[key]) <= reach * 0.7) return line;
    const middle = Math.round(point[key] * 2) / 2;
    return Math.abs(middle - point[key]) <= reach * 0.5 ? middle : point[key];
  };
  return { point: { x: axis("x"), y: axis("y") }, guides };
}

/** Turns the line from `start` to `end` to the nearest multiple of 45 degrees, keeping its length. */
export function lockAngle(start: Pt, end: Pt): Pt {
  const length = distance(start, end);
  const angle = Math.round(Math.atan2(end.y - start.y, end.x - start.x) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
}

/** The angle at `corner` between the sides going to `a` and `b`, in degrees (0 to 180). */
export function cornerAngle(a: Pt, corner: Pt, b: Pt): number {
  const turn = Math.abs(Math.atan2(a.y - corner.y, a.x - corner.x) - Math.atan2(b.y - corner.y, b.x - corner.x)) * 180 / Math.PI;
  return turn > 180 ? 360 - turn : turn;
}

const rounded = (value: number, digits: number) => String(Number(value.toFixed(digits)));

/** Length in squares, and the angle to the previous side (or, for a first side, to the horizontal). */
export function sideMeasure(from: Pt, to: Pt, previous?: Pt): string {
  const angle = previous && !samePoint(previous, from)
    ? cornerAngle(previous, from, to)
    : Math.min(cornerAngle({ x: from.x + 1, y: from.y }, from, to), cornerAngle({ x: from.x - 1, y: from.y }, from, to));
  return `אורך ${rounded(distance(from, to), 1)} · זווית ${rounded(angle, 0)}°`;
}

/**
 * Straightens a shape: sides that are nearly level, upright or at 45 degrees become exactly so,
 * and other slants stay. With `toGrid`, a shape of only level and upright sides also sits on the squares.
 */
export function straightenStroke(stroke: FreeStroke, toGrid: boolean): FreeStroke {
  const points = stroke.points.filter((point, index, all) => index === 0 || !samePoint(point, all[index - 1]!)).map((point) => ({ ...point }));
  if (points.length < 2 || isHandDrawn(stroke)) return stroke;
  const closed = Boolean(stroke.closed) && points.length > 2;
  const sides = points.map((_, index) => [index, (index + 1) % points.length] as const).slice(0, closed ? undefined : -1);
  const angles = sides.map(([from, to]) => {
    const angle = Math.atan2(points[to]!.y - points[from]!.y, points[to]!.x - points[from]!.x);
    const eighth = Math.round(angle / (Math.PI / 4));
    // Level and upright pull harder than 45 degrees.
    return Math.abs(angle - eighth * Math.PI / 4) <= (eighth % 2 ? 9 : 16) * Math.PI / 180 ? eighth * Math.PI / 4 : undefined;
  });
  // Turn every such side in place, again and again, until all of them agree at the shared corners.
  for (let pass = 0; pass < 400; pass += 1) {
    sides.forEach(([from, to], index) => {
      const angle = angles[index];
      if (angle === undefined) return;
      const a = points[from]!; const b = points[to]!;
      const off = (-(b.x - a.x) * Math.sin(angle) + (b.y - a.y) * Math.cos(angle)) / 2;
      a.x -= off * Math.sin(angle); a.y += off * Math.cos(angle);
      b.x += off * Math.sin(angle); b.y -= off * Math.cos(angle);
    });
  }
  const square = angles.every((angle) => angle !== undefined && Math.round(angle / (Math.PI / 4)) % 2 === 0);
  const onGrid = toGrid && square && sides.every(([from, to]) => distance(points[from]!, points[to]!) >= 0.75);
  const clean = (value: number) => onGrid ? Math.round(value * 2) / 2 : Math.round(value * 1e6) / 1e6;
  return { ...stroke, points: points.map((point) => ({ x: clean(point.x), y: clean(point.y) })) };
}
