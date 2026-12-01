import type { CellRecord } from "./model";
import { isFullRegion } from "./geometry";

export interface RectangleOutline {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

/** Finds connected, complete-cell components that exactly fill a rectangular perimeter. */
export function findRectangleOutlines(cells: Iterable<CellRecord>): RectangleOutline[] {
  const byPosition = new Map<string, CellRecord>();
  for (const cell of cells) if (cell.regions.length === 1 && isFullRegion(cell.regions[0]!)) byPosition.set(`${cell.x},${cell.y}`, cell);
  const visited = new Set<string>();
  const results: RectangleOutline[] = [];

  for (const seed of byPosition.values()) {
    const seedKey = `${seed.x},${seed.y}`;
    if (visited.has(seedKey)) continue;
    const pending = [seed];
    const component: CellRecord[] = [];
    visited.add(seedKey);
    while (pending.length) {
      const cell = pending.pop()!;
      component.push(cell);
      for (const [x, y] of [[cell.x - 1, cell.y], [cell.x + 1, cell.y], [cell.x, cell.y - 1], [cell.x, cell.y + 1]]) {
        const key = `${x},${y}`;
        const neighbor = byPosition.get(key);
        if (neighbor && !visited.has(key)) { visited.add(key); pending.push(neighbor); }
      }
    }
    const minX = Math.min(...component.map((cell) => cell.x));
    const maxX = Math.max(...component.map((cell) => cell.x));
    const minY = Math.min(...component.map((cell) => cell.y));
    const maxY = Math.max(...component.map((cell) => cell.y));
    const width = maxX - minX + 1;
    const height = maxY - minY + 1;
    const expected = width >= 2 && height >= 2 ? 2 * width + 2 * height - 4 : -1;
    if (component.length !== expected) continue;
    if (component.some((cell) => cell.x !== minX && cell.x !== maxX && cell.y !== minY && cell.y !== maxY)) continue;
    // The two endpoint tiles belong to the turns, so wall length is the cells between them.
    results.push({ minX, maxX, minY, maxY, width: Math.max(0, width - 2), height: Math.max(0, height - 2) });
  }
  return results;
}
