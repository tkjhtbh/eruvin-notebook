import type { CanvasText, CellRecord, OverlayCell } from "./model";
import { computeRuns, cornerCellKeys, isFullRegion, openCornerCellKeys, type CellRun } from "./geometry";
import type { VectorLabelPrimitive, VectorLinePrimitive, VectorPoint, VectorPolygonPrimitive, VectorScene } from "./vectorScene";

export type SvgStyle = "monochrome" | "color";
export type DiagramMode = "cells" | "lines";
export type ExportFigureSize = "inline" | "column" | "page";

export interface SvgExportOptions {
  style?: SvgStyle;
  diagramMode?: DiagramMode;
  figureSize?: ExportFigureSize;
  showDimensions?: boolean;
  title?: string;
  description?: string;
  geometryId?: string;
  geometryVersion?: number;
  caption?: { title?: string; source?: string };
  cells: CellRecord[];
  overlayCells?: OverlayCell[];
  annotations?: CanvasText[];
}

const SVG_NS = "http://www.w3.org/2000/svg";
const CELL_MM = 6;
const MAX_SIDE_MM = 160;
const MAX_SIDE_MM_BY_FIGURE_SIZE: Record<ExportFigureSize, number> = { inline: 48, column: 90, page: MAX_SIDE_MM };
const PADDING = 0.35;
const LINE_LABEL_CLEARANCE = 0.08;
const LABEL_GAP = 0.12;
const LABEL_HEIGHT = 0.62;
const LABEL_FONT_SIZE = 0.56;

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]!);
}

function world(value: { n: number; d: number }): number { return value.n / value.d; }

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) throw new Error("נמצאה קואורדינטה לא תקינה לייצוא SVG.");
  return Number(value.toFixed(6)).toString();
}

function point(value: VectorPoint): string { return `${formatNumber(world(value.x))},${formatNumber(world(value.y))}`; }

function polygonMarkup(item: VectorPolygonPrimitive, style: SvgStyle): string {
  const points = item.points.map(point).join(" ");
  const fill = style === "monochrome"
    ? item.typeId === "built" ? "#222222" : item.typeId === "open" ? "url(#open-hatch)" : "#ffffff"
    : item.typeId === "built" ? "#536579" : item.typeId === "open" ? "url(#open-dots)" : "#e5e9ec";
  return `<polygon id="region-${escapeXml(item.id)}" points="${points}" fill="${fill}"/>`;
}

function lineMarkup(item: VectorLinePrimitive): string {
  return typedLineMarkup(item.id, world(item.from.x), world(item.from.y), world(item.to.x), world(item.to.y));
}

function typedLineMarkup(id: string, x1: number, y1: number, x2: number, y2: number, typeId = "built"): string {
  const dash = typeId === "open" ? ' stroke-dasharray="0.18 0.12"' : "";
  return `<line id="${escapeXml(id)}" x1="${formatNumber(x1)}" y1="${formatNumber(y1)}" x2="${formatNumber(x2)}" y2="${formatNumber(y2)}" stroke="#222222" stroke-width="0.026" stroke-linecap="round" stroke-linejoin="round"${dash}/>`;
}

function coveredByPerpendicular(run: CellRun, perpendicularRuns: CellRun[], requireLong: boolean): boolean {
  const center = run.start + 0.5;
  const cross = run.line + 0.5;
  return perpendicularRuns.some((candidate) => {
    if (candidate.typeId !== run.typeId || (requireLong && candidate.length <= 1)) return false;
    const candidateCross = candidate.line + 0.5;
    return Math.abs(center - candidateCross) < 1e-8 && cross >= candidate.start - 1e-8 && cross <= candidate.start + candidate.length + 1e-8;
  });
}

function centerlineMarkup(cells: CellRecord[]): string {
  if (cells.length === 0) return "";
  const horizontal = computeRuns(cells, "horizontal", { includeCorners: true });
  const vertical = computeRuns(cells, "vertical", { includeCorners: true });
  const minX = Math.min(...cells.map((cell) => cell.x));
  const maxX = Math.max(...cells.map((cell) => cell.x + 1));
  const minY = Math.min(...cells.map((cell) => cell.y));
  const maxY = Math.max(...cells.map((cell) => cell.y + 1));
  const primaryDirection = maxX - minX >= maxY - minY ? "horizontal" : "vertical";
  const byPosition = new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell]));
  const shouldKeep = (run: CellRun, direction: "horizontal" | "vertical", perpendicular: CellRun[]) => {
    if (run.length !== 1) return true;
    const x = Math.floor(direction === "horizontal" ? run.start : run.line);
    const y = Math.floor(direction === "horizontal" ? run.line : run.start);
    const hasDifferentNeighbor = (direction === "horizontal"
      ? [byPosition.get(`${x - 1},${y}`), byPosition.get(`${x + 1},${y}`)]
      : [byPosition.get(`${x},${y - 1}`), byPosition.get(`${x},${y + 1}`)])
      .some((cell) => cell?.regions.some((region) => region.typeId !== run.typeId));
    if (hasDifferentNeighbor) return true;
    if (coveredByPerpendicular(run, perpendicular, true)) return false;
    return direction === primaryDirection || !coveredByPerpendicular(run, perpendicular, false);
  };
  const horizontalLines = horizontal
    .filter((run) => shouldKeep(run, "horizontal", vertical))
    .map((run, index) => ({ id: `centerline-h-${index}`, run, x1: run.start, x2: run.start + run.length, y: run.line + 0.5 }));
  const verticalLines = vertical
    .filter((run) => shouldKeep(run, "vertical", horizontal))
    .map((run, index) => ({ id: `centerline-v-${index}`, run, x: run.line + 0.5, y1: run.start, y2: run.start + run.length }));

  // A line that ends in a cell where the wall turns (a corner or the top of a
  // T) must stop at that cell's center, where the perpendicular centerline
  // passes; otherwise it overhangs into a cross. A free end (nothing turns
  // there) keeps reaching the cell's outer edge.
  const isFull = (x: number, y: number) => byPosition.get(`${x},${y}`)?.regions.some(isFullRegion) ?? false;
  const occupied = (x: number, y: number) => byPosition.has(`${x},${y}`);
  const turnsAt = (x: number, y: number, axis: "horizontal" | "vertical") => isFull(x, y) && (axis === "horizontal"
    ? occupied(x, y - 1) || occupied(x, y + 1)
    : occupied(x - 1, y) || occupied(x + 1, y));
  for (const h of horizontalLines) {
    const y = h.run.line;
    if (Number.isInteger(h.x1) && !occupied(h.x1 - 1, y) && turnsAt(h.x1, y, "horizontal")) h.x1 += 0.5;
    if (Number.isInteger(h.x2) && !occupied(h.x2, y) && turnsAt(h.x2 - 1, y, "horizontal")) h.x2 -= 0.5;
  }
  for (const v of verticalLines) {
    const x = v.run.line;
    if (Number.isInteger(v.y1) && !occupied(x, v.y1 - 1) && turnsAt(x, v.y1, "vertical")) v.y1 += 0.5;
    if (Number.isInteger(v.y2) && !occupied(x, v.y2) && turnsAt(x, v.y2 - 1, "vertical")) v.y2 -= 0.5;
  }

  return [
    ...horizontalLines.filter((line) => line.x2 - line.x1 > 1e-9).map((line) => typedLineMarkup(line.id, line.x1, line.y, line.x2, line.y, line.run.typeId)),
    ...verticalLines.filter((line) => line.y2 - line.y1 > 1e-9).map((line) => typedLineMarkup(line.id, line.x, line.y1, line.x, line.y2, line.run.typeId)),
  ].join("");
}

function diagonalCenterlinesMarkup(overlays: OverlayCell[]): string {
  const strokes = new Map<string, OverlayCell[]>();
  for (const overlay of overlays) {
    const id = overlay.strokeId ?? overlay.id;
    const stroke = strokes.get(id) ?? []; stroke.push(overlay); strokes.set(id, stroke);
  }
  return [...strokes.entries()].map(([id, stroke]) => {
    const angle = stroke[0]!.angle; const dx = Math.cos(angle); const dy = Math.sin(angle);
    const ordered = [...stroke].sort((left, right) => (left.x * dx + left.y * dy) - (right.x * dx + right.y * dy));
    const first = ordered[0]!; const last = ordered.at(-1)!;
    const lineId = stroke.length === 1 ? `overlay-${first.id}-edge-0` : `overlay-stroke-${id}`;
    return typedLineMarkup(lineId, first.x - dx * 0.5, first.y - dy * 0.5, last.x + dx * 0.5, last.y + dy * 0.5, first.typeId);
  }).join("");
}

function labelWidth(item: VectorLabelPrimitive): number { return Math.max(0.5, item.text.length * LABEL_FONT_SIZE * 0.72); }

/**
 * Puts each number just outside its own wall, on the side chosen in the scene
 * (D-090): beside the cell edge in cells mode, beside the centerline in lines
 * mode. It never moves to the edge of the whole figure, so a number always
 * stays next to the wall it measures.
 */
function labelPosition(item: VectorLabelPrimitive, diagramMode: DiagramMode): { x: number; y: number } {
  const edge = diagramMode === "lines" ? LINE_LABEL_CLEARANCE : 0.5;
  const x = world(item.position.x);
  const y = world(item.position.y);
  const vertical = item.direction === "vertical" || item.side === "left" || item.side === "right";
  if (vertical) {
    const distance = edge + LABEL_GAP + labelWidth(item) / 2;
    return { x: x + (item.side === "right" ? distance : -distance), y };
  }
  const distance = edge + LABEL_GAP + LABEL_HEIGHT / 2;
  return { x, y: y + (item.side === "bottom" ? distance : -distance) };
}

function labelMarkup(item: VectorLabelPrimitive, diagramMode: DiagramMode): string {
  const { x, y } = labelPosition(item, diagramMode);
  const width = labelWidth(item);
  const background = diagramMode === "cells" ? `<rect x="${formatNumber(x - width / 2 - 0.08)}" y="${formatNumber(y - LABEL_HEIGHT / 2)}" width="${formatNumber(width + 0.16)}" height="${LABEL_HEIGHT}" rx="0.12" fill="#ffffff"/>` : "";
  return `<g id="label-${escapeXml(item.id)}" class="dimension-label" direction="rtl">${background}<text x="${formatNumber(x)}" y="${formatNumber(y)}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-size="${LABEL_FONT_SIZE}" font-weight="700" fill="#1e2a33" direction="rtl" unicode-bidi="isolate">${escapeXml(item.text)}</text></g>`;
}

function textMarkup(item: Extract<VectorScene["primitives"][number], { kind: "text" }>): string {
  const size = item.fontSize / 32;
  const x = world(item.position.x); const y = world(item.position.y);
  const lines = item.text.split("\n").map((line, index) => `<tspan x="${formatNumber(x)}" dy="${index === 0 ? "0" : formatNumber(size * 1.25)}">${escapeXml(line)}</tspan>`).join("");
  const text = `<text id="annotation-${escapeXml(item.id)}" x="${formatNumber(x)}" y="${formatNumber(y)}" font-family="Arial, sans-serif" font-size="${formatNumber(size)}" font-weight="${item.bold ? "700" : "400"}" font-style="${item.italic ? "italic" : "normal"}" text-decoration="${item.underline ? "underline" : "none"}" fill="${escapeXml(item.color)}" direction="rtl" unicode-bidi="plaintext">${lines}</text>`;
  if (!item.isComment) return text;
  const width = Math.max(0.4, ...item.text.split("\n").map((line) => line.length * size * 0.62)) + 0.16;
  const height = item.text.split("\n").length * size * 1.25;
  return `<g id="comment-${escapeXml(item.id)}"><rect x="${formatNumber(x - 0.08)}" y="${formatNumber(y - size * 0.2)}" width="${formatNumber(width)}" height="${formatNumber(height)}" rx="0.05" fill="#fff4bd" stroke="#d5b74b" stroke-width="0.025"/>${text}</g>`;
}

function styleDefs(style: SvgStyle): string {
  if (style === "monochrome") {
    return `<pattern id="open-hatch" width="0.14" height="0.14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.14" height="0.14" fill="#ffffff"/><path d="M 0 0 V 0.14" stroke="#333333" stroke-width="0.025"/></pattern>`;
  }
  return `<pattern id="open-dots" width="0.18" height="0.18" patternUnits="userSpaceOnUse"><rect width="0.18" height="0.18" fill="#e5e7e7"/><circle cx="0.09" cy="0.09" r="0.025" fill="#667176"/></pattern>`;
}

function metadata(scene: VectorScene, options: SvgExportOptions): string {
  return JSON.stringify({
    format: "eruvin-notebook-vector-scene",
    sceneVersion: scene.sceneVersion,
    geometryId: options.geometryId,
    geometryVersion: options.geometryVersion,
    caption: options.caption,
    cells: options.cells,
    overlayCells: options.overlayCells ?? [],
    annotations: options.annotations ?? [],
  });
}

/** Creates a self-contained SVG. Source/title text and personal notes are never added to metadata. */
export function renderVectorSceneToSvg(scene: VectorScene, options: SvgExportOptions): string {
  if (!scene.bounds || scene.primitives.length === 0) throw new Error("אין ציור לייצא.");
  const style = options.style ?? "monochrome";
  const diagramMode = options.diagramMode ?? "cells";
  const figureSize = options.figureSize ?? "page";
  const title = options.title?.trim() || "תרשים עירובין";
  const description = options.description?.trim() || "תרשים שנוצר מנתוני גאומטריה מובנים במחברת עירובין.";
  const { minX, minY, maxX, maxY } = scene.bounds;
  const sceneLabels = options.showDimensions === false ? [] : scene.primitives.filter((item): item is VectorLabelPrimitive => item.kind === "label");
  const labelBounds = sceneLabels.map((item) => {
    const { x, y } = labelPosition(item, diagramMode);
    const width = labelWidth(item);
    return { minX: x - width / 2, maxX: x + width / 2, minY: y - LABEL_HEIGHT / 2, maxY: y + LABEL_HEIGHT / 2 };
  });
  const contentMinX = Math.min(minX, ...labelBounds.map((bounds) => bounds.minX));
  const contentMaxX = Math.max(maxX, ...labelBounds.map((bounds) => bounds.maxX));
  const contentMinY = Math.min(minY, ...labelBounds.map((bounds) => bounds.minY));
  const contentMaxY = Math.max(maxY, ...labelBounds.map((bounds) => bounds.maxY));
  const diagramWidth = contentMaxX - contentMinX + PADDING * 2;
  const diagramHeight = contentMaxY - contentMinY + PADDING * 2;
  const captions = [options.caption?.title?.trim(), options.caption?.source?.trim()].filter((line): line is string => Boolean(line));
  const captionWidth = captions.length ? Math.max(...captions.map((line) => line.length * 0.2 + 0.45)) : 0;
  const viewWidth = Math.max(diagramWidth, captionWidth);
  const viewHeight = diagramHeight + (captions.length ? 0.12 + captions.length * 0.38 : 0);
  const viewMinX = (contentMinX + contentMaxX - viewWidth) / 2;
  const viewMinY = contentMinY - PADDING;
  if (![viewMinX, viewMinY, viewWidth, viewHeight].every(Number.isFinite) || viewWidth <= 0 || viewHeight <= 0) {
    throw new Error("גבולות התרשים אינם מתאימים לייצוא SVG.");
  }
  const millimetersPerUnit = Math.min(CELL_MM, MAX_SIDE_MM_BY_FIGURE_SIZE[figureSize] / Math.max(viewWidth, viewHeight));
  const widthMm = viewWidth * millimetersPerUnit;
  const heightMm = viewHeight * millimetersPerUnit;
  const polygons = scene.primitives.filter((item): item is VectorPolygonPrimitive => item.kind === "polygon");
  const corners = cornerCellKeys(options.cells);
  const openCorners = openCornerCellKeys(options.cells);
  const lines = scene.primitives.filter((item): item is VectorLinePrimitive => item.kind === "line");
  const overlayLineMarkup = diagonalCenterlinesMarkup(options.overlayCells ?? []);
  const labels = sceneLabels;
  const annotations = scene.primitives.filter((item): item is Extract<VectorScene["primitives"][number], { kind: "text" }> => item.kind === "text");
  // Free strokes are drawn last, above the figure and its notes, and carry no meaning (D-103).
  const strokeMarkup = scene.primitives.filter((item): item is Extract<VectorScene["primitives"][number], { kind: "stroke" }> => item.kind === "stroke").map((item) => {
    const common = `fill="none" stroke="${escapeXml(item.color)}" stroke-width="${formatNumber(item.width)}" stroke-opacity="${item.opacity}" stroke-linecap="round" stroke-linejoin="round"`;
    if (item.points.length === 1) return `<circle cx="${formatNumber(item.points[0].x)}" cy="${formatNumber(item.points[0].y)}" r="${formatNumber(item.width / 2)}" fill="${escapeXml(item.color)}" fill-opacity="${item.opacity}"/>`;
    return `<polyline id="free-stroke-${escapeXml(item.id)}" points="${item.points.map((point) => `${formatNumber(point.x)},${formatNumber(point.y)}`).join(" ")}" ${common}/>`;
  }).join("");
  const captionMarkup = captions.map((line, index) => {
    const y = maxY + 0.32 + index * 0.38;
    return `<text x="${formatNumber(viewMinX + viewWidth - 0.08)}" y="${formatNumber(y)}" text-anchor="end" dominant-baseline="central" font-family="Arial, sans-serif" font-size="0.22" fill="#222222" direction="rtl" unicode-bidi="isolate">${escapeXml(line)}</text>`;
  }).join("");
  const metadataText = escapeXml(metadata(scene, options));
  const drawingMarkup = diagramMode === "cells"
    ? `${polygons.map((item) => corners.has(`${item.cellX},${item.cellY}`) ? `<polygon id="region-${escapeXml(item.id)}" points="${item.points.map(point).join(" ")}" fill="#000000"/>` : polygonMarkup(item, style)).join("")}${[...openCorners].map((key) => { const [x, y] = key.split(",").map(Number); return `<path d="M ${formatNumber(x + 0.25)} ${formatNumber(y + 0.25)} L ${formatNumber(x + 0.75)} ${formatNumber(y + 0.75)} M ${formatNumber(x + 0.75)} ${formatNumber(y + 0.25)} L ${formatNumber(x + 0.25)} ${formatNumber(y + 0.75)}" fill="none" stroke="#46545b" stroke-opacity="0.82" stroke-width="0.045" stroke-linecap="round"/>`; }).join("")}${lines.map(lineMarkup).join("")}`
    : `${centerlineMarkup(options.cells)}${overlayLineMarkup}`;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="${SVG_NS}" lang="he" xml:lang="he" dir="rtl" role="img" aria-labelledby="title desc" width="${formatNumber(widthMm)}mm" height="${formatNumber(heightMm)}mm" viewBox="${formatNumber(viewMinX)} ${formatNumber(viewMinY)} ${formatNumber(viewWidth)} ${formatNumber(viewHeight)}">`,
    `<title id="title">${escapeXml(title)}</title>`,
    `<desc id="desc">${escapeXml(description)}</desc>`,
    `<metadata>${metadataText}</metadata>`,
    `<defs>${styleDefs(style)}</defs>`,
    `<g id="diagram" shape-rendering="geometricPrecision">${drawingMarkup}${labels.map((label) => labelMarkup(label, diagramMode)).join("")}${annotations.map(textMarkup).join("")}${strokeMarkup}</g>${captionMarkup}`,
    `</svg>`,
  ].join("");
}

export function makeSvgFilename(title?: string): string {
  const cleaned = (title ?? "תרשים")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${cleaned || "תרשים"}.svg`;
}
