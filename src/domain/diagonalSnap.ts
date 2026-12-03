import type { Point } from "./coordinates";

/**
 * Note 11: a diagonal is tied to the grid. Its start snaps to the nearest grid
 * point on a half-cell lattice — cell corners, edge midpoints and cell centres —
 * so a diagonal drawn from the end of a straight wall continues that wall's
 * centreline exactly (the lines export then joins them without a gap).
 */
export function snapDiagonalStart(point: Point): Point {
  return { x: Math.round(point.x * 2) / 2, y: Math.round(point.y * 2) / 2 };
}

/**
 * The direction snaps to multiples of 45° and the length to whole diagonal
 * cells. Every cell keeps its true size (side 1), so a 45° stroke of n cells is
 * n cells long — not n√2 grid steps — and lengths stay comparable with the
 * straight walls (note 10).
 */
export function snapDiagonalEnd(start: Point, current: Point): Point {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1e-9) return { ...start };
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  const cells = Math.max(1, Math.round(distance));
  const clean = (value: number) => Math.round(value * 1e9) / 1e9;
  return { x: clean(start.x + Math.cos(angle) * cells), y: clean(start.y + Math.sin(angle) * cells) };
}
