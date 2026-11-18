import type { CellRecord } from "./model";
import type { VectorLabelPrimitive, VectorLinePrimitive, VectorPoint, VectorPolygonPrimitive, VectorScene } from "./vectorScene";

export type SvgStyle = "monochrome" | "color";

export interface SvgExportOptions {
  style?: SvgStyle;
  title?: string;
  description?: string;
  geometryId?: string;
  geometryVersion?: number;
  cells: CellRecord[];
}

const SVG_NS = "http://www.w3.org/2000/svg";
const CELL_MM = 6;
const MAX_SIDE_MM = 160;
const PADDING = 0.35;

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
  const width = item.role === "boundary" ? 0.045 : item.role === "partition" ? 0.038 : 0.025;
  return `<line id="${escapeXml(item.id)}" x1="${formatNumber(world(item.from.x))}" y1="${formatNumber(world(item.from.y))}" x2="${formatNumber(world(item.to.x))}" y2="${formatNumber(world(item.to.y))}" stroke="#222222" stroke-width="${width}"/>`;
}

function labelMarkup(item: VectorLabelPrimitive): string {
  const x = world(item.position.x);
  const y = world(item.position.y) + (item.direction === "horizontal" ? -0.2 : 0.2);
  const width = Math.max(0.34, item.text.length * 0.22 + 0.12);
  return `<g id="label-${escapeXml(item.id)}" class="dimension-label" direction="rtl"><rect x="${formatNumber(x - width / 2)}" y="${formatNumber(y - 0.17)}" width="${formatNumber(width)}" height="0.34" rx="0.08" fill="#ffffff" stroke="#35434e" stroke-width="0.018"/><text x="${formatNumber(x)}" y="${formatNumber(y + 0.005)}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-size="0.22" font-weight="700" fill="#1e2a33" direction="rtl" unicode-bidi="isolate">${escapeXml(item.text)}</text></g>`;
}

function styleDefs(style: SvgStyle): string {
  if (style === "monochrome") {
    return `<pattern id="open-hatch" width="0.14" height="0.14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="0.14" height="0.14" fill="#ffffff"/><path d="M 0 0 V 0.14" stroke="#333333" stroke-width="0.025"/></pattern>`;
  }
  return `<pattern id="open-dots" width="0.18" height="0.18" patternUnits="userSpaceOnUse"><rect width="0.18" height="0.18" fill="#f2cccc"/><circle cx="0.09" cy="0.09" r="0.025" fill="#a34e4e"/></pattern>`;
}

function metadata(scene: VectorScene, options: SvgExportOptions): string {
  return JSON.stringify({
    format: "eruvin-notebook-vector-scene",
    sceneVersion: scene.sceneVersion,
    geometryId: options.geometryId,
    geometryVersion: options.geometryVersion,
    cells: options.cells,
  });
}

/** Creates a self-contained SVG. Source/title text and personal notes are never added to metadata. */
export function renderVectorSceneToSvg(scene: VectorScene, options: SvgExportOptions): string {
  if (!scene.bounds || scene.primitives.length === 0) throw new Error("אין ציור לייצא.");
  const style = options.style ?? "monochrome";
  const title = options.title?.trim() || "תרשים עירובין";
  const description = options.description?.trim() || "תרשים שנוצר מנתוני גאומטריה מובנים במחברת עירובין.";
  const { minX, minY, maxX, maxY } = scene.bounds;
  const viewMinX = minX - PADDING;
  const viewMinY = minY - PADDING;
  const viewWidth = maxX - minX + PADDING * 2;
  const viewHeight = maxY - minY + PADDING * 2;
  if (![viewMinX, viewMinY, viewWidth, viewHeight].every(Number.isFinite) || viewWidth <= 0 || viewHeight <= 0) {
    throw new Error("גבולות התרשים אינם מתאימים לייצוא SVG.");
  }
  const millimetersPerUnit = Math.min(CELL_MM, MAX_SIDE_MM / Math.max(viewWidth, viewHeight));
  const widthMm = viewWidth * millimetersPerUnit;
  const heightMm = viewHeight * millimetersPerUnit;
  const polygons = scene.primitives.filter((item): item is VectorPolygonPrimitive => item.kind === "polygon");
  const lines = scene.primitives.filter((item): item is VectorLinePrimitive => item.kind === "line");
  const labels = scene.primitives.filter((item): item is VectorLabelPrimitive => item.kind === "label");
  const metadataText = escapeXml(metadata(scene, options));
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="${SVG_NS}" lang="he" xml:lang="he" dir="rtl" role="img" aria-labelledby="title desc" width="${formatNumber(widthMm)}mm" height="${formatNumber(heightMm)}mm" viewBox="${formatNumber(viewMinX)} ${formatNumber(viewMinY)} ${formatNumber(viewWidth)} ${formatNumber(viewHeight)}">`,
    `<title id="title">${escapeXml(title)}</title>`,
    `<desc id="desc">${escapeXml(description)}</desc>`,
    `<metadata>${metadataText}</metadata>`,
    `<defs>${styleDefs(style)}</defs>`,
    `<g id="diagram" shape-rendering="geometricPrecision">${polygons.map((item) => polygonMarkup(item, style)).join("")}${lines.map(lineMarkup).join("")}${labels.map(labelMarkup).join("")}</g>`,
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
