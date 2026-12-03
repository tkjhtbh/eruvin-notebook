import { dimensionLabels, visibleRunLabels } from "../domain/dimensionLabels";
import type { CellRun } from "../domain/geometry";
import type { CellRecord } from "../domain/model";

export { visibleRunLabels };

export interface RunLabel {
  typeId: string;
  length: number;
  direction: "horizontal" | "vertical";
  centerX: number;
  centerY: number;
  side: "top" | "bottom" | "left" | "right";
}

function toBoardLabel(run: CellRun, direction: "horizontal" | "vertical", side: RunLabel["side"], along = run.start + run.length / 2): RunLabel {
  if (direction === "horizontal") {
    return { typeId: run.typeId, length: run.length, direction, centerX: along, centerY: side === "top" ? run.line - 0.25 : run.line + 1.25, side };
  }
  return { typeId: run.typeId, length: run.length, direction, centerX: side === "left" ? run.line - 0.25 : run.line + 1.25, centerY: along, side };
}

/**
 * Places one length label per contiguous run, outside the run's own drawing.
 * With `cells` the side is chosen per connected drawing (D-090); without it the
 * runs are treated as one drawing (kept for callers that only have runs).
 */
export function layoutRunLabels(horizontalRuns: CellRun[], verticalRuns: CellRun[], cells?: CellRecord[]): RunLabel[] {
  if (cells?.length) {
    return dimensionLabels(cells, { horizontalRuns, verticalRuns }).map((label) => toBoardLabel(label.run, label.direction, label.side, label.along));
  }
  const visible = visibleRunLabels(horizontalRuns, verticalRuns);
  const minY = Math.min(...visible.horizontal.map((run) => run.line));
  const maxY = Math.max(...visible.horizontal.map((run) => run.line));
  const minX = Math.min(...visible.vertical.map((run) => run.line));
  const maxX = Math.max(...visible.vertical.map((run) => run.line));
  return [
    ...visible.horizontal.map((run) => toBoardLabel(run, "horizontal", run.line - minY <= maxY - run.line ? "top" : "bottom")),
    ...visible.vertical.map((run) => toBoardLabel(run, "vertical", run.line - minX <= maxX - run.line ? "left" : "right")),
  ];
}

/**
 * Moves board labels from outside the run to the middle of the run's own cells (note 3).
 * The outside label sits 0.25 cells beyond the run line on the top/left side and 1.25 on the
 * bottom/right side, so the centre of the cell row is 0.75 cells inward from the label.
 * Export keeps the outside labels; only the on-board canvas uses this helper.
 */
export function toInsideCellLabels(labels: RunLabel[]): RunLabel[] {
  return labels.map((label) => {
    const inward = label.side === "top" || label.side === "left" ? 0.75 : -0.75;
    return label.direction === "horizontal"
      ? { ...label, centerY: label.centerY + inward }
      : { ...label, centerX: label.centerX + inward };
  });
}
