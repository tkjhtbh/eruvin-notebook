import { arrowHead, arrowHeadSize, strokeAlpha, strokeBodyWidth, strokeDashPattern, type FreeStroke, type FreeStrokePoint, outlinePoints, strokeBounds } from "../domain/freeStrokes";
import { isHandDrawn, SIZE_HANDLES, type SizeHandle } from "../domain/strokeEditing";

/** Traces the stroke's path (open line, or closed shape) on the context, in screen pixels. */
function tracePath(context: CanvasRenderingContext2D, points: readonly { x: number; y: number }[], closed: boolean): void {
  context.beginPath();
  points.forEach((point, index) => {
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  });
  if (closed && points.length > 2) context.closePath();
}

/**
 * Draws one free stroke on the board canvas. Points are board units (cells), so
 * they follow zoom and pan; the width stays in screen pixels, as in a paint program.
 * A line with a body color is drawn as a frame (the outline color, full width) with the
 * body (the fill color, narrower) on top. `move` shifts the stroke while it is being dragged; `selected` draws a dashed frame.
 */
export function drawFreeStroke(
  context: CanvasRenderingContext2D,
  stroke: FreeStroke,
  cellSize: number,
  offset: { x: number; y: number },
  move?: { dx: number; dy: number },
  selected = false,
): void {
  const dx = move?.dx ?? 0;
  const dy = move?.dy ?? 0;
  const toScreen = (point: FreeStrokePoint) => ({
    x: (point.x + dx) * cellSize + offset.x,
    y: (point.y + dy) * cellSize + offset.y,
  });
  const screenPoints = stroke.points.map(toScreen);
  // A single click still leaves a dot: a zero-length line with round caps.
  const drawn = screenPoints.length === 1 ? [screenPoints[0], { x: screenPoints[0].x + 0.01, y: screenPoints[0].y }] : screenPoints;
  const closed = Boolean(stroke.closed) && drawn.length > 2;
  context.save();
  context.globalAlpha = strokeAlpha(stroke.kind);
  context.lineCap = "round";
  context.lineJoin = "round";
  // The head is always drawn whole, also on a dashed line.
  const head = stroke.arrow ? arrowHead(screenPoints, arrowHeadSize(stroke.width)) : undefined;
  const drawHead = () => {
    if (!head) return;
    context.save();
    context.setLineDash([]);
    tracePath(context, head, false);
    context.stroke();
    context.restore();
  };
  // The body uses the same dashes, so every dash keeps its frame.
  if (stroke.dashed && screenPoints.length > 1) context.setLineDash(strokeDashPattern(stroke.width));
  // Frame (outline color) at full width.
  context.strokeStyle = stroke.color;
  context.lineWidth = stroke.width;
  tracePath(context, drawn, closed);
  context.stroke();
  drawHead();
  // Body (fill color) on top, narrower, so the frame shows on both sides.
  const body = strokeBodyWidth(stroke);
  if (body >= 1) {
    context.strokeStyle = stroke.fill ?? stroke.color;
    context.lineWidth = body;
    tracePath(context, drawn, closed);
    context.stroke();
    drawHead();
  }
  if (selected && stroke.points.length > 0) {
    const xs = screenPoints.map((point) => point.x);
    const ys = screenPoints.map((point) => point.y);
    const pad = stroke.width / 2 + 4;
    context.globalAlpha = 1;
    context.setLineDash([5, 4]);
    context.lineWidth = 1;
    context.strokeStyle = "#315b78";
    context.strokeRect(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2);
  }
  context.restore();
}

/**
 * Guide for a freeform shape while it is being clicked out: a dashed line from the
 * last point to the mouse, and a ring on the first point (double-click it to close the shape).
 */
export function drawShapeGuide(
  context: CanvasRenderingContext2D,
  points: readonly { x: number; y: number }[],
  cursor: { x: number; y: number } | undefined,
  cellSize: number,
  offset: { x: number; y: number },
): void {
  if (points.length === 0) return;
  const toScreen = (point: { x: number; y: number }) => ({ x: point.x * cellSize + offset.x, y: point.y * cellSize + offset.y });
  const first = toScreen(points[0]);
  const last = toScreen(points[points.length - 1]);
  context.save();
  context.setLineDash([5, 4]);
  context.lineWidth = 1;
  context.strokeStyle = "#315b78";
  context.globalAlpha = 1;
  if (cursor) {
    const mouse = toScreen(cursor);
    context.beginPath();
    context.moveTo(last.x, last.y);
    context.lineTo(mouse.x, mouse.y);
    context.stroke();
  }
  context.setLineDash([]);
  context.beginPath();
  context.arc(first.x, first.y, 5, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

/** A handle on the selected shape, in screen pixels (D-168): a corner, the middle of a side (adds a corner), or a size square. */
export type StrokeHandle = { x: number; y: number } & (
  | { kind: "point"; index: number }
  | { kind: "side"; index: number }
  | { kind: "size"; size: SizeHandle }
);

/** Room between the shape and its size frame, so the size squares never cover its corners. */
const SIZE_FRAME_GAP = 16;
/** A side shorter than this has no middle handle: it would sit on the corners. */
const MIN_SIDE_FOR_MIDDLE = 44;

/** The handles of a shape made of corners. Drawing by hand has none. */
export function strokeHandles(stroke: FreeStroke, cellSize: number, offset: { x: number; y: number }): StrokeHandle[] {
  if (isHandDrawn(stroke) || stroke.points.length < 2) return [];
  const toScreen = (point: FreeStrokePoint) => ({ x: point.x * cellSize + offset.x, y: point.y * cellSize + offset.y });
  const corners: StrokeHandle[] = stroke.points.map((point, index) => ({ kind: "point", index, ...toScreen(point) }));
  const outline = outlinePoints(stroke).map(toScreen);
  const middles = outline.slice(1).flatMap((to, index): StrokeHandle[] => {
    const from = outline[index];
    if (Math.hypot(to.x - from.x, to.y - from.y) < MIN_SIDE_FOR_MIDDLE) return [];
    return [{ kind: "side", index, x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }];
  });
  if (stroke.points.length < 3) return [...corners, ...middles];
  const bounds = strokeBounds(stroke);
  const low = toScreen({ x: bounds.minX, y: bounds.minY }); const high = toScreen({ x: bounds.maxX, y: bounds.maxY });
  const place = (side: -1 | 0 | 1, from: number, to: number) => side === 0 ? (from + to) / 2 : side < 0 ? from - SIZE_FRAME_GAP : to + SIZE_FRAME_GAP;
  // A flat shape cannot be stretched across, so it gets no squares that do nothing.
  const sizes = SIZE_HANDLES.filter((size) => (size.x === 0 || high.x - low.x > 1) && (size.y === 0 || high.y - low.y > 1));
  return [...corners, ...middles, ...sizes.map((size): StrokeHandle => ({ kind: "size", size, x: place(size.x, low.x, high.x), y: place(size.y, low.y, high.y) }))];
}

/** The handle under the pointer. Corners win over middles, and middles over size squares. */
export function strokeHandleAt(handles: readonly StrokeHandle[], point: { x: number; y: number }): StrokeHandle | undefined {
  for (const [kind, reach] of [["point", 9], ["side", 8], ["size", 9]] as const) {
    let best: StrokeHandle | undefined; let bestDistance: number = reach;
    for (const handle of handles) {
      const distance = Math.hypot(handle.x - point.x, handle.y - point.y);
      if (handle.kind === kind && distance <= bestDistance) { best = handle; bestDistance = distance; }
    }
    if (best) return best;
  }
  return undefined;
}

export function strokeHandleCursor(handle: StrokeHandle): string {
  if (handle.kind === "point") return "move";
  if (handle.kind === "side") return "copy";
  if (handle.size.x === 0) return "ns-resize";
  if (handle.size.y === 0) return "ew-resize";
  return handle.size.x === handle.size.y ? "nwse-resize" : "nesw-resize";
}

/** Draws the handles: round corners, small faded middles, and squares on a dashed size frame. */
export function drawStrokeHandles(context: CanvasRenderingContext2D, handles: readonly StrokeHandle[], activePoint?: number): void {
  context.save();
  context.strokeStyle = "#315b78";
  context.lineWidth = 1;
  const sizes = handles.filter((handle) => handle.kind === "size");
  if (sizes.length) {
    const xs = sizes.map((handle) => handle.x); const ys = sizes.map((handle) => handle.y);
    context.setLineDash([5, 4]);
    context.strokeRect(Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    context.setLineDash([]);
  }
  for (const handle of [...handles].reverse()) {
    context.beginPath();
    if (handle.kind === "size") context.rect(handle.x - 4, handle.y - 4, 8, 8);
    else context.arc(handle.x, handle.y, handle.kind === "point" ? 5.5 : 3.5, 0, Math.PI * 2);
    context.globalAlpha = handle.kind === "side" ? 0.75 : 1;
    context.fillStyle = handle.kind === "point" ? (handle.index === activePoint ? "#e67e22" : "#ffffff") : handle.kind === "side" ? "#9cc3dd" : "#ffffff";
    context.lineWidth = handle.kind === "point" ? 2 : 1;
    context.fill();
    context.stroke();
  }
  context.restore();
}

/** What helps to place a point exactly: lines to the points it is level with, and a label with length and angle. */
export interface DrawingAid { point: FreeStrokePoint; guides: readonly FreeStrokePoint[]; label?: string }

export function drawDrawingAid(context: CanvasRenderingContext2D, aid: DrawingAid, cellSize: number, offset: { x: number; y: number }): void {
  const toScreen = (point: FreeStrokePoint) => ({ x: point.x * cellSize + offset.x, y: point.y * cellSize + offset.y });
  const at = toScreen(aid.point);
  context.save();
  context.strokeStyle = "#e67e22";
  context.lineWidth = 1;
  context.setLineDash([3, 3]);
  for (const guide of aid.guides) {
    const from = toScreen(guide);
    context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(at.x, at.y); context.stroke();
  }
  if (aid.label) {
    context.setLineDash([]);
    context.font = "600 13px Arial, sans-serif";
    context.direction = "rtl"; context.textAlign = "center"; context.textBaseline = "middle";
    const width = context.measureText(aid.label).width + 14;
    const x = at.x + 16 + width / 2; const y = at.y - 24;
    context.fillStyle = "rgba(38, 53, 68, 0.9)";
    context.fillRect(x - width / 2, y - 11, width, 22);
    context.fillStyle = "#ffffff";
    context.fillText(aid.label, x, y);
  }
  context.restore();
}
