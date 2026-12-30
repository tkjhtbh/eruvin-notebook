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
  /** Present only on a run that is not a whole square thick (D-173). */
  thickness?: number;
}

function toBoardLabel(run: CellRun, direction: "horizontal" | "vertical", side: RunLabel["side"], along = run.start + run.length / 2): RunLabel {
  const thin = run.thickness === undefined ? {} : { thickness: run.thickness };
  if (direction === "horizontal") {
    return { ...thin, typeId: run.typeId, length: run.length, direction, centerX: along, centerY: side === "top" ? run.line - 0.25 : run.line + 1.25, side };
  }
  return { ...thin, typeId: run.typeId, length: run.length, direction, centerX: side === "left" ? run.line - 0.25 : run.line + 1.25, centerY: along, side };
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

/**
 * Labels for the board. Usually inside the run; a number that would hide a narrow run
 * (a few tefachim) is put just beside it instead (D-173).
 */
export function placeBoardLabels(labels: RunLabel[], cellSize: number): RunLabel[] {
  return toInsideCellLabels(labels).map((label) => {
    const thickness = label.thickness ?? 1;
    if (label.length >= 1 && thickness === 1) return label;
    const [width, height] = label.direction === "horizontal" ? [label.length, thickness] : [thickness, label.length];
    if (width * cellSize >= 30 && height * cellSize >= 20) return label;
    const sign = label.side === "top" || label.side === "left" ? -1 : 1;
    return label.direction === "horizontal"
      ? { ...label, centerY: label.centerY + sign * (thickness / 2 + 10 / cellSize) }
      : { ...label, centerX: label.centerX + sign * (thickness / 2 + 16 / cellSize) };
  });
}
