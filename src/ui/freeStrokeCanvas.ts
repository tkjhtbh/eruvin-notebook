import { strokeAlpha, type FreeStroke } from "../domain/freeStrokes";

/**
 * Draws one free stroke on the board canvas. Points are board units (cells), so
 * they follow zoom and pan; the width stays in screen pixels, as in a paint program.
 * `move` shifts the stroke while it is being dragged; `selected` draws a dashed frame.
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
  const toScreen = (point: { x: number; y: number }) => ({
    x: (point.x + dx) * cellSize + offset.x,
    y: (point.y + dy) * cellSize + offset.y,
  });
  context.save();
  context.globalAlpha = strokeAlpha(stroke.kind);
  context.strokeStyle = stroke.color;
  context.lineWidth = stroke.width;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  stroke.points.forEach((point, index) => {
    const screen = toScreen(point);
    if (index === 0) context.moveTo(screen.x, screen.y);
    else context.lineTo(screen.x, screen.y);
  });
  // A single click still leaves a dot: a zero-length line with round caps.
  if (stroke.points.length === 1) context.lineTo(toScreen(stroke.points[0]).x + 0.01, toScreen(stroke.points[0]).y);
  if (stroke.closed && stroke.points.length > 2) {
    context.closePath();
    if (stroke.fill !== undefined) {
      context.fillStyle = stroke.fill;
      context.fill();
    }
  }
  context.stroke();
  if (selected && stroke.points.length > 0) {
    const screenPoints = stroke.points.map(toScreen);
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
 * last point to the mouse, and a ring on the first point (click it to close the shape).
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
