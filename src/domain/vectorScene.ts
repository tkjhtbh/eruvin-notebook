import type { CellTypeId } from "./cellTypes";
import { compareFractions, computeRuns, findDrawingComponent, normalizeFraction } from "./geometry";
import type { CanvasText, CellRecord, DiagramGeometry, Fraction, OverlayCell } from "./model";

export interface VectorPoint { x: Fraction; y: Fraction; }
export interface VectorPolygonPrimitive {
  kind: "polygon";
  id: string;
  cellX: number;
  cellY: number;
  typeId: CellTypeId;
  points: VectorPoint[];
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
  position: VectorPoint;
  text: string;
  role: "dimension" | "note" | "marker";
  direction?: "horizontal" | "vertical";
  side?: "top" | "bottom" | "left" | "right";
}
export interface VectorTextPrimitive { kind: "text"; id: string; position: VectorPoint; text: string; fontSize: number; bold: boolean; italic: boolean; underline: boolean; color: string; isComment?: boolean }
export interface VectorScene {
  sceneVersion: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  primitives: Array<VectorPolygonPrimitive | VectorLinePrimitive | VectorLabelPrimitive | VectorTextPrimitive>;
}
export interface VectorSceneOptions { overlayCells?: OverlayCell[]; annotations?: CanvasText[] }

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

function preciseVectorKey(value: Fraction): string {
  // Rotated overlay corners can have high precision denominators; these are
  // export coordinates, not fractions entered on the drawing grid.
  if (!Number.isSafeInteger(value.n) || !Number.isSafeInteger(value.d) || value.d < 1) {
    throw new Error("הקואורדינטה אינה מתאימה לייצוג וקטורי.");
  }
  let left = Math.abs(value.n);
  let right = value.d;
  while (right) [left, right] = [right, left % right];
  const divisor = left || 1;
  return `${value.n / divisor}/${value.d / divisor}`;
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

  const overlayLineEdges = new Map<string, VectorLinePrimitive>();
  for (const overlay of options.overlayCells ?? []) {
    const cosine = Math.cos(overlay.angle); const sine = Math.sin(overlay.angle);
    const corners = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([dx, dy]) => ({
      x: fractionFromNumber(overlay.x + dx! * cosine - dy! * sine),
      y: fractionFromNumber(overlay.y + dx! * sine + dy! * cosine),
    }));
    polygons.push({ kind: "polygon", id: `overlay-${overlay.id}`, cellX: Math.floor(overlay.x), cellY: Math.floor(overlay.y), typeId: overlay.typeId, points: corners });
    corners.forEach((point) => { minX = Math.min(minX, numeric(point.x)); minY = Math.min(minY, numeric(point.y)); maxX = Math.max(maxX, numeric(point.x)); maxY = Math.max(maxY, numeric(point.y)); });
    for (let index = 0; index < corners.length; index++) {
      const from = corners[index]!; const to = corners[(index + 1) % corners.length]!;
      const endpoints = [`${preciseVectorKey(from.x)},${preciseVectorKey(from.y)}`, `${preciseVectorKey(to.x)},${preciseVectorKey(to.y)}`].sort();
      const group = overlay.strokeId ?? overlay.id;
      const edgeKey = `${group}:${endpoints.join("|")}`;
      if (overlayLineEdges.has(edgeKey)) overlayLineEdges.delete(edgeKey);
      else overlayLineEdges.set(edgeKey, { kind: "line", id: `overlay-${overlay.id}-edge-${index}`, from, to, role: "boundary" });
    }
  }
  const overlayLines = [...overlayLineEdges.values()];

  const texts: VectorTextPrimitive[] = (options.annotations ?? []).map((item) => {
    minX = Math.min(minX, item.x); minY = Math.min(minY, item.y - item.fontSize / 32);
    maxX = Math.max(maxX, item.x + Math.max(0.4, item.text.length * item.fontSize / 32 * 0.28));
    maxY = Math.max(maxY, item.y + item.text.split("\n").length * item.fontSize / 32 * 1.25);
    return { kind: "text", id: item.id, position: { x: fractionFromNumber(item.x), y: fractionFromNumber(item.y) }, text: item.text, fontSize: item.fontSize, bold: item.bold, italic: item.italic, underline: item.underline, color: item.color, ...(item.isComment ? { isComment: true } : {}) };
  });
  if (polygons.length === 0 && texts.length === 0) return { sceneVersion: 1, bounds: null, primitives: [] };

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

  const horizontal = computeRuns(sortedCells, "horizontal");
  const vertical = computeRuns(sortedCells, "vertical");
  const labels: VectorLabelPrimitive[] = [];
  const componentByCell = new Map<string, number>();
  let componentIndex = 0;
  for (const cell of sortedCells) {
    const cellKey = `${cell.x},${cell.y}`;
    if (componentByCell.has(cellKey)) continue;
    for (const connected of findDrawingComponent(sortedCells, cell.x, cell.y)) componentByCell.set(`${connected.x},${connected.y}`, componentIndex);
    componentIndex++;
  }
  const seenDimensions = new Set<string>();
  for (const [direction, runs] of [["horizontal", horizontal], ["vertical", vertical]] as const) {
    for (const [index, run] of runs.entries()) {
      if (run.length < 2) continue;
      const cellX = direction === "horizontal" ? Math.floor(run.start) : Math.floor(run.line);
      const cellY = direction === "horizontal" ? Math.floor(run.line) : Math.floor(run.start);
      const dimensionKey = `${componentByCell.get(`${cellX},${cellY}`)}:${direction}:${run.typeId}:${run.length.toFixed(6)}`;
      if (seenDimensions.has(dimensionKey)) continue;
      seenDimensions.add(dimensionKey);
      const center = fractionFromNumber(run.start + run.length / 2);
      const fixed = fractionFromNumber(run.line + 0.5);
      const position = direction === "horizontal" ? { x: center, y: fixed } : { x: fixed, y: center };
      const centerValue = run.line + 0.5;
      const side = direction === "horizontal"
        ? centerValue - minY <= maxY - centerValue ? "top" : "bottom"
        : centerValue - minX <= maxX - centerValue ? "left" : "right";
      labels.push({ kind: "label", id: `${direction}:${index}:${run.line}:${run.start}:${run.typeId}`, position, text: String(Number(run.length.toFixed(2))), role: "dimension", direction, side });
    }
  }

  return {
    sceneVersion: 1,
    bounds: { minX, minY, maxX, maxY },
    primitives: [...polygons, ...lines, ...overlayLines, ...labels, ...texts],
  };
}
