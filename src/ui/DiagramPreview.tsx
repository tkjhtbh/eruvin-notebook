import { CELL_TYPES } from "../domain/cellTypes";
import { computeRuns, isFullRegion } from "../domain/geometry";
import type { DiagramGeometry } from "../domain/model";

const fraction = (value: { n: number; d: number }) => value.n / value.d;

export function DiagramPreview({ geometry, className = "", showNumbers = false }: { geometry: DiagramGeometry; className?: string; showNumbers?: boolean }) {
  if (geometry.cells.length === 0) return <div className={`diagram-preview empty-preview ${className}`}>ציור ריק</div>;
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
  const width = maxX - minX;
  const height = maxY - minY;
  const patternId = `dots-${geometry.id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const runLabels = showNumbers ? [
    ...computeRuns(geometry.cells, "horizontal").filter((run) => run.length >= 2).map((run) => ({
      x: run.start + run.length / 2,
      y: run.line + 0.25,
      text: String(run.length),
    })),
    ...computeRuns(geometry.cells, "vertical").filter((run) => run.length >= 2).map((run) => ({
      x: run.line + 0.5,
      y: run.start + run.length / 2 + 0.25,
      text: String(run.length),
    })),
  ] : [];
  return (
    <svg className={`diagram-preview ${className}`} viewBox={`${minX - 0.18} ${minY - 0.18} ${width + 0.36} ${height + 0.36}`} role="img" aria-label={`תצוגה מקדימה של תרשים בן ${geometry.cells.length} משבצות`} preserveAspectRatio="xMidYMid meet">
      <defs><pattern id={patternId} width="0.22" height="0.22" patternUnits="userSpaceOnUse"><circle cx="0.11" cy="0.11" r="0.035" fill="#a34e4e" /></pattern></defs>
      {geometry.cells.flatMap((cell) => cell.regions.map((region, index) => {
        const x = cell.x + fraction(region.xStart);
        const y = cell.y + fraction(region.yStart);
        const regionWidth = fraction(region.xEnd) - fraction(region.xStart);
        const regionHeight = fraction(region.yEnd) - fraction(region.yStart);
        const color = CELL_TYPES.find((type) => type.id === region.typeId)?.color ?? "#aeb8c0";
        return <g key={`${cell.x},${cell.y}:${index}`}>
          <rect x={x} y={y} width={regionWidth} height={regionHeight} fill={color} stroke="#ffffff" strokeWidth={Math.min(width, height) * 0.012} />
          {region.typeId === "open" && <rect x={x} y={y} width={regionWidth} height={regionHeight} fill={`url(#${patternId})`} />}
          {isFullRegion(region) && <title>{region.typeId === "open" ? "פרוץ" : "בנוי"}</title>}
        </g>;
      }))}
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
