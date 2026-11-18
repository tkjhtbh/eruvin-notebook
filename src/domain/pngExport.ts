/** Clipboard PNG dimensions for 300 DPI at a 150 mm long edge. */
export const WORD_PNG_LONG_EDGE = Math.round(150 / 25.4 * 300);

export function pngDimensionsForViewBox(width: number, height: number): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("מידות התרשים אינן תקינות ליצירת PNG.");
  }
  const scale = WORD_PNG_LONG_EDGE / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
