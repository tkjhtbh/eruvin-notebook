import type { CanvasText, CellRecord, OverlayCell } from "./model";
import { BEAM, DOORFRAME, LECHI, hasOpenBackground } from "./cellTypes";
import { BEAM_COLOR, BEAM_WIDTH, beamLines, doorframeShapes, FRAME_LINE_WIDTH, FRAME_POST_RADIUS, type FrameShapes } from "./tzuratHapetach";
import { LECHI_COLOR } from "./lechi";
import { computeRuns, cornerCellKeys, isFullRegion, openCornerCellKeys, type CellRun } from "./geometry";
import type { VectorLabelPrimitive, VectorLinePrimitive, VectorPoint, VectorPolygonPrimitive, VectorScene } from "./vectorScene";
import { analyzeDiagonals, diagonalDrawingGroups, jointIsBuiltCorner, jointPolygon, type DiagonalAnalysis } from "./diagonals";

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
  // A diagonal cell carries its own outline: it lies under the wall cells, which then cover it where they overlap (D-126).
  const outline = item.layer === "diagonal" ? ` stroke="${style === "monochrome" ? "#000000" : "#344858"}" stroke-width="0.03" stroke-linejoin="miter"` : "";
  const fill = style === "monochrome"
    ? item.typeId === "built" ? "#222222" : item.typeId === LECHI ? "#777777" : hasOpenBackground(item.typeId) ? "url(#open-hatch)" : "#ffffff"
    : item.typeId === "built" ? "#536579" : item.typeId === LECHI ? LECHI_COLOR : hasOpenBackground(item.typeId) ? "url(#open-dots)" : "#e5e9ec";
  return `<polygon id="region-${escapeXml(item.id)}" points="${points}" fill="${fill}"${outline}/>`;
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

/**
 * Tzurat hapetach (D-133). In cells mode: a dark beam and posts over the cells.
 * In lines mode, where every wall is already a line: a thin grey beam with solid
 * posts, so it reads as neither a built (black) nor an open (dashed) line.
 */
function frameMarkup(shapes: FrameShapes, style: SvgStyle, diagramMode: DiagramMode): string {
  const lines = diagramMode === "lines";
  const ink = style === "monochrome" || lines ? "#000000" : "#1f2a35";
  const beam = lines ? "#8c8c8c" : ink;
  return shapes.lines.map((line, index) => `<line id="frame-beam-${index}" x1="${formatNumber(line.x1)}" y1="${formatNumber(line.y1)}" x2="${formatNumber(line.x2)}" y2="${formatNumber(line.y2)}" stroke="${beam}" stroke-width="${lines ? 0.05 : FRAME_LINE_WIDTH}"/>`).join("")
    + shapes.posts.map((post, index) => `<circle id="frame-post-${index}" cx="${formatNumber(post.x)}" cy="${formatNumber(post.y)}" r="${lines ? 0.12 : FRAME_POST_RADIUS}" fill="${ink}"/>`).join("");
}

/** Beam (D-162): a thick dark-brown line in both export modes; black in monochrome. */
function beamMarkup(lines: ReturnType<typeof beamLines>, style: SvgStyle): string {
  const ink = style === "monochrome" ? "#000000" : BEAM_COLOR;
  return lines.map((line, index) => `<line id="beam-${index}" x1="${formatNumber(line.x1)}" y1="${formatNumber(line.y1)}" x2="${formatNumber(line.x2)}" y2="${formatNumber(line.y2)}" stroke="${ink}" stroke-width="${formatNumber(BEAM_WIDTH)}"/>`).join("");
}

/** A centerline piece in the lines export. `overlay` marks diagonal strokes (D-062). */
interface JoinSegment { id: string; x1: number; y1: number; x2: number; y2: number; typeId: string; overlay: boolean }

const LINE_HALF_WIDTH = 0.013;

function segmentMarkup(segment: JoinSegment): string {
  return typedLineMarkup(segment.id, segment.x1, segment.y1, segment.x2, segment.y2, segment.typeId);
}

function centerlineSegments(cells: CellRecord[], jointKeys: ReadonlySet<string> = new Set()): JoinSegment[] {
  if (cells.length === 0) return [];
  const horizontal = computeRuns(cells, "horizontal", { includeCorners: true });
  const vertical = computeRuns(cells, "vertical", { includeCorners: true });
  const minX = Math.min(...cells.map((cell) => cell.x));
  const maxX = Math.max(...cells.map((cell) => cell.x + 1));
  const minY = Math.min(...cells.map((cell) => cell.y));
  const maxY = Math.max(...cells.map((cell) => cell.y + 1));
  const primaryDirection = maxX - minX >= maxY - minY ? "horizontal" : "vertical";
  const byPosition = new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell]));
  const shouldKeep = (run: CellRun, direction: "horizontal" | "vertical", perpendicular: CellRun[]) => {
    // The thickness of a thin wall is not a line of its own (D-173).
    if (run.length < 1 && perpendicular.some((candidate) => candidate.typeId === run.typeId && candidate.length > 1
      && Math.abs(candidate.line + 0.5 - run.start - run.length / 2) < 1e-8 && run.line + 0.5 >= candidate.start - 1e-8 && run.line + 0.5 <= candidate.start + candidate.length + 1e-8)) return false;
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
  // A wall cell where a diagonal joins is a corner too: the wall stops at its centre, where the diagonal starts (D-126).
  const turnsAt = (x: number, y: number, axis: "horizontal" | "vertical") => jointKeys.has(`${x},${y}`) || isFull(x, y) && (axis === "horizontal"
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
    ...horizontalLines.filter((line) => line.x2 - line.x1 > 1e-9).map((line) => ({ id: line.id, x1: line.x1, y1: line.y, x2: line.x2, y2: line.y, typeId: line.run.typeId, overlay: false })),
    ...verticalLines.filter((line) => line.y2 - line.y1 > 1e-9).map((line) => ({ id: line.id, x1: line.x, y1: line.y1, x2: line.x, y2: line.y2, typeId: line.run.typeId, overlay: false })),
  ];
}

/** Each diagonal side is its own centerline, with its own type, like a straight wall (D-126). At a corner it reaches the corner point. */
function diagonalCenterlineSegments(analysis: DiagonalAnalysis): JoinSegment[] {
  return analysis.sides.map((side) => ({ id: `overlay-${side.id}`, x1: side.start.x, y1: side.start.y, x2: side.end.x, y2: side.end.y, typeId: side.typeId, overlay: true }));
}

function polygonPoints(points: Array<{ x: number; y: number }>): string {
  return points.map((item) => `${formatNumber(item.x)},${formatNumber(item.y)}`).join(" ");
}

/** In the lines export: a thin mitred corner where built lines meet a diagonal, so the angle is sharp and closed (D-126). */
function lineJointMarkup(analysis: DiagonalAnalysis, darkCorners: Set<string>): string {
  return analysis.joints
    .filter((joint) => joint.cellKey ? darkCorners.has(joint.cellKey) : jointIsBuiltCorner(joint))
    .map((joint, index) => `<polygon id="line-joint-${index}" points="${polygonPoints(jointPolygon(joint, LINE_HALF_WIDTH))}" fill="#222222"/>`).join("");
}

/** One number per diagonal side, placed outside its own drawing (D-126). */
function diagonalSideLabels(cells: CellRecord[], analysis: DiagonalAnalysis): VectorLabelPrimitive[] {
  if (analysis.sides.length === 0) return [];
  const groups = diagonalDrawingGroups(cells, analysis);
  const centres = new Map<number, { x: number; y: number; count: number }>();
  const add = (group: number | undefined, x: number, y: number) => {
    if (group === undefined) return;
    const centre = centres.get(group) ?? { x: 0, y: 0, count: 0 };
    centre.x += x; centre.y += y; centre.count++;
    centres.set(group, centre);
  };
  for (const cell of cells) add(groups.cellGroup.get(`${cell.x},${cell.y}`), cell.x + 0.5, cell.y + 0.5);
  for (const piece of analysis.visible) add(groups.strokeGroup.get(piece.strokeId ?? piece.id), piece.x, piece.y);
  return analysis.sides.map((side) => {
    const mid = { x: (side.start.x + side.end.x) / 2, y: (side.start.y + side.end.y) / 2 };
    const centre = centres.get(groups.strokeGroup.get(side.strokeId)!);
    const dx = side.end.x - side.start.x; const dy = side.end.y - side.start.y;
    const length = Math.hypot(dx, dy) || 1;
    let nx = -dy / length; let ny = dx / length;
    if (centre && (mid.x - centre.x / centre.count) * nx + (mid.y - centre.y / centre.count) * ny < 0) { nx = -nx; ny = -ny; }
    return { kind: "label", id: `diagonal-side-${side.id}`, text: String(side.length), role: "dimension", anchor: { x: mid.x, y: mid.y, nx, ny } };
  });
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
  if (item.anchor) {
    const distance = edge + LABEL_GAP + LABEL_HEIGHT / 2;
    return { x: item.anchor.x + item.anchor.nx * distance, y: item.anchor.y + item.anchor.ny * distance };
  }
  const x = world(item.position!.x);
  const y = world(item.position!.y);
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
  const diagonals = analyzeDiagonals(options.cells, options.overlayCells ?? []);
  const sceneLabels = options.showDimensions === false ? [] : [
    ...scene.primitives.filter((item): item is VectorLabelPrimitive => item.kind === "label"),
    ...diagonalSideLabels(options.cells, diagonals),
  ];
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
  const corners = cornerCellKeys(diagonals.effectiveCells);
  const openCorners = openCornerCellKeys(diagonals.effectiveCells);
  const lines = scene.primitives.filter((item): item is VectorLinePrimitive => item.kind === "line");
  const overlaySegments = diagonalCenterlineSegments(diagonals);
  const labels = sceneLabels;
  const annotations = scene.primitives.filter((item): item is Extract<VectorScene["primitives"][number], { kind: "text" }> => item.kind === "text");
  // Free strokes are drawn last, above the figure and its notes, and carry no meaning (D-103).
  const strokeMarkup = scene.primitives.filter((item): item is Extract<VectorScene["primitives"][number], { kind: "stroke" }> => item.kind === "stroke").map((item) => {
    if (item.points.length === 1) return `<circle cx="${formatNumber(item.points[0].x)}" cy="${formatNumber(item.points[0].y)}" r="${formatNumber(item.width / 2)}" fill="${escapeXml(item.color)}" fill-opacity="${item.opacity}"/>`;
    const points = item.points.map((point) => `${formatNumber(point.x)},${formatNumber(point.y)}`).join(" ");
    const dash = item.dash ? ` stroke-dasharray="${item.dash.map(formatNumber).join(" ")}"` : "";
    // A closed shape is a polygon, an open line a polyline. Both are unfilled: the line is a frame, with the body drawn inside it.
    const tag = (id: string, color: string, width: number) => item.closed && item.points.length > 2
      ? `<polygon id="${id}" points="${points}" fill="none" stroke="${escapeXml(color)}" stroke-width="${formatNumber(width)}" stroke-opacity="${item.opacity}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`
      : `<polyline id="${id}" points="${points}" fill="none" stroke="${escapeXml(color)}" stroke-width="${formatNumber(width)}" stroke-opacity="${item.opacity}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`;
    const headTag = (id: string, color: string, width: number) => item.head
      ? `<polyline id="${id}" points="${item.head.map((point) => `${formatNumber(point.x)},${formatNumber(point.y)}`).join(" ")}" fill="none" stroke="${escapeXml(color)}" stroke-width="${formatNumber(width)}" stroke-opacity="${item.opacity}" stroke-linecap="round" stroke-linejoin="round"/>`
      : "";
    const frame = tag(`free-stroke-${escapeXml(item.id)}`, item.color, item.width) + headTag(`free-stroke-${escapeXml(item.id)}-head`, item.color, item.width);
    if (item.fill === undefined || item.bodyWidth === undefined || item.bodyWidth <= 0) return frame;
    return frame + headTag(`free-stroke-${escapeXml(item.id)}-head-body`, item.fill, item.bodyWidth) + tag(`free-stroke-${escapeXml(item.id)}-body`, item.fill, item.bodyWidth);
  }).join("");
  const captionMarkup = captions.map((line, index) => {
    const y = maxY + 0.32 + index * 0.38;
    return `<text x="${formatNumber(viewMinX + viewWidth - 0.08)}" y="${formatNumber(y)}" text-anchor="end" dominant-baseline="central" font-family="Arial, sans-serif" font-size="0.22" fill="#222222" direction="rtl" unicode-bidi="isolate">${escapeXml(line)}</text>`;
  }).join("");
  const metadataText = escapeXml(metadata(scene, options));
  const drawingMarkup = diagramMode === "cells"
    ? `${polygons.map((item) => (item.layer === "corner" ? item.dark : !item.layer && corners.has(`${item.cellX},${item.cellY}`)) ? `<polygon id="region-${escapeXml(item.id)}" points="${item.points.map(point).join(" ")}" fill="#000000"/>` : polygonMarkup(item, style)).join("")}${[...openCorners].map((key) => { const [x, y] = key.split(",").map(Number); return `<path d="M ${formatNumber(x + 0.25)} ${formatNumber(y + 0.25)} L ${formatNumber(x + 0.75)} ${formatNumber(y + 0.75)} M ${formatNumber(x + 0.75)} ${formatNumber(y + 0.25)} L ${formatNumber(x + 0.25)} ${formatNumber(y + 0.75)}" fill="none" stroke="#46545b" stroke-opacity="0.82" stroke-width="0.045" stroke-linecap="round"/>`; }).join("")}${lines.map(lineMarkup).join("")}`
    : `${[...centerlineSegments(options.cells, diagonals.gridJointKeys), ...overlaySegments].filter((segment) => segment.typeId !== DOORFRAME && segment.typeId !== BEAM && segment.typeId !== LECHI).map(segmentMarkup).join("")}${lineJointMarkup(diagonals, corners)}${polygons.filter((item) => item.typeId === LECHI).map((item) => polygonMarkup(item, style)).join("")}`;
  const frames = frameMarkup(doorframeShapes(options.cells, diagonals, diagramMode === "lines" ? 0.12 : undefined), style, diagramMode);
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="${SVG_NS}" lang="he" xml:lang="he" dir="rtl" role="img" aria-labelledby="title desc" width="${formatNumber(widthMm)}mm" height="${formatNumber(heightMm)}mm" viewBox="${formatNumber(viewMinX)} ${formatNumber(viewMinY)} ${formatNumber(viewWidth)} ${formatNumber(viewHeight)}">`,
    `<title id="title">${escapeXml(title)}</title>`,
    `<desc id="desc">${escapeXml(description)}</desc>`,
    `<metadata>${metadataText}</metadata>`,
    `<defs>${styleDefs(style)}</defs>`,
    `<g id="diagram" shape-rendering="geometricPrecision">${drawingMarkup}${beamMarkup(beamLines(options.cells, diagonals), style)}${frames}${labels.map((label) => labelMarkup(label, diagramMode)).join("")}${annotations.map(textMarkup).join("")}${strokeMarkup}</g>${captionMarkup}`,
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
