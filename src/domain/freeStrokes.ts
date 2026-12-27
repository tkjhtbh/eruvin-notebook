/**
 * Free drawing (note 3 of round 4): pen and marker strokes that float above the
 * cells and the notes. A stroke is not tied to the grid: its points are in board
 * units (cells, fractional allowed), and its width is in screen pixels.
 * Strokes belong to the board draft only; they are not part of geometry, and
 * they never change cell counts or run lengths.
 */

export type FreeStrokeKind = "pen" | "marker";

export interface FreeStrokePoint {
  x: number;
  y: number;
}

export interface FreeStroke {
  id: string;
  kind: FreeStrokeKind;
  /** Outline color (the frame of a shape, or the line itself). */
  color: string;
  /** Line width in screen pixels. */
  width: number;
  points: FreeStrokePoint[];
  /** A closed shape (Office "freeform"): the last point joins the first. Absent = open line (older drawings). */
  closed?: boolean;
  /** Body color of the line, drawn inside its frame (`color`). Absent = the whole line in `color`. */
  fill?: string;
  /** A dashed (broken) line. Absent = continuous line. */
  dashed?: boolean;
  /** An arrow: a head at the last point (D-166). Absent = a plain line. */
  arrow?: boolean;
}

export const FREE_STROKE_COLORS = ["#263544", "#c62828", "#1565c0", "#2e7d32", "#f9a825"] as const;
/** Body colors for the line; "no body color" is the absence of `fill`, and the whole line takes the frame color. */
export const FREE_STROKE_FILL_COLORS = ["#ffffff", "#263544", "#c62828", "#1565c0", "#2e7d32", "#f9a825"] as const;
export const FREE_STROKE_WIDTHS = [1, 2, 4, 8, 14] as const;
export const FREE_STROKE_KINDS: readonly FreeStrokeKind[] = ["pen", "marker"];
/** Limits shared by drawing and import: a backup the app writes must always be restorable. */
export const FREE_STROKE_MAX_POINTS = 20000;
export const FREE_STROKE_MAX_COUNT = 5000;
const MAX_POINTS_PER_STROKE = FREE_STROKE_MAX_POINTS;
const MAX_STROKES = FREE_STROKE_MAX_COUNT;

export function strokeAlpha(kind: FreeStrokeKind): number {
  return kind === "marker" ? 0.4 : 1;
}

export function strokeBounds(stroke: FreeStroke): { minX: number; minY: number; maxX: number; maxY: number } {
  const xs = stroke.points.map((point) => point.x);
  const ys = stroke.points.map((point) => point.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

export function translateStroke(stroke: FreeStroke, dx: number, dy: number): FreeStroke {
  if (dx === 0 && dy === 0) return stroke;
  return { ...stroke, points: stroke.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) };
}

function distanceToSegment(point: FreeStrokePoint, a: FreeStrokePoint, b: FreeStrokePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** The points the outline runs through: a closed shape adds its first point at the end, so the closing side counts. */
export function outlinePoints(stroke: FreeStroke): FreeStrokePoint[] {
  return stroke.closed && stroke.points.length > 2 ? [...stroke.points, stroke.points[0]] : stroke.points;
}

/** Even-odd test: true when the point lies inside the closed polygon. */
export function pointInPolygon(point: FreeStrokePoint, polygon: readonly FreeStrokePoint[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const a = polygon[index];
    const b = polygon[previous];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Width of the frame on each side of the body, in screen pixels (about a fifth of the line, at least 1). */
export function strokeFrameWidth(width: number): number {
  return Math.max(1, Math.round(width * 0.2));
}

/** Width of the body inside the frame, in screen pixels. 0 when the line has no body color. */
export function strokeBodyWidth(stroke: Pick<FreeStroke, "width" | "fill">): number {
  return stroke.fill === undefined ? 0 : stroke.width - 2 * strokeFrameWidth(stroke.width);
}

/** Length of each side of an arrow head, in screen pixels: grows with the line width. */
export function arrowHeadSize(width: number): number {
  return Math.max(10, width * 3);
}

/**
 * The two sides of an arrow head as one path (side, tip, side), in the units of
 * `points` and `size`. The direction is taken from the last point that differs
 * from the tip. Undefined when the line has no length.
 */
export function arrowHead(points: readonly FreeStrokePoint[], size: number): FreeStrokePoint[] | undefined {
  const tip = points.at(-1);
  const from = tip && [...points].reverse().find((point) => Math.hypot(tip.x - point.x, tip.y - point.y) > 1e-9);
  if (!tip || !from) return undefined;
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const side = (turn: number) => ({ x: tip.x - size * Math.cos(angle + turn), y: tip.y - size * Math.sin(angle + turn) });
  return [side(Math.PI / 6), tip, side(-Math.PI / 6)];
}

/**
 * Dash and gap lengths of a dashed line, in screen pixels. Round caps add the line width
 * to every dash and take it from every gap, so the gap includes the width and stays visible.
 */
export function strokeDashPattern(width: number): [number, number] {
  return [Math.max(4, width * 2), Math.max(3, width) + width];
}

/** True when the point is within `tolerance` board units of the stroke's line, or inside a closed shape. */
export function strokeHit(stroke: FreeStroke, point: FreeStrokePoint, tolerance: number): boolean {
  const points = outlinePoints(stroke);
  if (points.length === 0) return false;
  if (points.length === 1) return Math.hypot(point.x - points[0].x, point.y - points[0].y) <= tolerance;
  for (let index = 1; index < points.length; index += 1) {
    if (distanceToSegment(point, points[index - 1], points[index]) <= tolerance) return true;
  }
  return Boolean(stroke.closed && pointInPolygon(point, stroke.points));
}

/** The top-most stroke under the point (the last one drawn). */
export function findStrokeAt(strokes: readonly FreeStroke[], point: FreeStrokePoint, tolerance: number): FreeStroke | undefined {
  for (let index = strokes.length - 1; index >= 0; index -= 1) {
    if (strokeHit(strokes[index], point, tolerance)) return strokes[index];
  }
  return undefined;
}

/**
 * Checks strokes read from storage or a backup file. Returns undefined when the
 * value is not a valid list, so the caller can refuse the file instead of
 * drawing garbage. Missing or invalid optional fields fail the whole list.
 */
export function sanitizeFreeStrokes(value: unknown): FreeStroke[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_STROKES) return undefined;
  const result: FreeStroke[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return undefined;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || row.id.length === 0 || row.id.length > 100) return undefined;
    if (!FREE_STROKE_KINDS.includes(row.kind as FreeStrokeKind)) return undefined;
    if (typeof row.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(row.color)) return undefined;
    if (typeof row.width !== "number" || !Number.isFinite(row.width) || row.width < 1 || row.width > 40) return undefined;
    if (!Array.isArray(row.points) || row.points.length === 0 || row.points.length > MAX_POINTS_PER_STROKE) return undefined;
    const points: FreeStrokePoint[] = [];
    for (const point of row.points) {
      if (!point || typeof point !== "object") return undefined;
      const { x, y } = point as Record<string, unknown>;
      if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return undefined;
      points.push({ x, y });
    }
    // Shape fields are optional: drawings saved before shapes existed have neither, and stay open and unfilled.
    if (row.closed !== undefined && typeof row.closed !== "boolean") return undefined;
    if (row.fill !== undefined && (typeof row.fill !== "string" || !/^#[0-9a-fA-F]{6}$/.test(row.fill))) return undefined;
    if (row.dashed !== undefined && typeof row.dashed !== "boolean") return undefined;
    if (row.arrow !== undefined && typeof row.arrow !== "boolean") return undefined;
    const stroke: FreeStroke = { id: row.id, kind: row.kind as FreeStrokeKind, color: row.color, width: row.width, points };
    if (row.closed === true) stroke.closed = true;
    if (row.fill !== undefined) stroke.fill = row.fill as string;
    if (row.dashed === true) stroke.dashed = true;
    if (row.arrow === true) stroke.arrow = true;
    result.push(stroke);
  }
  return result;
}

/** Screen pixels per cell at the default zoom (the board's default cell size). */
export const STROKE_CELL_PX = 32;
const SAMPLE_STEP = 0.1;

/**
 * True when the stroke's line comes within `tolerance` board units of a cell in
 * `cellKeys` ("x,y"). A touch counts: the default tolerance is half the stroke's width.
 */
export function strokeTouchesCells(stroke: FreeStroke, cellKeys: ReadonlySet<string>, tolerance = stroke.width / 2 / STROKE_CELL_PX): boolean {
  const points = outlinePoints(stroke);
  const samples: FreeStrokePoint[] = [points[0]];
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE_STEP));
    for (let step = 1; step <= steps; step += 1) {
      samples.push({ x: a.x + ((b.x - a.x) * step) / steps, y: a.y + ((b.y - a.y) * step) / steps });
    }
  }
  for (const sample of samples) {
    for (let x = Math.floor(sample.x - tolerance); x <= Math.floor(sample.x + tolerance); x += 1) {
      for (let y = Math.floor(sample.y - tolerance); y <= Math.floor(sample.y + tolerance); y += 1) {
        if (cellKeys.has(`${x},${y}`)) return true;
      }
    }
  }
  return false;
}

/** The strokes that touch at least one of the given cells. */
export function strokesTouchingCells(strokes: readonly FreeStroke[], cellKeys: ReadonlySet<string>): FreeStroke[] {
  return strokes.filter((stroke) => strokeTouchesCells(stroke, cellKeys));
}
