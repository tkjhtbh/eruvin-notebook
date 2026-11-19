import type { CellRun } from "../domain/geometry";

export interface RunLabel {
  typeId: string;
  length: number;
  direction: "horizontal" | "vertical";
  centerX: number;
  centerY: number;
  side: "top" | "bottom" | "left" | "right";
}

/** Places labels for runs of at least two cells and offsets crossing directions automatically. */
export function layoutRunLabels(horizontalRuns: CellRun[], verticalRuns: CellRun[]): RunLabel[] {
  const labels: RunLabel[] = [];
  const horizontalCenters = horizontalRuns.map((run) => run.line + 0.5);
  const verticalCenters = verticalRuns.map((run) => run.line + 0.5);
  const minY = Math.min(...horizontalCenters);
  const maxY = Math.max(...horizontalCenters);
  const minX = Math.min(...verticalCenters);
  const maxX = Math.max(...verticalCenters);

  for (const run of horizontalRuns) {
    if (run.length < 2) continue;
    labels.push({
      typeId: run.typeId,
      length: run.length,
      direction: "horizontal",
      centerX: run.start + run.length / 2,
      centerY: run.line + 0.5,
      side: run.line + 0.5 - minY <= maxY - (run.line + 0.5) ? "top" : "bottom",
    });
  }

  for (const run of verticalRuns) {
    if (run.length < 2) continue;
    labels.push({
      typeId: run.typeId,
      length: run.length,
      direction: "vertical",
      centerX: run.line + 0.5,
      centerY: run.start + run.length / 2,
      side: run.line + 0.5 - minX <= maxX - (run.line + 0.5) ? "left" : "right",
    });
  }
  return labels;
}
