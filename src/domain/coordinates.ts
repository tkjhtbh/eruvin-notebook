export interface Point {
  x: number;
  y: number;
}

export interface Camera {
  offsetX: number;
  offsetY: number;
  cellSize: number;
}

export type DragDirection = "horizontal" | "vertical" | "free";

/** Corrects small axis drift, then returns free motion as soon as a real tilt is visible. */
export function chooseDragDirection(start: Point, current: Point, cellSize: number): DragDirection | undefined {
  const dx = Math.abs(current.x - start.x);
  const dy = Math.abs(current.y - start.y);
  const major = Math.max(dx, dy);
  if (major < cellSize * 0.75) return undefined;
  if (dx >= dy * 1.45) return "horizontal";
  if (dy >= dx * 1.45) return "vertical";
  return "free";
}

export function constrainCellToDragDirection(origin: Point, point: Point, direction: DragDirection): Point {
  if (direction === "horizontal") return { x: point.x, y: origin.y };
  if (direction === "vertical") return { x: origin.x, y: point.y };
  return point;
}

/** Converts an integer world cell coordinate to a canvas point. */
export function worldToScreen(point: Point, camera: Camera): Point {
  return {
    x: point.x * camera.cellSize + camera.offsetX,
    y: point.y * camera.cellSize + camera.offsetY,
  };
}

/** Converts a canvas point to the cell containing it, including negative coordinates. */
export function screenToWorld(point: Point, camera: Camera): Point {
  return {
    x: Math.floor((point.x - camera.offsetX) / camera.cellSize),
    y: Math.floor((point.y - camera.offsetY) / camera.cellSize),
  };
}

export function cellKey(point: Point): string {
  return `${point.x},${point.y}`;
}

