import type { CellTypeId } from "./cellTypes";
import { dimensionLabels } from "./dimensionLabels";
import { compareFractions, normalizeFraction } from "./geometry";
import type { CanvasText, CellRecord, DiagramGeometry, Fraction, OverlayCell } from "./model";
import { arrowHead, arrowHeadSize, strokeBodyWidth, strokeDashPattern, type FreeStroke } from "./freeStrokes";
import { analyzeDiagonals, jointIsBuiltCorner, jointPolygon, pieceCorners } from "./diagonals";
import { cornerCellKeys } from "./geometry";
import { formatLength } from "./lengthFormat";

/** Screen pixels per cell at the default zoom: free-stroke widths are converted with it (D-103). */
const STROKE_CELL_PX = 32;

export interface VectorPoint { x: Fraction; y: Fraction; }
export interface VectorPolygonPrimitive {
  kind: "polygon";
  id: string;
  cellX: number;
  cellY: number;
  typeId: CellTypeId;
  points: VectorPoint[];
  /** "diagonal" = a diagonal cell; "corner" = the mitred corner where a diagonal joins (D-126). Absent = a grid cell region. */
  layer?: "diagonal" | "corner";
  /** On a corner: an uncounted built corner, drawn dark like a corner cell. */
  dark?: boolean;
}
export interface VectorLinePrimitive {
  kind: "line";
  id: string;
  from: VectorPoint;
  to: VectorPoint;
  role: "grid" | "boundary" | "partition" | "dimension";
}
export interface VectorLabelPrimitive {
  kind: "label";
  id: string;
  /** Used by axis-aligned walls. Diagonal sides use `anchor` instead. */
  position?: VectorPoint;
  /** A point on a diagonal side (cell units) and the unit normal pointing away from the figure. */
  anchor?: { x: number; y: number; nx: number; ny: number };
  text: string;
  role: "dimension" | "note" | "marker";
  direction?: "horizontal" | "vertical";
  side?: "top" | "bottom" | "left" | "right";
}
export interface VectorTextPrimitive { kind: "text"; id: string; position: VectorPoint; text: string; fontSize: number; bold: boolean; italic: boolean; underline: boolean; color: string; isComment?: boolean }
/** A free stroke: decoration above the figure. It widens the bounds but is never counted or read (D-103). */
export interface VectorStrokePrimitive { kind: "stroke"; id: string; points: Array<{ x: number; y: number }>; color: string; width: number; opacity: number; closed?: boolean; fill?: string; bodyWidth?: number; dash?: [number, number]; head?: Array<{ x: number; y: number }> }
export interface VectorScene {
  sceneVersion: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  primitives: Array<VectorPolygonPrimitive | VectorLinePrimitive | VectorLabelPrimitive | VectorTextPrimitive | VectorStrokePrimitive>;
}
export interface VectorSceneOptions { overlayCells?: OverlayCell[]; annotations?: CanvasText[]; strokes?: FreeStroke[] }

type Edge = { axis: "h" | "v"; fixed: Fraction; start: Fraction; end: Fraction; typeId: string };
type EdgeGroup = { axis: "h" | "v"; fixed: Fraction; edges: Edge[]; points: Fraction[] };

function fractionAtCell(cell: number, offset: Fraction): Fraction {
  const n = cell * offset.d + offset.n;
  if (!Number.isSafeInteger(n)) throw new Error("הקואורדינטה גדולה מדי לייצוג וקטורי מדויק.");
  return normalizeFraction({ n, d: offset.d });
}

function key(value: Fraction): string {
  const normalized = normalizeFraction(value);
  return `${normalized.n}/${normalized.d}`;
}


function edgeGroupKey(axis: Edge["axis"], fixed: Fraction): string { return `${axis}:${key(fixed)}`; }
function numeric(value: Fraction): number { return value.n / value.d; }

function fractionFromNumber(value: number): Fraction {
  const scale = Math.max(1, Math.min(1_000_000, Math.floor(Number.MAX_SAFE_INTEGER / Math.max(1, Math.abs(value)))));
  const numerator = Math.round(value * scale);
  let left = Math.abs(numerator);
  let right = scale;
  while (right) [left, right] = [right, left % right];
  const divisor = Math.max(1, left);
  return { n: numerator / divisor, d: scale / divisor };
}

/** Builds a deterministic, semantic vector scene from stored geometry. */
export function buildVectorScene(geometry: Pick<DiagramGeometry, "cells"> | { cells: CellRecord[] }, options: VectorSceneOptions = {}): VectorScene {
  const polygons: VectorPolygonPrimitive[] = [];
  const edges = new Map<string, EdgeGroup>();
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const sortedCells = [...geometry.cells].sort((a, b) => a.y - b.y || a.x - b.x);
  // Diagonals (D-126): drawn first so the wall cells lie over them; a wall cell where a diagonal joins
  // is replaced by the mitred corner piece; the counting sees that cell as a corner.
  const diagonals = analyzeDiagonals(sortedCells, options.overlayCells ?? []);
  const countedCells = diagonals.effectiveCells;
  const darkCorners = cornerCellKeys(countedCells);
  const grow = (point: { x: number; y: number }) => { minX = Math.min(minX, point.x); minY = Math.min(minY, point.y); maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y); };
  for (const overlay of diagonals.visible) {
    const corners = pieceCorners(overlay);
    corners.forEach(grow);
    polygons.push({ kind: "polygon", id: `overlay-${overlay.id}`, cellX: Math.floor(overlay.x), cellY: Math.floor(overlay.y), typeId: overlay.typeId, layer: "diagonal", points: corners.map((point) => ({ x: fractionFromNumber(point.x), y: fractionFromNumber(point.y) })) });
  }

  const addEdge = (edge: Edge) => {
    const id = edgeGroupKey(edge.axis, edge.fixed);
    let group = edges.get(id);
    if (!group) {
      group = { axis: edge.axis, fixed: edge.fixed, edges: [], points: [] };
      edges.set(id, group);
    }
    group.edges.push(edge);
    group.points.push(edge.start, edge.end);
  };

  for (const cell of sortedCells) {
    if (diagonals.gridJointKeys.has(`${cell.x},${cell.y}`)) continue;
    for (const [regionIndex, region] of cell.regions.entries()) {
      const x0 = fractionAtCell(cell.x, region.xStart);
      const x1 = fractionAtCell(cell.x, region.xEnd);
      const y0 = fractionAtCell(cell.y, region.yStart);
      const y1 = fractionAtCell(cell.y, region.yEnd);
      const points: VectorPoint[] = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
      polygons.push({ kind: "polygon", id: `${cell.x},${cell.y}:${regionIndex}`, cellX: cell.x, cellY: cell.y, typeId: region.typeId, points });
      minX = Math.min(minX, numeric(x0)); minY = Math.min(minY, numeric(y0));
      maxX = Math.max(maxX, numeric(x1)); maxY = Math.max(maxY, numeric(y1));
      addEdge({ axis: "h", fixed: y0, start: x0, end: x1, typeId: region.typeId });
      addEdge({ axis: "h", fixed: y1, start: x0, end: x1, typeId: region.typeId });
      addEdge({ axis: "v", fixed: x0, start: y0, end: y1, typeId: region.typeId });
      addEdge({ axis: "v", fixed: x1, start: y0, end: y1, typeId: region.typeId });
    }
  }

  // The mitred corners where diagonals join, painted over the walls and the diagonals (D-126).
  diagonals.joints.forEach((joint, index) => {
    const points = jointPolygon(joint);
    points.forEach(grow);
    const cell = joint.cellKey ? sortedCells.find((item) => `${item.x},${item.y}` === joint.cellKey) : undefined;
    polygons.push({
      kind: "polygon", id: `joint-${index}`, cellX: Math.floor(joint.vertex.x), cellY: Math.floor(joint.vertex.y),
      typeId: cell?.regions[0]?.typeId ?? (jointIsBuiltCorner(joint) ? "built" : "open"), layer: "corner",
      dark: joint.cellKey ? darkCorners.has(joint.cellKey) : jointIsBuiltCorner(joint),
      points: points.map((point) => ({ x: fractionFromNumber(point.x), y: fractionFromNumber(point.y) })),
    });
  });

  const texts: VectorTextPrimitive[] = (options.annotations ?? []).map((item) => {
    minX = Math.min(minX, item.x); minY = Math.min(minY, item.y - item.fontSize / 32);
    maxX = Math.max(maxX, item.x + Math.max(0.4, item.text.length * item.fontSize / 32 * 0.28));
    maxY = Math.max(maxY, item.y + item.text.split("\n").length * item.fontSize / 32 * 1.25);
    return { kind: "text", id: item.id, position: { x: fractionFromNumber(item.x), y: fractionFromNumber(item.y) }, text: item.text, fontSize: item.fontSize, bold: item.bold, italic: item.italic, underline: item.underline, color: item.color, ...(item.isComment ? { isComment: true } : {}) };
  });
  if (polygons.length === 0 && texts.length === 0 && !options.strokes?.length) return { sceneVersion: 1, bounds: null, primitives: [] };

  const lines: VectorLinePrimitive[] = [];
  const groups = [...edges.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [groupKey, group] of groups) {
    const points = group.points.sort(compareFractions).filter((point, index, all) => index === 0 || compareFractions(point, all[index - 1]!) !== 0);
    const sortedEdges = [...group.edges].sort((left, right) => compareFractions(left.start, right.start) || compareFractions(left.end, right.end) || left.typeId.localeCompare(right.typeId));
    const activeEdges: Edge[] = [];
    let edgeIndex = 0;
    for (let index = 0; index < points.length - 1; index++) {
      const start = points[index]!;
      const end = points[index + 1]!;
      for (let activeIndex = activeEdges.length - 1; activeIndex >= 0; activeIndex--) {
        if (compareFractions(activeEdges[activeIndex]!.end, start) <= 0) activeEdges.splice(activeIndex, 1);
      }
      while (edgeIndex < sortedEdges.length && compareFractions(sortedEdges[edgeIndex]!.start, start) <= 0) {
        activeEdges.push(sortedEdges[edgeIndex]!);
        edgeIndex++;
      }
      if (activeEdges.length === 0) continue;
      const types = new Set(activeEdges.map((edge) => edge.typeId));
      const role = activeEdges.length === 1 ? "boundary" : types.size > 1 ? "partition" : "grid";
      const from: VectorPoint = group.axis === "h" ? { x: start, y: group.fixed } : { x: group.fixed, y: start };
      const to: VectorPoint = group.axis === "h" ? { x: end, y: group.fixed } : { x: group.fixed, y: end };
      lines.push({ kind: "line", id: `${groupKey}:${key(start)}-${key(end)}`, from, to, role });
    }
  }

  // One number per wall, outside its own drawing (D-090). Identical runs on
  // adjacent lines (a thick wall) are collapsed to the outer one; opposite
  // walls of a courtyard each keep their own number.
  const labels: VectorLabelPrimitive[] = dimensionLabels(countedCells, { collapseParallel: true }).map(({ run, direction, side, along }) => {
    const center = fractionFromNumber(along);
    const fixed = fractionFromNumber(run.line + 0.5);
    const position = direction === "horizontal" ? { x: center, y: fixed } : { x: fixed, y: center };
    return { kind: "label", id: `${direction}:${run.line}:${run.start}:${run.typeId}`, position, text: formatLength(run.length), role: "dimension", direction, side };
  });

  const strokes: VectorStrokePrimitive[] = (options.strokes ?? []).map((stroke) => ({
    kind: "stroke", id: stroke.id, points: stroke.points, color: stroke.color, width: stroke.width / STROKE_CELL_PX,
    opacity: stroke.kind === "marker" ? 0.4 : 1,
    ...(stroke.arrow ? { head: arrowHead(stroke.points, arrowHeadSize(stroke.width) / STROKE_CELL_PX) } : {}),
    ...(stroke.dashed ? { dash: strokeDashPattern(stroke.width).map((length) => length / STROKE_CELL_PX) as [number, number] } : {}),
    ...(stroke.closed ? { closed: true } : {}), ...(stroke.fill !== undefined ? { fill: stroke.fill, bodyWidth: strokeBodyWidth(stroke) / STROKE_CELL_PX } : {}),
  }));
  for (const stroke of strokes) for (const point of [...stroke.points, ...(stroke.head ?? [])]) {
    minX = Math.min(minX, point.x); minY = Math.min(minY, point.y); maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
  }
  return {
    sceneVersion: 1,
    bounds: { minX, minY, maxX, maxY },
    primitives: [...polygons, ...lines, ...labels, ...texts, ...strokes],
  };
}
