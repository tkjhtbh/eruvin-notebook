import { LECHI } from "./cellTypes";
import { pieceCorners, pieceLength, type DiagonalAnalysis, type Pt } from "./diagonals";
import { isFullRegion } from "./geometry";
import type { CellRecord, OverlayCell } from "./model";

/**
 * Lechi (D-163): a whole cell that always stands against a standing wall (omed),
 * at the wall's own angle. Next to a straight wall it is an ordinary grid cell;
 * next to a diagonal it is a rotated cell in the overlay layer.
 */

export const LECHI_COLOR = "#a8672f";
/** How far (in cells) the pointer may be from a place for the lechi to jump there. */
export const LECHI_SNAP_DISTANCE = 1.5;
/** Squares that only touch are not overlapping; this much sinking into each other is. */
const OVERLAP = 0.08;

export type LechiPlacement =
  | { kind: "cell"; x: number; y: number }
  | { kind: "piece"; x: number; y: number; angle: number };

const gridSquare = (x: number, y: number): OverlayCell => ({ id: "", x: x + 0.5, y: y + 0.5, angle: 0, typeId: "" });

/** Separating-axis test for two rotated rectangles. `margin` > 0 asks for real overlap, < 0 also accepts touching. */
export function piecesOverlap(a: OverlayCell, b: OverlayCell, margin = OVERLAP): boolean {
  const first = pieceCorners(a); const second = pieceCorners(b);
  return [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2].every((angle) => {
    const project = (points: Pt[]) => points.map((point) => point.x * Math.cos(angle) + point.y * Math.sin(angle));
    const left = project(first); const right = project(second);
    return Math.min(Math.max(...left), Math.max(...right)) - Math.max(Math.min(...left), Math.min(...right)) > margin;
  });
}

const isWholeCellOf = (cell: CellRecord | undefined, typeId: string) =>
  Boolean(cell && cell.regions.length === 1 && cell.regions[0]!.typeId === typeId && isFullRegion(cell.regions[0]!));

/**
 * The free place against an omed that is nearest to `point` (board units), or
 * undefined when no omed is close enough. A lechi may take an empty or a parutz
 * cell, never a standing one or another lechi.
 */
export function findLechiPlacement(point: Pt, cells: ReadonlyMap<string, CellRecord>, analysis: DiagonalAnalysis): LechiPlacement | undefined {
  const near = [...cells.values()].filter((cell) => Math.hypot(cell.x + 0.5 - point.x, cell.y + 0.5 - point.y) < 5);
  const pieces = analysis.visible.filter((piece) => Math.hypot(piece.x - point.x, piece.y - point.y) < 6 + pieceLength(piece));
  const solidCells = near.filter((cell) => !isWholeCellOf(cell, "open"));
  const solidPieces = pieces.filter((piece) => piece.typeId !== "open");
  const isFree = (square: OverlayCell) => !solidPieces.some((piece) => piecesOverlap(square, piece))
    && !solidCells.some((cell) => piecesOverlap(square, gridSquare(cell.x, cell.y)));

  let best: LechiPlacement | undefined;
  let bestDistance = LECHI_SNAP_DISTANCE;
  const offer = (square: OverlayCell, placement: LechiPlacement) => {
    const distance = Math.hypot(square.x - point.x, square.y - point.y);
    if (distance < bestDistance && isFree(square)) { best = placement; bestDistance = distance; }
  };

  for (const wall of near) {
    if (!isWholeCellOf(wall, "built")) continue;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const x = wall.x + dx; const y = wall.y + dy;
      offer(gridSquare(x, y), { kind: "cell", x, y });
    }
  }

  const round = (value: number) => Math.round(value * 1e6) / 1e6;
  for (const wall of pieces) {
    if (wall.typeId !== "built") continue;
    const cosine = Math.cos(wall.angle); const sine = Math.sin(wall.angle);
    const half = pieceLength(wall) / 2;
    const at = (along: number, across: number) => {
      const x = round(wall.x + along * cosine - across * sine); const y = round(wall.y + along * sine + across * cosine);
      offer({ id: "", x, y, angle: wall.angle, typeId: LECHI }, { kind: "piece", x, y, angle: wall.angle });
    };
    // Beside the wall it slides with the pointer; at an end it continues the line.
    const along = Math.max(-half, Math.min(half, (point.x - wall.x) * cosine + (point.y - wall.y) * sine));
    at(along, 1); at(along, -1); at(half + 0.5, 0); at(-half - 0.5, 0);
  }
  return best;
}
