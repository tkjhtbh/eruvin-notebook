import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const size = 64;
const pixels = Buffer.alloc((size * 4 + 1) * size);
const set = (x, y, rgba) => {
  if (x < 0 || x >= size || y < 0 || y >= size) return;
  const offset = y * (size * 4 + 1) + 1 + x * 4;
  pixels.set(rgba, offset);
};
const rect = (x0, y0, x1, y1, color) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, color);
};
const line = (x0, y0, x1, y1, color, thickness = 2) => {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + (x1 - x0) * i / steps);
    const y = Math.round(y0 + (y1 - y0) * i / steps);
    rect(x - Math.floor(thickness / 2), y - Math.floor(thickness / 2), x + Math.ceil(thickness / 2), y + Math.ceil(thickness / 2), color);
  }
};
for (let y = 0; y < size; y++) pixels[y * (size * 4 + 1)] = 0;
rect(0, 0, size, size, [49, 91, 120, 255]);
const light = [255, 255, 255, 255];
const built = [226, 237, 244, 255];
// Three connected cells with a clear enclosure outline.
rect(12, 15, 28, 31, built);
rect(28, 15, 44, 31, light);
rect(12, 31, 28, 47, light);
rect(28, 31, 44, 47, built);
for (let x = 12; x <= 44; x++) { set(x, 15, light); set(x, 47, light); }
for (let y = 15; y <= 47; y++) { set(12, y, light); set(44, y, light); }
line(28, 15, 28, 47, [49, 91, 120, 255], 1);
line(12, 31, 44, 31, [49, 91, 120, 255], 1);

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
const crc32 = (buffer) => {
  let c = 0xffffffff;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
header[8] = 8; header[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(pixels)),
  chunk("IEND", Buffer.alloc(0)),
]);
mkdirSync("public/icon", { recursive: true });
writeFileSync("public/icon/icon.png", png);
