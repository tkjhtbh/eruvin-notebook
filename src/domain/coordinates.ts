export interface Point {
  x: number;
  y: number;
}

export interface Camera {
  offsetX: number;
  offsetY: number;
  cellSize: number;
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

