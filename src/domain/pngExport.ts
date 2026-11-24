/** Clipboard PNG dimensions for 300 DPI at a 150 mm long edge. */
export const WORD_PNG_LONG_EDGE = Math.round(150 / 25.4 * 300);

export type PngBackground = "white" | "transparent";

export interface PngCanvasBackground {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, width: number, height: number): void;
}

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const PIXELS_PER_METER_300_DPI = 11_811;

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint32(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value >>> 24;
  target[offset + 1] = value >>> 16;
  target[offset + 2] = value >>> 8;
  target[offset + 3] = value;
}

function readUint32(source: Uint8Array, offset: number): number {
  return (((source[offset]! << 24) >>> 0) + (source[offset + 1]! << 16) + (source[offset + 2]! << 8) + source[offset + 3]!) >>> 0;
}

function physChunk(): Uint8Array {
  const bytes = new Uint8Array(21);
  writeUint32(bytes, 0, 9);
  bytes.set([112, 72, 89, 115], 4); // pHYs
  writeUint32(bytes, 8, PIXELS_PER_METER_300_DPI);
  writeUint32(bytes, 12, PIXELS_PER_METER_300_DPI);
  bytes[16] = 1; // pixels per meter
  writeUint32(bytes, 17, crc32(bytes.subarray(4, 17)));
  return bytes;
}

/** Adds or replaces PNG pHYs metadata so image editors see a 300 DPI print target. */
export function setPng300DpiMetadata(png: Uint8Array): Uint8Array {
  if (png.length < 20 || PNG_SIGNATURE.some((byte, index) => png[index] !== byte)) throw new Error("קובץ ה-PNG שנוצר אינו תקין.");
  const chunks: Uint8Array[] = [png.subarray(0, 8)];
  let position = 8;
  let inserted = false;
  while (position + 12 <= png.length) {
    const length = readUint32(png, position);
    const end = position + length + 12;
    if (end > png.length) throw new Error("קובץ ה-PNG שנוצר פגום.");
    const type = String.fromCharCode(...png.subarray(position + 4, position + 8));
    if (type === "pHYs") {
      if (!inserted) chunks.push(physChunk());
      inserted = true;
    } else {
      if (type === "IDAT" && !inserted) { chunks.push(physChunk()); inserted = true; }
      chunks.push(png.subarray(position, end));
    }
    position = end;
  }
  if (position !== png.length || !inserted) throw new Error("קובץ ה-PNG שנוצר חסר נתוני תמונה.");
  const result = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let outputPosition = 0;
  for (const chunk of chunks) { result.set(chunk, outputPosition); outputPosition += chunk.length; }
  return result;
}

export function paintPngBackground(context: PngCanvasBackground, width: number, height: number, background: PngBackground): void {
  if (background === "transparent") return;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
}

export function pngDimensionsForViewBox(width: number, height: number, physicalLongEdgeMm = 150): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || !Number.isFinite(physicalLongEdgeMm) || physicalLongEdgeMm <= 0) {
    throw new Error("מידות התרשים אינן תקינות ליצירת PNG.");
  }
  const pixelsAt300Dpi = Math.round(physicalLongEdgeMm / 25.4 * 300);
  const scale = pixelsAt300Dpi / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
