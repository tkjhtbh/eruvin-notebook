import { componentIndexByCell } from "./dimensionLabels";
import type { CanvasText, CellRecord, DiagramExplanation, DiagramGeometry, DiagramPart, OverlayCell } from "./model";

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
}

export interface BoardDrawing extends BoardLayers {
  /** Keys ("x,y") of the drawing's own grid cells. */
  cellKeys: Set<string>;
  /** Its cells and diagonal cells, for recognising the drawing again. */
  contentKeys: Set<string>;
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
  return { x: Math.min(...xs), y: Math.min(...ys) };
}

/**
 * Splits a board into separate drawings: every orthogonally connected group of
 * cells is one drawing. Diagonal cells move as whole strokes (`strokeId`): a
 * stroke belongs to the drawing most of its cells are on or next to (the
 * smallest drawing whose outline, widened by one cell, contains the cell, the
 * floating-note rule of D-093). A stroke that is near no cell drawing is a
 * drawing of its own, together with strokes that touch it (D-101). A text
 * belongs to the drawing it is on or next to, otherwise to the nearest one.
 * Drawings are ordered top to bottom, then right to left (Hebrew reading order).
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
  type Draft = { cells: CellRecord[]; overlayCells: OverlayCell[]; annotations: CanvasText[]; box: Box };
  const drawings: Draft[] = [...groups.values()].map((cells) => ({ cells, overlayCells: [], annotations: [], box: cellBox(cells) }));
  const containing = (x: number, y: number): Draft | undefined => {
    let best: { drawing: Draft; area: number } | undefined;
    for (const drawing of drawings) {
      const { box } = drawing;
      if (x < box.minX - 1 || x > box.maxX + 1 || y < box.minY - 1 || y > box.maxY + 1) continue;
      const area = (box.maxX - box.minX) * (box.maxY - box.minY);
      if (!best || area < best.area) best = { drawing, area };
    }
    return best?.drawing;
  };
  const nearest = (x: number, y: number): Draft | undefined => {
    let found: Draft | undefined;
    let distance = Number.POSITIVE_INFINITY;
    for (const drawing of drawings) {
      const dx = Math.max(drawing.box.minX - x, 0, x - drawing.box.maxX);
      const dy = Math.max(drawing.box.minY - y, 0, y - drawing.box.maxY);
      const next = dx * dx + dy * dy;
      if (next < distance) { distance = next; found = drawing; }
    }
    return found;
  };
  // Diagonal strokes, kept whole. Cells saved before strokes existed are strokes of their own.
  const strokes = new Map<string, OverlayCell[]>();
  for (const item of layers.overlayCells) {
    const key = item.strokeId ? `stroke:${item.strokeId}` : `cell:${item.id}`;
    strokes.set(key, [...(strokes.get(key) ?? []), item]);
  }
  const freeStrokes: OverlayCell[][] = [];
  for (const stroke of strokes.values()) {
    const votes = new Map<Draft, number>();
    for (const item of stroke) {
      const owner = containing(item.x, item.y);
      if (owner) votes.set(owner, (votes.get(owner) ?? 0) + 1);
    }
    const owner = [...votes.entries()].sort((left, right) => right[1] - left[1])[0]?.[0];
    if (owner) owner.overlayCells.push(...stroke);
    else freeStrokes.push(stroke);
  }
  // Free strokes that touch each other (cells closer than 1.5) form one drawing.
  const parent = freeStrokes.map((_, index) => index);
  const find = (index: number): number => parent[index] === index ? index : (parent[index] = find(parent[index]!));
  for (let i = 0; i < freeStrokes.length; i++) for (let j = i + 1; j < freeStrokes.length; j++) {
    if (freeStrokes[i]!.some((a) => freeStrokes[j]!.some((b) => Math.hypot(a.x - b.x, a.y - b.y) <= 1.5))) parent[find(i)] = find(j);
  }
  const freeGroups = new Map<number, OverlayCell[]>();
  freeStrokes.forEach((stroke, index) => freeGroups.set(find(index), [...(freeGroups.get(find(index)) ?? []), ...stroke]));
  for (const overlayCells of freeGroups.values()) {
    drawings.push({ cells: [], overlayCells, annotations: [], box: {
      minX: Math.min(...overlayCells.map((item) => item.x)) - 0.5, minY: Math.min(...overlayCells.map((item) => item.y)) - 0.5,
      maxX: Math.max(...overlayCells.map((item) => item.x)) + 0.5, maxY: Math.max(...overlayCells.map((item) => item.y)) + 0.5,
    } });
  }
  if (!drawings.length) {
    if (!layers.annotations.length) return [];
    return [finishDrawing({ cells: [], overlayCells: [], annotations: [...layers.annotations] })];
  }
  for (const item of layers.annotations) (containing(item.x, item.y) ?? nearest(item.x, item.y))!.annotations.push(item);
  return drawings
    .sort((left, right) => left.box.minY - right.box.minY || right.box.maxX - left.box.maxX)
    .map(({ cells, overlayCells, annotations }) => finishDrawing({ cells, overlayCells, annotations }));
}

function finishDrawing(layers: BoardLayers): BoardDrawing {
  return { ...layers, cellKeys: new Set(layers.cells.map((cell) => `${cell.x},${cell.y}`)), contentKeys: contentKeys(layers), origin: drawingOrigin(layers) ?? { x: 0, y: 0 } };
}

/** Board positions a drawing occupies: its cells and (in half cells) its diagonal cells. Used to recognise a drawing again. */
function contentKeys(layers: Pick<BoardLayers, "cells" | "overlayCells">): Set<string> {
  return new Set([
    ...layers.cells.map((cell) => `${cell.x},${cell.y}`),
    ...layers.overlayCells.map((item) => `d${Math.round(item.x * 2)},${Math.round(item.y * 2)}`),
  ]);
}

/** The places a stored part covers on its board, to compare with the drawings there (D-102). */
export function partContentKeys(part: PlacedPart): Set<string> {
  return contentKeys(placeGeometry(part.geometry, part.x, part.y));
}

/** The shape of a drawing wherever it stands: what it holds, relative to its own origin. */
function shapeSignature(layers: Pick<BoardLayers, "cells" | "overlayCells">, origin: { x: number; y: number }): string {
  const cells = layers.cells.map((cell) => [Math.round(cell.x - origin.x), Math.round(cell.y - origin.y), cell.regions.map((region) => region.typeId).join("+")].join(":")).sort();
  const overlays = layers.overlayCells.map((item) => [round6(item.x - origin.x), round6(item.y - origin.y), round6(item.angle), item.typeId].join(":")).sort();
  return JSON.stringify([cells, overlays]);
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
  const result: ComposedBoard = { cells: [], overlayCells: [], annotations: [], cellOwner: new Map() };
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
  }
  return result;
}

/** A part whose drawing changed: its drawing before, and how far its origin moved (cells added on the left or top). */
export interface PartChange {
  explanationId: string;
  oldGeometry: DiagramGeometry;
  shift: { x: number; y: number };
}

/** The outline of what is drawn: cells, diagonal cells and texts (as points). */
function layersBox(layers: BoardLayers): Box | undefined {
  const xs: number[] = []; const ys: number[] = [];
  for (const cell of layers.cells) { xs.push(cell.x, cell.x + 1); ys.push(cell.y, cell.y + 1); }
  for (const item of layers.overlayCells) { xs.push(item.x - 0.5, item.x + 0.5); ys.push(item.y - 0.5, item.y + 0.5); }
  for (const item of layers.annotations) { xs.push(item.x); ys.push(item.y); }
  if (!xs.length) return undefined;
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/**
 * Keeps the layout of a multi-drawing card as it was drawn when one of its
 * drawings grows or shrinks (D-103): the drawing stays where its unchanged
 * cells were, and every drawing that lies wholly to one side of it moves by
 * as much as it grew on that side, so the gaps between drawings stay the same.
 * `parts` already holds the changed part's new geometry, at its old place.
 */
export function keepGaps(parts: readonly PlacedPart[], change: PartChange): PlacedPart[] {
  const index = parts.findIndex((part) => part.explanationId === change.explanationId);
  if (index < 0) return [...parts];
  const part = parts[index]!;
  const x = part.x + change.shift.x; const y = part.y + change.shift.y;
  const before = layersBox(placeGeometry(change.oldGeometry, part.x, part.y));
  const after = layersBox(placeGeometry(part.geometry, x, y));
  if (!before || !after) return parts.map((item, i) => (i === index ? { ...item, x, y } : item));
  const grew = {
    left: Math.round(before.minX - after.minX), right: Math.round(after.maxX - before.maxX),
    up: Math.round(before.minY - after.minY), down: Math.round(after.maxY - before.maxY),
  };
  return parts.map((other, i) => {
    if (i === index) return { ...other, x, y };
    const box = layersBox(placeGeometry(other.geometry, other.x, other.y));
    if (!box) return other;
    const dx = box.minX >= before.maxX ? grew.right : box.maxX <= before.minX ? -grew.left : 0;
    const dy = box.minY >= before.maxY ? grew.down : box.maxY <= before.minY ? -grew.up : 0;
    return dx || dy ? { ...other, x: other.x + dx, y: other.y + dy } : other;
  });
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
 * Recognises which part every drawing on the board came from (D-101):
 * 1. by shared cells (and diagonal cells): a drawing goes to the part most
 *    similar to it (shared places out of all places of both). Several drawings
 *    may go to the same part, so a drawing that was cut in two stays one card;
 * 2. a drawing that shares nothing with any part but has exactly the shape of
 *    a part that got no drawing is that part, moved (arrows, cut and paste).
 *    Only the first `shapeCandidates` parts are compared by shape.
 * Anything else is a new drawing (`undefined`).
 */
export function matchDrawingsToParts(drawings: readonly BoardDrawing[], parts: readonly PlacedPart[], options: { shapeCandidates?: number } = {}): Array<string | undefined> {
  const placed = parts.map((part) => {
    const layers = placeGeometry(part.geometry, part.x, part.y);
    return { keys: contentKeys(layers), shape: shapeSignature(layers, { x: part.x, y: part.y }) };
  });
  // Similarity = shared places / all places of both (so a small drawing is not swallowed by a big part that happens to cover it).
  const result: Array<string | undefined> = drawings.map((drawing) => {
    let best: { index: number; score: number } | undefined;
    placed.forEach(({ keys }, index) => {
      let overlap = 0;
      for (const key of drawing.contentKeys) if (keys.has(key)) overlap++;
      const score = overlap / (drawing.contentKeys.size + keys.size - overlap);
      if (overlap > 0 && (!best || score > best.score)) best = { index, score };
    });
    return best ? parts[best.index]!.explanationId : undefined;
  });
  const shapeCandidates = options.shapeCandidates ?? parts.length;
  const used = new Set(result.filter(Boolean));
  drawings.forEach((drawing, index) => {
    if (result[index]) return;
    const shape = shapeSignature(drawing, drawing.origin);
    const partIndex = placed.findIndex((item, candidate) => candidate < shapeCandidates && item.shape === shape && !used.has(parts[candidate]!.explanationId));
    if (partIndex < 0) return;
    result[index] = parts[partIndex]!.explanationId;
    used.add(parts[partIndex]!.explanationId);
  });
  return result;
}

/** A part of the board: one or more drawings that belong to the same card (undefined id = a new card). */
export interface BoardGroup extends BoardDrawing { explanationId?: string }

/** Groups the board's drawings by the part they belong to; new drawings stay alone. Order follows the first drawing of each group. */
export function groupDrawingsByPart(drawings: readonly BoardDrawing[], matched: ReadonlyArray<string | undefined>): BoardGroup[] {
  const groups: BoardGroup[] = [];
  const byId = new Map<string, BoardGroup>();
  drawings.forEach((drawing, index) => {
    const id = matched[index];
    const existing = id ? byId.get(id) : undefined;
    if (!existing) {
      const group: BoardGroup = { ...drawing, cellKeys: new Set(drawing.cellKeys), contentKeys: new Set(drawing.contentKeys), ...(id ? { explanationId: id } : {}) };
      groups.push(group);
      if (id) byId.set(id, group);
      return;
    }
    existing.cells = [...existing.cells, ...drawing.cells];
    existing.overlayCells = [...existing.overlayCells, ...drawing.overlayCells];
    existing.annotations = [...existing.annotations, ...drawing.annotations];
    for (const key of drawing.cellKeys) existing.cellKeys.add(key);
    for (const key of drawing.contentKeys) existing.contentKeys.add(key);
    existing.origin = drawingOrigin(existing) ?? existing.origin;
  });
  return groups;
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
