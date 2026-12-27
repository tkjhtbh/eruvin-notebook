import { LECHI, LECHI_THICKNESS } from "./cellTypes";
import { pieceCorners, pieceLength, type DiagonalAnalysis, type Pt } from "./diagonals";
import { isFullRegion } from "./geometry";
import type { CellRecord, OverlayCell } from "./model";

/**
 * Lechi (D-163, D-165): a strip one cell long and a third of a cell thick that
 * always stands against a standing wall (omed) and runs parallel to it. Beside
 * the wall it lies flush on its face; past the end of the wall it continues its
 * middle line. It is stored as a piece in the overlay layer, at any angle.
 */

export const LECHI_COLOR = "#a8672f";
/** How far (in cells) the pointer may be from a place for the lechi to jump there. */
export const LECHI_SNAP_DISTANCE = 1.5;
/** Squares that only touch are not overlapping; this much sinking into each other is. */
const OVERLAP = 0.08;
/** Distance from a wall's middle line to the middle line of a lechi lying on its face. */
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

/** True when two squares share (part of) a side; meeting at a single corner does not count. */
function sharesSide(a: OverlayCell, b: OverlayCell): boolean {
  if (!piecesOverlap(a, b, -OVERLAP)) return false;
  const corners = [pieceCorners(a), pieceCorners(b)];
  return [a.angle, a.angle + Math.PI / 2].some((angle) => {
    const [first, second] = corners.map((points) => points.map((point) => point.x * Math.cos(angle) + point.y * Math.sin(angle)));
    return Math.min(Math.max(...first!), Math.max(...second!)) - Math.max(Math.min(...first!), Math.min(...second!)) > 0.2;
  });
}

/** Every lechi with no standing wall beside it, or with a wall built over it, is removed (D-164). */
export function orphanLechis(cells: ReadonlyMap<string, CellRecord>, overlays: readonly OverlayCell[]): { cellKeys: string[]; overlayIds: Set<string> } {
  const standing = [...cells.values()].filter((cell) => cell.regions.some((region) => region.typeId === "built")).map((cell) => gridSquare(cell.x, cell.y));
  const walls = [...standing, ...overlays.filter((piece) => piece.typeId === "built")];
  const supported = (lechi: OverlayCell) => walls.some((wall) => sharesSide(lechi, wall)) && !walls.some((wall) => piecesOverlap(lechi, wall));
  return {
    // Whole-cell lechis from before D-165 are converted by `upgradeLechiCells`; one with no wall goes.
    cellKeys: [...cells].filter(([, cell]) => isWholeCellOf(cell, LECHI) && !walls.some((wall) => sharesSide(gridSquare(cell.x, cell.y), wall))).map(([key]) => key),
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

  const builtAt = (x: number, y: number) => isWholeCellOf(cells.get(`${x},${y}`), "built");
  for (const wall of near) {
    if (!isWholeCellOf(wall, "built")) continue;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const angle = dx !== 0 ? 0 : Math.PI / 2;
      // The wall runs on in this direction, so here is its end: the lechi continues it. Otherwise it lies on the face.
      if (builtAt(wall.x - dx, wall.y - dy)) offer(wall.x + 0.5 + dx, wall.y + 0.5 + dy, angle);
      else offer(wall.x + 0.5 + dx * FLUSH, wall.y + 0.5 + dy * FLUSH, angle === 0 ? Math.PI / 2 : 0);
    }
  }

  for (const wall of pieces) {
    if (wall.typeId !== "built") continue;
    const cosine = Math.cos(wall.angle); const sine = Math.sin(wall.angle);
    const half = pieceLength(wall) / 2;
    const at = (along: number, across: number) => offer(wall.x + along * cosine - across * sine, wall.y + along * sine + across * cosine, wall.angle);
    // Beside the wall it slides with the pointer; at an end it continues the line.
    const along = Math.max(-half, Math.min(half, (point.x - wall.x) * cosine + (point.y - wall.y) * sine));
    at(along, FLUSH); at(along, -FLUSH); at(half + 0.5, 0); at(-half - 0.5, 0);
  }
  return best;
}

/** Lechis saved as whole cells (before D-165) become thin strips against their wall. */
export function upgradeLechiCells(cells: ReadonlyMap<string, CellRecord>, analysis: DiagonalAnalysis, newId: () => string): { cellKeys: string[]; pieces: OverlayCell[] } {
  const old = [...cells].filter(([, cell]) => isWholeCellOf(cell, LECHI));
  const others = new Map([...cells].filter(([, cell]) => !isWholeCellOf(cell, LECHI)));
  const pieces: OverlayCell[] = [];
  for (const [, cell] of old) {
    const place = findLechiPlacement({ x: cell.x + 0.5, y: cell.y + 0.5 }, others, analysis);
    if (place) pieces.push({ id: newId(), ...place, typeId: LECHI });
  }
  return { cellKeys: old.map(([key]) => key), pieces };
}
