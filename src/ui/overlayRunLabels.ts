import type { CellRecord, OverlayCell } from "../domain/model";
import { isFullRegion } from "../domain/geometry";

export interface OverlayRunLabel {
  length: number;
  centerX: number;
  centerY: number;
  normalX: number;
  normalY: number;
}

/** Finds diagonal runs and includes aligned full cells where a diagonal meets a straight run. */
export function layoutOverlayRunLabels(cells: OverlayCell[], straightCells: CellRecord[] = []): OverlayRunLabel[] {
  const groups = new Map<string, { typeId: string; angle: number; line: number; positions: number[] }>();
  for (const cell of cells) {
    let angle = ((cell.angle % Math.PI) + Math.PI) % Math.PI;
    if (angle >= Math.PI - 0.001) angle = 0;
    const directionX = Math.cos(angle);
    const directionY = Math.sin(angle);
    const position = cell.x * directionX + cell.y * directionY;
    const line = -cell.x * directionY + cell.y * directionX;
    const key = cell.typeId + ":" + Math.round(angle * 1000) + ":" + Math.round(line * 20);
    const group = groups.get(key) ?? { typeId: cell.typeId, angle, line, positions: [] };
    group.positions.push(position);
    groups.set(key, group);
  }

  const labels: OverlayRunLabel[] = [];
  for (const group of groups.values()) {
    const overlayPositions = [...group.positions].sort((a, b) => a - b);
    if (overlayPositions.length === 0) continue;
    const low = overlayPositions[0]! - 1.45;
    const high = overlayPositions[overlayPositions.length - 1]! + 1.45;
    const cosine = Math.cos(group.angle);
    const sine = Math.sin(group.angle);
    const positions = [...overlayPositions];
    for (const cell of straightCells) {
      const region = cell.regions.length === 1 && isFullRegion(cell.regions[0]!) ? cell.regions[0]! : undefined;
      if (!region || region.typeId !== group.typeId) continue;
      const x = cell.x + 0.5;
      const y = cell.y + 0.5;
      const position = x * cosine + y * sine;
      const line = -x * sine + y * cosine;
      if (position >= low && position <= high && Math.abs(line - group.line) <= 0.16) positions.push(position);
    }
    const ordered = positions.sort((a, b) => a - b).filter((position, index, all) => index === 0 || Math.abs(position - all[index - 1]!) > 0.1);
    let start = ordered[0]!;
    let previous = start;
    let runLength = 1;
    const addRun = (end: number, length: number) => {
      if (length < 2) return;
      const centerPosition = (start + end) / 2;
      labels.push({
        length,
        centerX: centerPosition * cosine - group.line * sine,
        centerY: centerPosition * sine + group.line * cosine,
        normalX: -sine,
        normalY: cosine,
      });
    };
    for (const position of ordered.slice(1)) {
      if (position - previous > 1.55) {
        addRun(previous, runLength);
        start = position;
        runLength = 1;
      } else runLength++;
      previous = position;
    }
    addRun(previous, runLength);
  }
  return labels;
}
