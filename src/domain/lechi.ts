import { LECHI, LECHI_THICKNESS } from "./cellTypes";
import { pieceCorners, pieceLength, type DiagonalAnalysis, type Pt } from "./diagonals";
import { isFullRegion } from "./geometry";
import type { CellRecord, OverlayCell } from "./model";

/**
 * Lechi (D-163, D-165, D-167): a strip one cell long and a third of a cell thick.
 * Its long side always lies on a face of a standing wall (omed), so it thickens
 * the wall, or continues it past its end at the wall's full width. It never
 * stands out on its narrow end. It is stored as a piece in the overlay layer.
 */

export const LECHI_COLOR = "#a8672f";
/** How far (in cells) the pointer may be from a place for the lechi to jump there. */
export const LECHI_SNAP_DISTANCE = 1.5;
/** Squares that only touch are not overlapping; this much sinking into each other is. */
const OVERLAP = 0.08;
/** How far a lechi's middle is from the face it lies on, plus half a cell of wall. */
const FLUSH = 0.5 + LECHI_THICKNESS / 2;

export interface LechiPlacement { x: number; y: number; angle: number }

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

/** How much of two shapes lines up along `angle`. */
function sharedLength(a: OverlayCell, b: OverlayCell, angle: number): number {
  const [first, second] = [a, b].map((shape) => pieceCorners(shape).map((point) => point.x * Math.cos(angle) + point.y * Math.sin(angle)));
  return Math.min(Math.max(...first!), Math.max(...second!)) - Math.max(Math.min(...first!), Math.min(...second!));
}

/** True when the lechi's long side lies on the wall; a narrow end or a single corner does not count. */
function liesOn(lechi: OverlayCell, wall: OverlayCell): boolean {
  return piecesOverlap(lechi, wall, -OVERLAP) && sharedLength(lechi, wall, lechi.angle) > 0.35;
}

/** True when the lechi only stands on its narrow end against the wall (placed before D-167). */
function standsOn(lechi: OverlayCell, wall: OverlayCell): boolean {
  return piecesOverlap(lechi, wall, -OVERLAP) && sharedLength(lechi, wall, lechi.angle + Math.PI / 2) > 0.2 && !liesOn(lechi, wall);
}

const standingWalls = (cells: ReadonlyMap<string, CellRecord>, overlays: readonly OverlayCell[]): OverlayCell[] => [
  ...[...cells.values()].filter((cell) => cell.regions.some((region) => region.typeId === "built")).map((cell) => gridSquare(cell.x, cell.y)),
  ...overlays.filter((piece) => piece.typeId === "built"),
];

/** Every lechi with no standing wall beside it, or with a wall built over it, is removed (D-164). */
export function orphanLechis(cells: ReadonlyMap<string, CellRecord>, overlays: readonly OverlayCell[]): { cellKeys: string[]; overlayIds: Set<string> } {
  const walls = standingWalls(cells, overlays);
  const supported = (lechi: OverlayCell) => walls.some((wall) => liesOn(lechi, wall)) && !walls.some((wall) => piecesOverlap(lechi, wall));
  return {
    // Whole-cell lechis from before D-165 are converted by `upgradeLechiCells`; one with no wall goes.
    cellKeys: [...cells].filter(([, cell]) => isWholeCellOf(cell, LECHI) && ![0, Math.PI / 2].some((angle) => walls.some((wall) => liesOn({ ...gridSquare(cell.x, cell.y), angle }, wall)))).map(([key]) => key),
    overlayIds: new Set(overlays.filter((piece) => piece.typeId === LECHI && !supported(piece)).map((piece) => piece.id)),
  };
}

/**
 * The free place against an omed that is nearest to `point` (board units), or
 * undefined when no omed is close enough. A lechi never overlaps a standing
 * wall, a beam, a tzurat hapetach or another lechi; a parutz cell may lie under it.
 */
export function findLechiPlacement(point: Pt, cells: ReadonlyMap<string, CellRecord>, analysis: DiagonalAnalysis): LechiPlacement | undefined {
  const near = [...cells.values()].filter((cell) => Math.hypot(cell.x + 0.5 - point.x, cell.y + 0.5 - point.y) < 5);
  const pieces = analysis.visible.filter((piece) => Math.hypot(piece.x - point.x, piece.y - point.y) < 6 + pieceLength(piece));
  const solidCells = near.filter((cell) => !isWholeCellOf(cell, "open"));
  const solidPieces = pieces.filter((piece) => piece.typeId !== "open");
  const isFree = (strip: OverlayCell) => !solidPieces.some((piece) => piecesOverlap(strip, piece))
    && !solidCells.some((cell) => piecesOverlap(strip, gridSquare(cell.x, cell.y)));
  const round = (value: number) => Math.round(value * 1e6) / 1e6;

  let best: LechiPlacement | undefined;
  let bestDistance = LECHI_SNAP_DISTANCE;
  const offer = (x: number, y: number, angle: number) => {
    const strip: OverlayCell = { id: "", x: round(x), y: round(y), angle, typeId: LECHI };
    const distance = Math.hypot(strip.x - point.x, strip.y - point.y);
    if (distance < bestDistance && isFree(strip)) { best = { x: strip.x, y: strip.y, angle }; bestDistance = distance; }
  };

  for (const wall of near) {
    if (!isWholeCellOf(wall, "built")) continue;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      offer(wall.x + 0.5 + dx * FLUSH, wall.y + 0.5 + dy * FLUSH, dx !== 0 ? Math.PI / 2 : 0);
    }
  }

  for (const wall of pieces) {
    if (wall.typeId !== "built") continue;
    const cosine = Math.cos(wall.angle); const sine = Math.sin(wall.angle);
    const half = pieceLength(wall) / 2;
    const at = (along: number, across: number, turn = 0) => offer(wall.x + along * cosine - across * sine, wall.y + along * sine + across * cosine, wall.angle + turn);
    // Beside the wall it slides with the pointer; past an end it lies across, on the end face.
    const along = Math.max(-half, Math.min(half, (point.x - wall.x) * cosine + (point.y - wall.y) * sine));
    at(along, FLUSH); at(along, -FLUSH); at(half + LECHI_THICKNESS / 2, 0, Math.PI / 2); at(-half - LECHI_THICKNESS / 2, 0, Math.PI / 2);
  }
  return best;
}

/** Older lechis (a whole cell, or standing on the narrow end) are laid on their wall. `pieceIds` are replaced. */
export function upgradeLechis(cells: ReadonlyMap<string, CellRecord>, analysis: DiagonalAnalysis, newId: () => string): { cellKeys: string[]; pieceIds: Set<string>; pieces: OverlayCell[] } {
  const old = [...cells].filter(([, cell]) => isWholeCellOf(cell, LECHI));
  const others = new Map([...cells].filter(([, cell]) => !isWholeCellOf(cell, LECHI)));
  const walls = standingWalls(others, analysis.visible);
  const standing = analysis.visible.filter((piece) => piece.typeId === LECHI
    && walls.some((wall) => standsOn(piece, wall)) && !walls.some((wall) => liesOn(piece, wall)));
  const pieceIds = new Set(standing.map((piece) => piece.id));
  const rest = { ...analysis, visible: analysis.visible.filter((piece) => !pieceIds.has(piece.id)) };
  const pieces: OverlayCell[] = [];
  const lay = (point: Pt, id: string) => {
    const place = findLechiPlacement(point, others, { ...rest, visible: [...rest.visible, ...pieces] });
    if (place) pieces.push({ id, ...place, typeId: LECHI });
  };
  for (const [, cell] of old) lay({ x: cell.x + 0.5, y: cell.y + 0.5 }, newId());
  for (const piece of standing) lay(piece, piece.id);
  return { cellKeys: old.map(([key]) => key), pieceIds, pieces };
}
