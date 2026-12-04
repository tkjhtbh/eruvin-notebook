import { componentIndexByCell } from "./dimensionLabels";
import { analyzeDiagonals } from "./diagonals";
import type { CanvasText, CellRecord, DiagramExplanation, DiagramGeometry, DiagramPart, OverlayCell } from "./model";
import { strokesTouchingCells, type FreeStroke } from "./freeStrokes";

/**
 * Multi-drawing cards (D-094/D-095): pure helpers. A board may hold several
 * separate drawings; each is stored as its own ordinary card ("part") and a
 * multi-drawing card keeps the list of parts with their place on the board.
 * No window/document here, so everything is unit-testable.
 */

export interface BoardLayers {
  cells: CellRecord[];
  overlayCells: OverlayCell[];
  annotations: CanvasText[];
  /** Free strokes on the board (D-104). A stroke belongs to every drawing whose cells it touches. */
  strokes?: FreeStroke[];
}

export interface BoardDrawing extends BoardLayers {
  /** Keys ("x,y") of the drawing's own grid cells. */
  cellKeys: Set<string>;
  /** Board point that becomes the stored geometry's origin (see `drawingOrigin`). */
  origin: { x: number; y: number };
}

export interface PlacedPart {
  explanationId: string;
  x: number;
  y: number;
  geometry: DiagramGeometry;
}

interface Box { minX: number; minY: number; maxX: number; maxY: number }

const round6 = (value: number) => Number(value.toFixed(6));

export function isMultiCard(explanation: Pick<DiagramExplanation, "kind"> | undefined): boolean {
  return explanation?.kind === "multi";
}

/**
 * The point that saving normalizes to (0,0): the smallest x and y over cells
 * (and their far corners), diagonal cells and texts. Mirrors
 * `normalizeDiagramData` in the library storage, so a stored geometry placed
 * back at its origin lands exactly where it was drawn.
 */
export function drawingOrigin(layers: BoardLayers): { x: number; y: number } | undefined {
  const xs = [...layers.cells.map((cell) => cell.x), ...layers.overlayCells.map((item) => item.x), ...layers.annotations.map((item) => item.x)];
  const ys = [...layers.cells.map((cell) => cell.y), ...layers.overlayCells.map((item) => item.y), ...layers.annotations.map((item) => item.y)];
  if (!xs.length) return undefined;
  return { x: Math.floor(Math.min(...xs)), y: Math.floor(Math.min(...ys)) };
}

/**
 * Splits a board into separate drawings: every orthogonally connected group of
 * cells is one drawing. A diagonal cell or a text belongs to the smallest
 * drawing whose outline, widened by one cell, contains it (the floating-note
 * rule, D-093); otherwise to the nearest drawing. A board with diagonals or
 * texts but no cells is one drawing. Drawings are ordered top to bottom, then
 * right to left (Hebrew reading order).
 */
export function splitBoardIntoDrawings(layers: BoardLayers): BoardDrawing[] {
  const byIndex = componentIndexByCell(layers.cells);
  const groups = new Map<number, CellRecord[]>();
  for (const cell of layers.cells) {
    const index = byIndex.get(`${cell.x},${cell.y}`);
    if (index === undefined) continue;
    const list = groups.get(index) ?? [];
    list.push(cell);
    groups.set(index, list);
  }
  if (groups.size === 0) {
    if (!layers.overlayCells.length && !layers.annotations.length) return [];
    return [finishDrawing({ cells: [], overlayCells: [...layers.overlayCells], annotations: [...layers.annotations] })];
  }
  const drawings = [...groups.values()].map((cells) => ({ cells, overlayCells: [] as OverlayCell[], annotations: [] as CanvasText[], box: cellBox(cells) }));
  const owner = (x: number, y: number) => {
    let best: { drawing: typeof drawings[number]; area: number } | undefined;
    for (const drawing of drawings) {
      const { box } = drawing;
      if (x < box.minX - 1 || x > box.maxX + 1 || y < box.minY - 1 || y > box.maxY + 1) continue;
      const area = (box.maxX - box.minX) * (box.maxY - box.minY);
      if (!best || area < best.area) best = { drawing, area };
    }
    if (best) return best.drawing;
    let nearest = drawings[0]!;
    let distance = Number.POSITIVE_INFINITY;
    for (const drawing of drawings) {
      const dx = Math.max(drawing.box.minX - x, 0, x - drawing.box.maxX);
      const dy = Math.max(drawing.box.minY - y, 0, y - drawing.box.maxY);
      const next = dx * dx + dy * dy;
      if (next < distance) { distance = next; nearest = drawing; }
    }
    return nearest;
  };
  // A diagonal goes whole to one drawing: the one whose wall it meets, otherwise the one around its middle (D-126).
  const diagonals = analyzeDiagonals(layers.cells, layers.overlayCells);
  for (const stroke of diagonals.strokes) {
    const joint = diagonals.joints.find((item) => item.cellKey && item.arms.some((arm) => arm.strokeId === stroke.id));
    const anchor = joint?.cellKey ? (() => { const [x, y] = joint.cellKey!.split(",").map(Number); return { x: x!, y: y! }; })() : (() => {
      const first = stroke.pieces[0]!; const last = stroke.pieces.at(-1)!;
      return { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
    })();
    owner(anchor.x, anchor.y).overlayCells.push(...stroke.pieces);
  }
  for (const item of layers.annotations) owner(item.x, item.y).annotations.push(item);
  return drawings
    .sort((left, right) => left.box.minY - right.box.minY || right.box.maxX - left.box.maxX)
    .map(({ cells, overlayCells, annotations }) => finishDrawing({
      cells, overlayCells, annotations,
      strokes: strokesTouchingCells(layers.strokes ?? [], new Set(cells.map((cell) => `${cell.x},${cell.y}`))),
    }));
}

function finishDrawing(layers: BoardLayers): BoardDrawing {
  return { ...layers, cellKeys: new Set(layers.cells.map((cell) => `${cell.x},${cell.y}`)), origin: drawingOrigin(layers) ?? { x: 0, y: 0 } };
}

function cellBox(cells: CellRecord[]): Box {
  const box = { minX: Number.POSITIVE_INFINITY, minY: Number.POSITIVE_INFINITY, maxX: Number.NEGATIVE_INFINITY, maxY: Number.NEGATIVE_INFINITY };
  for (const cell of cells) {
    box.minX = Math.min(box.minX, cell.x); box.minY = Math.min(box.minY, cell.y);
    box.maxX = Math.max(box.maxX, cell.x + 1); box.maxY = Math.max(box.maxY, cell.y + 1);
  }
  return box;
}

/** Places a stored geometry on the board so that its origin is at (x, y). */
export function placeGeometry(geometry: DiagramGeometry, x: number, y: number, idPrefix = ""): BoardLayers {
  const id = (value: string) => !idPrefix || value.startsWith(idPrefix) ? value : `${idPrefix}${value}`;
  return {
    cells: geometry.cells.map((cell) => ({ ...cell, x: Math.round(cell.x + x), y: Math.round(cell.y + y) })),
    overlayCells: (geometry.overlayCells ?? []).map((item) => ({ ...item, id: id(item.id), x: round6(item.x + x), y: round6(item.y + y) })),
    annotations: (geometry.annotations ?? []).map((item) => ({ ...item, id: id(item.id), x: round6(item.x + x), y: round6(item.y + y) })),
    strokes: (geometry.strokes ?? []).map((stroke) => ({ ...stroke, id: id(stroke.id), points: stroke.points.map((point) => ({ x: round6(point.x + x), y: round6(point.y + y) })) })),
  };
}

export interface ComposedBoard extends BoardLayers {
  /** Cell key → explanation id of the part that drew it. */
  cellOwner: Map<string, string>;
}

/**
 * Puts all parts on one board. Overlay and text ids are prefixed with the
 * part's id so two parts that share a geometry never clash.
 */
export function composeParts(parts: readonly PlacedPart[]): ComposedBoard {
  const result: ComposedBoard = { cells: [], overlayCells: [], annotations: [], strokes: [], cellOwner: new Map() };
  for (const part of parts) {
    const placed = placeGeometry(part.geometry, part.x, part.y, `${part.explanationId}:`);
    for (const cell of placed.cells) {
      const key = `${cell.x},${cell.y}`;
      if (result.cellOwner.has(key)) continue; // collisions are resolved before composing; never double a cell
      result.cellOwner.set(key, part.explanationId);
      result.cells.push(cell);
    }
    result.overlayCells.push(...placed.overlayCells);
    result.annotations.push(...placed.annotations);
    result.strokes?.push(...(placed.strokes ?? []));
  }
  return result;
}

/**
 * Keeps parts from touching: a part whose cells would sit on, or right next
 * to, another part's cells (so the two would join into one drawing) is moved
 * to the left side of everything placed before it, with an empty gap. The
 * first part never moves. Returns new positions and the ids that moved.
 */
export function resolvePartCollisions(parts: readonly PlacedPart[]): { positions: Array<{ x: number; y: number }>; moved: string[] } {
  const blocked = new Set<string>();
  const positions: Array<{ x: number; y: number }> = [];
  const moved: string[] = [];
  let leftmost = Number.POSITIVE_INFINITY;
  for (const part of parts) {
    let { x, y } = part;
    let cells = placeGeometry(part.geometry, x, y).cells;
    if (cells.some((cell) => blocked.has(`${cell.x},${cell.y}`))) {
      const width = cells.length ? Math.max(...part.geometry.cells.map((cell) => cell.x + 1)) : 0;
      x = Math.floor(leftmost) - 2 - width;
      cells = placeGeometry(part.geometry, x, y).cells;
      moved.push(part.explanationId);
    }
    positions.push({ x, y });
    for (const cell of cells) {
      leftmost = Math.min(leftmost, cell.x);
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) blocked.add(`${cell.x + dx},${cell.y + dy}`);
    }
  }
  return { positions, moved };
}

/**
 * Pairs every drawing now on the board with the part it came from, by the
 * largest number of shared cells. Each part is used at most once; a drawing
 * that shares no cell with any part gets `undefined` (a new part).
 */
export function matchDrawingsToParts(drawings: readonly BoardDrawing[], parts: readonly PlacedPart[]): Array<string | undefined> {
  const placedKeys = parts.map((part) => new Set(placeGeometry(part.geometry, part.x, part.y).cells.map((cell) => `${cell.x},${cell.y}`)));
  const pairs: Array<{ drawing: number; part: number; overlap: number }> = [];
  drawings.forEach((drawing, drawingIndex) => {
    placedKeys.forEach((keys, partIndex) => {
      let overlap = 0;
      for (const key of drawing.cellKeys) if (keys.has(key)) overlap++;
      if (overlap > 0) pairs.push({ drawing: drawingIndex, part: partIndex, overlap });
    });
  });
  pairs.sort((left, right) => right.overlap - left.overlap || left.part - right.part || left.drawing - right.drawing);
  const result: Array<string | undefined> = drawings.map(() => undefined);
  const usedParts = new Set<number>();
  for (const pair of pairs) {
    if (result[pair.drawing] !== undefined || usedParts.has(pair.part)) continue;
    result[pair.drawing] = parts[pair.part]!.explanationId;
    usedParts.add(pair.part);
  }
  return result;
}

/** Width and height of a stored geometry, in cells (texts and diagonals included roughly). */
export function geometrySize(geometry: DiagramGeometry): { width: number; height: number } {
  const xs = [...geometry.cells.map((cell) => cell.x + 1), ...(geometry.overlayCells ?? []).map((item) => item.x + 1), ...(geometry.annotations ?? []).map((item) => item.x + 1)];
  const ys = [...geometry.cells.map((cell) => cell.y + 1), ...(geometry.overlayCells ?? []).map((item) => item.y + 1), ...(geometry.annotations ?? []).map((item) => item.y + 1)];
  return { width: xs.length ? Math.ceil(Math.max(...xs)) : 1, height: ys.length ? Math.ceil(Math.max(...ys)) : 1 };
}

/** Lays drawings side by side, right to left (Hebrew order), tops aligned, with a 3-cell gap. */
export function layoutSideBySide(geometries: readonly DiagramGeometry[], gap = 3): Array<{ x: number; y: number }> {
  let right = 0;
  return geometries.map((geometry) => {
    const { width } = geometrySize(geometry);
    const x = right - width;
    right = x - gap;
    return { x, y: 0 };
  });
}

/**
 * The parts a merge creates: a chosen multi-drawing card contributes its own
 * parts (keeping their layout relative to each other is not needed; all are
 * laid out again side by side), an ordinary card becomes a part itself.
 * Duplicates are dropped; order follows the selection.
 */
export function planMerge(selected: readonly DiagramExplanation[], explanations: readonly DiagramExplanation[], geometries: readonly DiagramGeometry[]): DiagramPart[] {
  const byId = new Map(explanations.map((item) => [item.id, item]));
  const geometryById = new Map(geometries.map((item) => [item.id, item]));
  const ids: string[] = [];
  for (const card of selected) {
    const add = isMultiCard(card) ? (card.parts ?? []).map((part) => part.explanationId) : [card.id];
    for (const id of add) if (!ids.includes(id) && byId.has(id) && !isMultiCard(byId.get(id))) ids.push(id);
  }
  const partGeometries = ids.map((id) => geometryById.get(byId.get(id)!.geometryId)).filter((item): item is DiagramGeometry => Boolean(item));
  if (partGeometries.length !== ids.length) throw new Error("אחד הציורים שנבחרו חסר בספריה.");
  const positions = layoutSideBySide(partGeometries);
  return ids.map((explanationId, index) => ({ explanationId, ...positions[index]! }));
}

/** The multi-drawing cards a card is a part of. */
export function containersOf(explanationId: string, explanations: readonly DiagramExplanation[]): DiagramExplanation[] {
  return explanations.filter((item) => isMultiCard(item) && item.parts?.some((part) => part.explanationId === explanationId));
}

/** Automatic name for a drawing saved without its own name. */
export function automaticPartTitle(containerTitle: string, index: number): string {
  return `${containerTitle.trim() || "ציור ללא שם"} — ציור ${index + 1}`;
}
