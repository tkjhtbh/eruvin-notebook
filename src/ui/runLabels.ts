import type { CellRun } from "../domain/geometry";

export interface RunLabel {
  typeId: string;
  length: number;
  direction: "horizontal" | "vertical";
  centerX: number;
  centerY: number;
  side: "top" | "bottom";
}

/** Places labels for runs of at least two cells and offsets crossing directions automatically. */
export function layoutRunLabels(horizontalRuns: CellRun[], verticalRuns: CellRun[]): RunLabel[] {
  const labels: RunLabel[] = [];

  for (const run of horizontalRuns) {
    if (run.length < 2) continue;
    labels.push({
      typeId: run.typeId,
      length: run.length,
      direction: "horizontal",
      centerX: run.start + run.length / 2,
      centerY: run.line + 0.5,
      side: "top",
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
      side: "bottom",
    });
  }
  return labels;
}
