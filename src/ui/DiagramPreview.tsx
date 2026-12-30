import { memo } from "react";
import { arrowHead, arrowHeadSize, outlinePoints, strokeBodyWidth, strokeDashPattern } from "../domain/freeStrokes";
import { CELL_TYPES, hasOpenBackground } from "../domain/cellTypes";
import { BEAM_COLOR, BEAM_WIDTH, beamLines, doorframeShapes, FRAME_LINE_WIDTH, FRAME_POST_RADIUS } from "../domain/tzuratHapetach";
import { computeRuns, cornerCellKeys, isFullRegion, openCornerCellKeys } from "../domain/geometry";
import { formatLength } from "../domain/lengthFormat";
import type { DiagramGeometry } from "../domain/model";
import { visibleRunLabels } from "./runLabels";
import { analyzeDiagonals, jointIsBuiltCorner, jointPolygon, pieceCorners } from "../domain/diagonals";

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
  // Diagonals (D-126): same corners and counting as on the board.
  const diagonals = analyzeDiagonals(geometry.cells, geometry.overlayCells ?? []);
  const jointShapes = diagonals.joints.map((joint) => ({ joint, points: jointPolygon(joint) }));
  for (const point of [...diagonals.visible.flatMap(pieceCorners), ...jointShapes.flatMap((item) => item.points)]) { minX = Math.min(minX, point.x); minY = Math.min(minY, point.y); maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y); }
  for (const item of geometry.annotations ?? []) { minX = Math.min(minX, item.x); minY = Math.min(minY, item.y - item.fontSize / 32); maxX = Math.max(maxX, item.x + item.text.length * item.fontSize / 32 * 0.28); maxY = Math.max(maxY, item.y + item.fontSize / 32 * 1.25); }
  // Free strokes (D-104) widen the picture too; their width is in pixels, so 32 px = one cell.
  for (const stroke of geometry.strokes ?? []) for (const point of stroke.points) { const pad = stroke.width / 64; minX = Math.min(minX, point.x - pad); minY = Math.min(minY, point.y - pad); maxX = Math.max(maxX, point.x + pad); maxY = Math.max(maxY, point.y + pad); }
  const width = maxX - minX;
  const height = maxY - minY;
  const patternId = `dots-${geometry.id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const corners = cornerCellKeys(diagonals.effectiveCells);
  const openCorners = openCornerCellKeys(diagonals.effectiveCells);
  const runs = showNumbers ? visibleRunLabels(computeRuns(diagonals.effectiveCells, "horizontal"), computeRuns(diagonals.effectiveCells, "vertical")) : undefined;
  const runLabels = runs ? [
    ...runs.horizontal.map((run) => ({
      x: run.start + run.length / 2,
      y: run.line + 0.25,
      text: formatLength(run.length),
    })),
    ...runs.vertical.map((run) => ({
      x: run.line + 0.5,
      y: run.start + run.length / 2 + 0.25,
      text: formatLength(run.length),
    })),
    ...diagonals.sides.map((side) => ({ x: (side.start.x + side.end.x) / 2, y: (side.start.y + side.end.y) / 2, text: String(side.length) })),
  ] : [];
  const frames = doorframeShapes(geometry.cells, diagonals);
  const polygonPoints = (points: Array<{ x: number; y: number }>) => points.map((point) => `${point.x},${point.y}`).join(" ");
  return (
    <svg className={`diagram-preview ${className}`} viewBox={`${minX - 0.18} ${minY - 0.18} ${width + 0.36} ${height + 0.36}`} role="img" aria-label={`תצוגה מקדימה של תרשים בן ${geometry.cells.length} משבצות`} preserveAspectRatio="xMidYMid meet">
      <defs><pattern id={patternId} width="0.22" height="0.22" patternUnits="userSpaceOnUse"><circle cx="0.11" cy="0.11" r="0.035" fill="#667176" /></pattern></defs>
      {diagonals.visible.map((item) => {
        const color = CELL_TYPES.find((type) => type.id === item.typeId)?.color ?? "#536579";
        const points = polygonPoints(pieceCorners(item));
        return <g key={item.id}><polygon points={points} fill={color} stroke="#344858" strokeWidth={Math.min(width, height) * 0.012} />{hasOpenBackground(item.typeId) && <polygon points={points} fill={`url(#${patternId})`} />}</g>;
      })}
      {geometry.cells.filter((cell) => !diagonals.gridJointKeys.has(`${cell.x},${cell.y}`)).flatMap((cell) => cell.regions.map((region, index) => {
        const x = cell.x + fraction(region.xStart);
        const y = cell.y + fraction(region.yStart);
        const regionWidth = fraction(region.xEnd) - fraction(region.xStart);
        const regionHeight = fraction(region.yEnd) - fraction(region.yStart);
        const isCorner = corners.has(`${cell.x},${cell.y}`);
        const color = isCorner ? "#25292d" : CELL_TYPES.find((type) => type.id === region.typeId)?.color ?? "#aeb8c0";
        return <g key={`${cell.x},${cell.y}:${index}`}>
          <rect x={x} y={y} width={regionWidth} height={regionHeight} fill={color} stroke="#435363" strokeWidth="0.025" />
          {hasOpenBackground(region.typeId) && !isCorner && <rect x={x} y={y} width={regionWidth} height={regionHeight} fill={`url(#${patternId})`} />}
          {region.typeId === "open" && openCorners.has(`${cell.x},${cell.y}`) && <path d={`M ${x + regionWidth * 0.25} ${y + regionHeight * 0.25} L ${x + regionWidth * 0.75} ${y + regionHeight * 0.75} M ${x + regionWidth * 0.75} ${y + regionHeight * 0.25} L ${x + regionWidth * 0.25} ${y + regionHeight * 0.75}`} fill="none" stroke="#46545b" strokeOpacity=".82" strokeWidth={Math.min(width, height) * 0.035} strokeLinecap="round" />}
          {isFullRegion(region) && <title>{CELL_TYPES.find((type) => type.id === region.typeId)?.label}</title>}
        </g>;
      }))}
      {jointShapes.map(({ joint, points }, index) => {
        const dark = joint.cellKey ? corners.has(joint.cellKey) : jointIsBuiltCorner(joint);
        const typeId = joint.cellKey ? geometry.cells.find((cell) => `${cell.x},${cell.y}` === joint.cellKey)?.regions[0]?.typeId : "open";
        return <polygon key={`joint-${index}`} points={polygonPoints(points)} fill={dark ? "#25292d" : CELL_TYPES.find((type) => type.id === typeId)?.color ?? "#aeb8c0"} />;
      })}
      {beamLines(geometry.cells, diagonals).map((line, index) => <line key={`beam-${index}`} {...line} stroke={BEAM_COLOR} strokeWidth={BEAM_WIDTH} />)}
      {frames.lines.map((line, index) => <line key={`frame-${index}`} {...line} stroke="#1f2a35" strokeWidth={FRAME_LINE_WIDTH} />)}
      {frames.posts.map((post, index) => <circle key={`post-${index}`} cx={post.x} cy={post.y} r={FRAME_POST_RADIUS} fill="#1f2a35" />)}
      {(geometry.annotations ?? []).map((item) => <text key={item.id} x={item.x} y={item.y} fill={item.color} fontSize={item.fontSize / 32} fontWeight={item.bold ? 700 : 400} fontStyle={item.italic ? "italic" : "normal"} textDecoration={item.underline ? "underline" : "none"}>{item.text}</text>)}
      {(geometry.strokes ?? []).map((stroke) => {
        const common = { fill: "none", stroke: stroke.color, strokeWidth: stroke.width / 32, strokeOpacity: stroke.kind === "marker" ? 0.4 : 1, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
        if (stroke.points.length === 1) return <circle key={stroke.id} cx={stroke.points[0].x} cy={stroke.points[0].y} r={stroke.width / 64} fill={stroke.color} opacity={common.strokeOpacity} />;
        const joined = (points: readonly { x: number; y: number }[]) => points.map((point) => `${point.x},${point.y}`).join(" ");
        const line = joined(outlinePoints(stroke));
        const head = stroke.arrow ? arrowHead(stroke.points, arrowHeadSize(stroke.width) / 32) : undefined;
        const dash = stroke.dashed ? strokeDashPattern(stroke.width).map((length) => length / 32).join(" ") : undefined;
        const body = strokeBodyWidth(stroke);
        return <g key={stroke.id}>
          <polyline {...common} strokeDasharray={dash} points={line} />
          {head && <polyline {...common} points={joined(head)} />}
          {body >= 1 && <>
            {head && <polyline {...common} stroke={stroke.fill} strokeWidth={body / 32} points={joined(head)} />}
            <polyline {...common} stroke={stroke.fill} strokeWidth={body / 32} strokeDasharray={dash} points={line} />
          </>}
        </g>;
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
