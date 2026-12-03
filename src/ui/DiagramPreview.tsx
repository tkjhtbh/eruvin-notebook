import { memo } from "react";
import { CELL_TYPES } from "../domain/cellTypes";
import { computeRuns, cornerCellKeys, isFullRegion, openCornerCellKeys } from "../domain/geometry";
import type { DiagramGeometry } from "../domain/model";
import { visibleRunLabels } from "./runLabels";

const fraction = (value: { n: number; d: number }) => value.n / value.d;

function DiagramPreviewComponent({ geometry, className = "", showNumbers = false }: { geometry: DiagramGeometry; className?: string; showNumbers?: boolean }) {
  if (geometry.cells.length === 0 && !geometry.overlayCells?.length && !geometry.annotations?.length && !geometry.strokes?.length) return <div className={`diagram-preview empty-preview ${className}`}>ציור ריק</div>;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const cell of geometry.cells) {
    minX = Math.min(minX, cell.x);
    minY = Math.min(minY, cell.y);
    maxX = Math.max(maxX, cell.x + 1);
    maxY = Math.max(maxY, cell.y + 1);
  }
  for (const item of geometry.overlayCells ?? []) { minX = Math.min(minX, item.x - 0.71); minY = Math.min(minY, item.y - 0.71); maxX = Math.max(maxX, item.x + 0.71); maxY = Math.max(maxY, item.y + 0.71); }
  for (const item of geometry.annotations ?? []) { minX = Math.min(minX, item.x); minY = Math.min(minY, item.y - item.fontSize / 32); maxX = Math.max(maxX, item.x + item.text.length * item.fontSize / 32 * 0.28); maxY = Math.max(maxY, item.y + item.fontSize / 32 * 1.25); }
  // Free strokes (D-104) widen the picture too; their width is in pixels, so 32 px = one cell.
  for (const stroke of geometry.strokes ?? []) for (const point of stroke.points) { const pad = stroke.width / 64; minX = Math.min(minX, point.x - pad); minY = Math.min(minY, point.y - pad); maxX = Math.max(maxX, point.x + pad); maxY = Math.max(maxY, point.y + pad); }
  const width = maxX - minX;
  const height = maxY - minY;
  const patternId = `dots-${geometry.id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const corners = cornerCellKeys(geometry.cells);
  const openCorners = openCornerCellKeys(geometry.cells);
  const runs = showNumbers ? visibleRunLabels(computeRuns(geometry.cells, "horizontal"), computeRuns(geometry.cells, "vertical")) : undefined;
  const runLabels = runs ? [
    ...runs.horizontal.map((run) => ({
      x: run.start + run.length / 2,
      y: run.line + 0.25,
      text: String(run.length),
    })),
    ...runs.vertical.map((run) => ({
      x: run.line + 0.5,
      y: run.start + run.length / 2 + 0.25,
      text: String(run.length),
    })),
  ] : [];
  return (
    <svg className={`diagram-preview ${className}`} viewBox={`${minX - 0.18} ${minY - 0.18} ${width + 0.36} ${height + 0.36}`} role="img" aria-label={`תצוגה מקדימה של תרשים בן ${geometry.cells.length} משבצות`} preserveAspectRatio="xMidYMid meet">
      <defs><pattern id={patternId} width="0.22" height="0.22" patternUnits="userSpaceOnUse"><circle cx="0.11" cy="0.11" r="0.035" fill="#667176" /></pattern></defs>
      {geometry.cells.flatMap((cell) => cell.regions.map((region, index) => {
        const x = cell.x + fraction(region.xStart);
        const y = cell.y + fraction(region.yStart);
        const regionWidth = fraction(region.xEnd) - fraction(region.xStart);
        const regionHeight = fraction(region.yEnd) - fraction(region.yStart);
        const isCorner = corners.has(`${cell.x},${cell.y}`);
        const color = isCorner ? "#25292d" : CELL_TYPES.find((type) => type.id === region.typeId)?.color ?? "#aeb8c0";
        return <g key={`${cell.x},${cell.y}:${index}`}>
          <rect x={x} y={y} width={regionWidth} height={regionHeight} fill={color} stroke="#435363" strokeWidth="0.025" />
          {region.typeId === "open" && !isCorner && <rect x={x} y={y} width={regionWidth} height={regionHeight} fill={`url(#${patternId})`} />}
          {region.typeId === "open" && openCorners.has(`${cell.x},${cell.y}`) && <path d={`M ${x + regionWidth * 0.25} ${y + regionHeight * 0.25} L ${x + regionWidth * 0.75} ${y + regionHeight * 0.75} M ${x + regionWidth * 0.75} ${y + regionHeight * 0.25} L ${x + regionWidth * 0.25} ${y + regionHeight * 0.75}`} fill="none" stroke="#46545b" strokeOpacity=".82" strokeWidth={Math.min(width, height) * 0.035} strokeLinecap="round" />}
          {isFullRegion(region) && <title>{region.typeId === "open" ? "פרוץ" : "בנוי"}</title>}
        </g>;
      }))}
      {(geometry.overlayCells ?? []).map((item) => {
        const color = CELL_TYPES.find((type) => type.id === item.typeId)?.color ?? "#536579";
        return <g key={item.id} transform={`rotate(${item.angle * 180 / Math.PI} ${item.x} ${item.y})`}><rect x={item.x - 0.5} y={item.y - 0.5} width="1" height="1" fill={color} stroke="#344858" strokeWidth={Math.min(width, height) * 0.012} />{item.typeId === "open" && <rect x={item.x - 0.5} y={item.y - 0.5} width="1" height="1" fill={`url(#${patternId})`} />}</g>;
      })}
      {(geometry.annotations ?? []).map((item) => <text key={item.id} x={item.x} y={item.y} fill={item.color} fontSize={item.fontSize / 32} fontWeight={item.bold ? 700 : 400} fontStyle={item.italic ? "italic" : "normal"} textDecoration={item.underline ? "underline" : "none"}>{item.text}</text>)}
      {(geometry.strokes ?? []).map((stroke) => {
        const common = { fill: "none", stroke: stroke.color, strokeWidth: stroke.width / 32, strokeOpacity: stroke.kind === "marker" ? 0.4 : 1, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
        return stroke.points.length === 1
          ? <circle key={stroke.id} cx={stroke.points[0].x} cy={stroke.points[0].y} r={stroke.width / 64} fill={stroke.color} opacity={common.strokeOpacity} />
          : <polyline key={stroke.id} {...common} points={stroke.points.map((point) => `${point.x},${point.y}`).join(" ")} />;
      })}
      {runLabels.map((label, index) => {
        const labelWidth = Math.max(0.34, label.text.length * 0.22 + 0.12);
        return <g key={`run-label-${index}`} aria-hidden="true">
          <rect x={label.x - labelWidth / 2} y={label.y - 0.16} width={labelWidth} height="0.32" rx="0.08" fill="#ffffff" stroke="#35434e" strokeWidth="0.025" />
          <text x={label.x} y={label.y + 0.005} textAnchor="middle" dominantBaseline="central" fontFamily="Arial, sans-serif" fontSize="0.22" fontWeight="700" fill="#1e2a33">{label.text}</text>
        </g>;
      })}
    </svg>
  );
}

export const DiagramPreview = memo(DiagramPreviewComponent);
