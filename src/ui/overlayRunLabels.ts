import type { OverlayCell } from "../domain/model";

export interface OverlayRunLabel {
  length: number;
  centerX: number;
  centerY: number;
  normalX: number;
  normalY: number;
}

/** Finds straight, adjacent runs in the separate rotated-cell layer. */
export function layoutOverlayRunLabels(cells: OverlayCell[]): OverlayRunLabel[] {
  const groups = new Map<string, { angle: number; line: number; positions: number[] }>();
  for (const cell of cells) {
    // Treat opposite directions as the same line orientation.
    let angle = ((cell.angle % Math.PI) + Math.PI) % Math.PI;
    if (angle >= Math.PI - 0.001) angle = 0;
    const directionX = Math.cos(angle);
    const directionY = Math.sin(angle);
    const position = cell.x * directionX + cell.y * directionY;
    const line = -cell.x * directionY + cell.y * directionX;
    const key = `${cell.typeId}:${Math.round(angle * 1000)}:${Math.round(line * 20)}`;
    const group = groups.get(key) ?? { angle, line, positions: [] };
    group.positions.push(position);
    groups.set(key, group);
  }

  const labels: OverlayRunLabel[] = [];
  for (const group of groups.values()) {
    const positions = [...group.positions].sort((a, b) => a - b).filter((position, index, all) => index === 0 || Math.abs(position - all[index - 1]!) > 0.1);
    if (positions.length === 0) continue;
    let start = positions[0];
    let previous = start;
    const addRun = (end: number) => {
      const length = Math.round(end - start) + 1;
      if (length < 2) return;
      const centerPosition = (start + end) / 2;
      const centerX = centerPosition * Math.cos(group.angle) - group.line * Math.sin(group.angle);
      const centerY = centerPosition * Math.sin(group.angle) + group.line * Math.cos(group.angle);
      labels.push({ length, centerX, centerY, normalX: -Math.sin(group.angle), normalY: Math.cos(group.angle) });
    };
    for (const position of positions.slice(1)) {
      if (position - previous > 1.35) {
        addRun(previous);
        start = position;
      }
      previous = position;
    }
    if (start !== undefined && previous !== undefined) addRun(previous);
  }
  return labels;
}
