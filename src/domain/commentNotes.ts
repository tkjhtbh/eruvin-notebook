import { componentIndexByCell } from "./dimensionLabels";
import type { CanvasText, CellRecord } from "./model";

export interface CommentOwnership {
  /** Drawing index of every occupied cell ("x,y" → index). */
  drawingByCell: Map<string, number>;
  /** Comment note id → index of the drawing it is attached to. */
  ownerByNote: Map<string, number>;
}

/**
 * Note 4: a floating note belongs to the drawing it was placed on or next to —
 * the smallest drawing whose outline, widened by one cell, contains the note's
 * anchor point. Hovering that drawing (or the note's icon) opens the note.
 */
export function commentOwnership(cells: Iterable<CellRecord>, annotations: readonly CanvasText[]): CommentOwnership {
  const drawingByCell = componentIndexByCell(cells);
  const bounds = new Map<number, { minX: number; minY: number; maxX: number; maxY: number }>();
  for (const [key, index] of drawingByCell) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    const box = bounds.get(index);
    if (!box) bounds.set(index, { minX: x, minY: y, maxX: x + 1, maxY: y + 1 });
    else { box.minX = Math.min(box.minX, x); box.minY = Math.min(box.minY, y); box.maxX = Math.max(box.maxX, x + 1); box.maxY = Math.max(box.maxY, y + 1); }
  }
  const ownerByNote = new Map<string, number>();
  for (const note of annotations) {
    if (!note.isComment) continue;
    let best: { index: number; area: number } | undefined;
    for (const [index, box] of bounds) {
      if (note.x < box.minX - 1 || note.x > box.maxX + 1 || note.y < box.minY - 1 || note.y > box.maxY + 1) continue;
      const area = (box.maxX - box.minX) * (box.maxY - box.minY);
      if (!best || area < best.area) best = { index, area };
    }
    if (best) ownerByNote.set(note.id, best.index);
  }
  return { drawingByCell, ownerByNote };
}

/** Size, in screen pixels, of the collapsed note icon. */
export function commentIconSize(cellSize: number): number {
  return Math.max(16, Math.min(26, cellSize * 0.6));
}
