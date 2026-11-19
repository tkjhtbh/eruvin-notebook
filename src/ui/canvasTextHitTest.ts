import type { CanvasText } from "../domain/model";
import type { Point } from "../domain/coordinates";

/** Hit-tests the visible text rectangle rather than only its insertion point. */
export function canvasTextHitTest(
  annotation: CanvasText,
  point: Point,
  lineWidths: number[],
  cellSize: number,
  offset: Point,
): boolean {
  const left = annotation.x * cellSize + offset.x - 5;
  const top = annotation.y * cellSize + offset.y - 5;
  const width = Math.max(0, ...lineWidths);
  const lineHeight = annotation.fontSize * cellSize / 32 * 1.25;
  return point.x >= left && point.x <= left + width + 10
    && point.y >= top && point.y <= top + lineWidths.length * lineHeight + 10;
}
