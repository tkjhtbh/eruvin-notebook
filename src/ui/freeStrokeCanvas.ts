import { arrowHead, arrowHeadSize, strokeAlpha, strokeBodyWidth, strokeDashPattern, type FreeStroke, type FreeStrokePoint } from "../domain/freeStrokes";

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
