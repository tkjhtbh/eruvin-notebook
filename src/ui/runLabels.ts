import type { CellRun } from "../domain/geometry";

export interface RunLabel {
  typeId: string;
  length: number;
  direction: "horizontal" | "vertical";
  centerX: number;
  centerY: number;
  side: "top" | "bottom" | "left" | "right";
}

export function visibleRunLabels(horizontalRuns: CellRun[], verticalRuns: CellRun[]): { horizontal: CellRun[]; vertical: CellRun[] } {
  const epsilon = 1e-8;
  const horizontalSpan = horizontalRuns.length ? Math.max(...horizontalRuns.map((run) => run.start + run.length)) - Math.min(...horizontalRuns.map((run) => run.start)) : 0;
  const verticalSpan = verticalRuns.length ? Math.max(...verticalRuns.map((run) => run.start + run.length)) - Math.min(...verticalRuns.map((run) => run.start)) : 0;
  const preferHorizontal = horizontalSpan >= verticalSpan;
  const horizontal = horizontalRuns.filter((run) => {
    if (run.length > 1) return true;
    if (run.length <= 0) return false;
    const x = run.start + run.length / 2;
    const y = run.line + 0.5;
    if (verticalRuns.some((candidate) => candidate.length > 1 && candidate.typeId === run.typeId && Math.abs(candidate.line + 0.5 - x) < epsilon && y >= candidate.start - epsilon && y <= candidate.start + candidate.length + epsilon)) return false;
    const crossingSingle = verticalRuns.some((candidate) => candidate.length <= 1 && candidate.typeId === run.typeId && Math.abs(candidate.line + 0.5 - x) < epsilon && Math.abs(candidate.start + candidate.length / 2 - y) < epsilon);
    return !crossingSingle || preferHorizontal;
  });
  const vertical = verticalRuns.filter((run) => {
    if (run.length > 1) return true;
    if (run.length <= 0) return false;
    const x = run.line + 0.5;
    const y = run.start + run.length / 2;
    if (horizontalRuns.some((candidate) => candidate.length > 1 && candidate.typeId === run.typeId && Math.abs(candidate.line + 0.5 - y) < epsilon && x >= candidate.start - epsilon && x <= candidate.start + candidate.length + epsilon)) return false;
    const crossingSingle = horizontalRuns.some((candidate) => candidate.length <= 1 && candidate.typeId === run.typeId && Math.abs(candidate.line + 0.5 - y) < epsilon && Math.abs(candidate.start + candidate.length / 2 - x) < epsilon);
    return !crossingSingle || !preferHorizontal;
  });
  return { horizontal, vertical };
}

/** Places one length label per contiguous run without duplicate single-cell labels across axes. */
export function layoutRunLabels(horizontalRuns: CellRun[], verticalRuns: CellRun[]): RunLabel[] {
  const labels: RunLabel[] = [];
  const visible = visibleRunLabels(horizontalRuns, verticalRuns);
  const horizontalCenters = visible.horizontal.map((run) => run.line + 0.5);
  const verticalCenters = visible.vertical.map((run) => run.line + 0.5);
  const minY = Math.min(...horizontalCenters);
  const maxY = Math.max(...horizontalCenters);
  const minX = Math.min(...verticalCenters);
  const maxX = Math.max(...verticalCenters);

  for (const run of visible.horizontal) {
    const side = run.line + 0.5 - minY <= maxY - (run.line + 0.5) ? "top" : "bottom";
    labels.push({
      typeId: run.typeId,
      length: run.length,
      direction: "horizontal",
      centerX: run.start + run.length / 2,
      centerY: side === "top" ? run.line - 0.25 : run.line + 1.25,
      side,
    });
  }

  for (const run of visible.vertical) {
    const side = run.line + 0.5 - minX <= maxX - (run.line + 0.5) ? "left" : "right";
    labels.push({
      typeId: run.typeId,
      length: run.length,
      direction: "vertical",
      centerX: side === "left" ? run.line - 0.25 : run.line + 1.25,
      centerY: run.start + run.length / 2,
      side,
    });
  }
  return labels;
}
