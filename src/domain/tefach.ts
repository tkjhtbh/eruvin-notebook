import type { CellTypeId } from "./cellTypes";
import type { Point } from "./coordinates";
import { compareFractions, normalizeCellRegions } from "./geometry";
import { TEFACHIM_IN_AMAH as SIZE } from "./lengthFormat";
import { fullCell, type CellRecord, type Fraction, type SubCellRegion } from "./model";

/** An inclusive rectangle in tefach coordinates (board units times six). */
export interface TefachRect { minX: number; maxX: number; minY: number; maxY: number }

type Axis = "horizontal" | "vertical";
/** One straight part of a drag. `band` is the row (or column) it runs in, counted in units of the wall's thickness. */
interface Leg { axis: Axis; band: number; from: number; to?: number }

/** A drag in tefachim mode: the length stops at any tefach, the thickness is a whole amah (6) or one tefach (1). */
export interface TefachStroke { start: Point; thickness: number; legs: Leg[] }

/** How far (in tefachim) the pointer must leave the wall before the wall turns a corner. */
const TURN_DISTANCE = 3;

const part = (n: number): Fraction => ({ n, d: SIZE });
const smaller = (a: Fraction, b: Fraction) => compareFractions(a, b) <= 0 ? a : b;
const larger = (a: Fraction, b: Fraction) => compareFractions(a, b) >= 0 ? a : b;

/** The parts of `region` outside the rectangle [x0,x1]×[y0,y1] (up to four rectangles). */
function subtract(region: SubCellRegion, x0: Fraction, x1: Fraction, y0: Fraction, y1: Fraction): SubCellRegion[] {
  const { xStart, xEnd, yStart, yEnd } = region;
  if (compareFractions(xEnd, x0) <= 0 || compareFractions(xStart, x1) >= 0 || compareFractions(yEnd, y0) <= 0 || compareFractions(yStart, y1) >= 0) return [region];
  const top = larger(yStart, y0); const bottom = smaller(yEnd, y1);
  return [
    { ...region, yEnd: top },
    { ...region, yStart: bottom },
    { ...region, yStart: top, yEnd: bottom, xEnd: larger(xStart, x0) },
    { ...region, yStart: top, yEnd: bottom, xStart: smaller(xEnd, x1) },
  ].filter((item) => compareFractions(item.xStart, item.xEnd) < 0 && compareFractions(item.yStart, item.yEnd) < 0);
}

/** The type at one tefach of the board, or null when it is empty. */
export function typeAtTefach(cells: ReadonlyMap<string, CellRecord>, tefach: Point): CellTypeId | null {
  const x = Math.floor(tefach.x / SIZE); const y = Math.floor(tefach.y / SIZE);
  const atX = (tefach.x - x * SIZE + 0.5) / SIZE; const atY = (tefach.y - y * SIZE + 0.5) / SIZE;
  const value = (item: Fraction) => item.n / item.d;
  return cells.get(`${x},${y}`)?.regions.find((region) =>
    value(region.xStart) < atX && atX < value(region.xEnd) && value(region.yStart) < atY && atY < value(region.yEnd))?.typeId ?? null;
}

/**
 * Paints (or erases, with null) rectangles of tefachim. The rest of each square keeps its exact
 * content. Only built and open can fill part of a square: a tzurat hapetach, beam or old lechi
 * that is partly painted over is replaced.
 */
export function paintTefachim(cells: ReadonlyMap<string, CellRecord>, rects: readonly TefachRect[], target: CellTypeId | null): Map<string, CellRecord> {
  const next = new Map(cells);
  for (const rect of rects) {
    for (let y = Math.floor(rect.minY / SIZE); y <= Math.floor(rect.maxY / SIZE); y++) {
      for (let x = Math.floor(rect.minX / SIZE); x <= Math.floor(rect.maxX / SIZE); x++) {
        const x0 = Math.max(0, rect.minX - x * SIZE); const x1 = Math.min(SIZE, rect.maxX - x * SIZE + 1);
        const y0 = Math.max(0, rect.minY - y * SIZE); const y1 = Math.min(SIZE, rect.maxY - y * SIZE + 1);
        const key = `${x},${y}`;
        const whole = x0 === 0 && y0 === 0 && x1 === SIZE && y1 === SIZE;
        const kept = whole ? [] : (next.get(key)?.regions ?? []).filter((region) => region.typeId === "built" || region.typeId === "open")
          .flatMap((region) => subtract(region, part(x0), part(x1), part(y0), part(y1)));
        const regions = whole && target ? fullCell(x, y, target).regions : normalizeCellRegions([
          ...kept, ...(target ? [{ xStart: part(x0), xEnd: part(x1), yStart: part(y0), yEnd: part(y1), typeId: target }] : []),
        ]);
        if (regions.length) next.set(key, { x, y, regions });
        else next.delete(key);
      }
    }
  }
  return next;
}

/** Follows the pointer (`point` in tefachim, not rounded). Coming back shortens the wall again. */
export function extendTefachStroke(stroke: TefachStroke, point: Point): TefachStroke {
  const { start, thickness } = stroke;
  const at = { x: Math.floor(point.x), y: Math.floor(point.y) };
  if (at.x === start.x && at.y === start.y) return { ...stroke, legs: [] };
  const legs = stroke.legs.map((leg) => ({ ...leg }));
  const inStartSquare = Math.floor(at.x / SIZE) === Math.floor(start.x / SIZE) && Math.floor(at.y / SIZE) === Math.floor(start.y / SIZE);
  if (!legs.length || legs.length === 1 && inStartSquare) {
    const horizontal = Math.abs(point.x - start.x - 0.5) >= Math.abs(point.y - start.y - 0.5);
    return { ...stroke, legs: [horizontal
      ? { axis: "horizontal", band: Math.floor(start.y / thickness), from: start.x }
      : { axis: "vertical", band: Math.floor(start.x / thickness), from: start.y }] };
  }
  const inBand = (leg: Leg) => Math.floor((leg.axis === "horizontal" ? point.y : point.x) / thickness) === leg.band;
  const previous = legs.at(-2);
  if (previous && inBand(previous)) {
    legs.pop();
    previous.to = undefined;
    return { ...stroke, legs };
  }
  const last = legs.at(-1)!;
  const across = last.axis === "horizontal" ? point.y : point.x;
  const low = last.band * thickness; const high = low + thickness;
  if (across < low - TURN_DISTANCE || across > high + TURN_DISTANCE) {
    // The corner itself is always a whole square of the wall's thickness.
    const along = last.axis === "horizontal" ? at.x : at.y;
    const block = Math.floor(along / thickness);
    last.to = along >= last.from ? block * thickness + thickness - 1 : block * thickness;
    legs.push({ axis: last.axis === "horizontal" ? "vertical" : "horizontal", band: block, from: across > high ? high : low - 1 });
  }
  return { ...stroke, legs };
}

/** What a drag covers when the pointer is at `point`; a click without a drag is one tefach. */
export function tefachStrokeRects(stroke: TefachStroke, point: Point): TefachRect[] {
  const { start, thickness, legs } = stroke;
  if (!legs.length) return [{ minX: start.x, maxX: start.x, minY: start.y, maxY: start.y }];
  return legs.map((leg) => {
    const to = leg.to ?? Math.floor(leg.axis === "horizontal" ? point.x : point.y);
    const along = [Math.min(leg.from, to), Math.max(leg.from, to)] as const;
    const across = [leg.band * thickness, leg.band * thickness + thickness - 1] as const;
    const [xs, ys] = leg.axis === "horizontal" ? [along, across] : [across, along];
    return { minX: xs[0], maxX: xs[1], minY: ys[0], maxY: ys[1] };
  });
}
