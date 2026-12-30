import type { CellRecord, Fraction, SubCellRegion } from "./model";
import type { Point } from "./coordinates";
import { DOORFRAME, LECHI } from "./cellTypes";

const MAX_DENOMINATOR = 24;
const ZERO: Fraction = { n: 0, d: 1 };
const ONE: Fraction = { n: 1, d: 1 };

function gcd(a: number, b: number): number {
  let left = Math.abs(a);
  let right = Math.abs(b);
  while (right !== 0) [left, right] = [right, left % right];
  return left || 1;
}

export function normalizeFraction(value: Fraction): Fraction {
  if (!Number.isSafeInteger(value.n) || !Number.isSafeInteger(value.d) || value.d < 1 || value.d > MAX_DENOMINATOR) {
    throw new Error("שבר לא תקין: המכנה חייב להיות מספר שלם בין 1 ל-24.");
  }
  const divisor = gcd(value.n, value.d);
  return { n: value.n / divisor, d: value.d / divisor };
}

export function compareFractions(left: Fraction, right: Fraction): number {
  const difference = left.n * right.d - right.n * left.d;
  return difference < 0 ? -1 : difference > 0 ? 1 : 0;
}

export function fractionString(value: Fraction): string {
  const normalized = normalizeFraction(value);
  return `${normalized.n}/${normalized.d}`;
}

function uniqueSortedFractions(values: Fraction[]): Fraction[] {
  const sorted = values.map(normalizeFraction).sort(compareFractions);
  return sorted.filter((value, index) => index === 0 || compareFractions(value, sorted[index - 1]!) !== 0);
}

function validateRegion(region: SubCellRegion): SubCellRegion {
  if (!region.typeId || typeof region.typeId !== "string") throw new Error("לאזור חייב להיות סוג משבצת.");
  const normalized = {
    xStart: normalizeFraction(region.xStart),
    xEnd: normalizeFraction(region.xEnd),
    yStart: normalizeFraction(region.yStart),
    yEnd: normalizeFraction(region.yEnd),
    typeId: region.typeId,
  };
  for (const boundary of [normalized.xStart, normalized.xEnd, normalized.yStart, normalized.yEnd]) {
    if (compareFractions(boundary, ZERO) < 0 || compareFractions(boundary, ONE) > 0) {
      throw new Error("גבולות אזור חייבים להיות בתוך המשבצת, בין 0 ל-1.");
    }
  }
  if (compareFractions(normalized.xStart, normalized.xEnd) >= 0 || compareFractions(normalized.yStart, normalized.yEnd) >= 0) {
    throw new Error("לאזור חייב להיות רוחב וגובה חיוביים.");
  }
  return normalized;
}

/** Returns the unique minimal rectangular grid for the color/type function in one cell. */
export function normalizeCellRegions(regions: SubCellRegion[]): SubCellRegion[] {
  if (regions.length === 0) return [];
  const valid = regions.map(validateRegion);
  const xs = uniqueSortedFractions([ZERO, ONE, ...valid.flatMap((region) => [region.xStart, region.xEnd])]);
  const ys = uniqueSortedFractions([ZERO, ONE, ...valid.flatMap((region) => [region.yStart, region.yEnd])]);
  const rows: Array<Array<string | null>> = [];

  for (let y = 0; y < ys.length - 1; y++) {
    const row: Array<string | null> = [];
    for (let x = 0; x < xs.length - 1; x++) {
      const covering = valid.filter((region) =>
        compareFractions(region.xStart, xs[x]!) <= 0 && compareFractions(region.xEnd, xs[x + 1]!) >= 0 &&
        compareFractions(region.yStart, ys[y]!) <= 0 && compareFractions(region.yEnd, ys[y + 1]!) >= 0,
      );
      if (covering.length > 1) throw new Error("נמצאו אזורים חופפים בתוך משבצת.");
      row.push(covering[0]?.typeId ?? null);
    }
    rows.push(row);
  }

  const keepX = xs.map((_, index) => index).filter((index) =>
    index === 0 || index === xs.length - 1 || rows.some((row) => row[index - 1] !== row[index]),
  );
  const keepY = ys.map((_, index) => index).filter((index) =>
    index === 0 || index === ys.length - 1 || rows[index - 1]!.some((value, x) => value !== rows[index]![x]),
  );

  const result: SubCellRegion[] = [];
  for (let row = 0; row < keepY.length - 1; row++) {
    const originalY = keepY[row]!;
    for (let column = 0; column < keepX.length - 1; column++) {
      const originalX = keepX[column]!;
      const typeId = rows[originalY]![originalX];
      if (typeId === null) continue;
      result.push({
        xStart: xs[originalX]!,
        xEnd: xs[keepX[column + 1]!]!,
        yStart: ys[originalY]!,
        yEnd: ys[keepY[row + 1]!]!,
        typeId,
      });
    }
  }
  return result.sort((left, right) =>
    compareFractions(left.yStart, right.yStart) || compareFractions(left.xStart, right.xStart),
  );
}

/** Drops empty or unknown override values; returns undefined when nothing is overridden. */
export function normalizeCountOverride(value: CellRecord["count"]): CellRecord["count"] | undefined {
  if (!value) return undefined;
  const valid = (mode: unknown) => mode === "count" || mode === "skip" ? mode : undefined;
  const horizontal = valid(value.horizontal);
  const vertical = valid(value.vertical);
  if (!horizontal && !vertical) return undefined;
  return { ...(horizontal ? { horizontal } : {}), ...(vertical ? { vertical } : {}) };
}

/** A post is kept only on a whole tzurat hapetach cell, and only when set. */
function normalizePosts(post: CellRecord["post"], regions: SubCellRegion[]): CellRecord["post"] | undefined {
  if (!post || regions.length !== 1 || regions[0]!.typeId !== DOORFRAME) return undefined;
  if (!post.horizontal && !post.vertical) return undefined;
  return { ...(post.horizontal ? { horizontal: true } : {}), ...(post.vertical ? { vertical: true } : {}) };
}

export interface CanonicalGeometry {
  cells: CellRecord[];
  canonicalJson: string;
}

export function canonicalizeGeometry(cells: CellRecord[], geometryVersion = 1): CanonicalGeometry {
  if (!Number.isInteger(geometryVersion) || geometryVersion < 1) throw new Error("גרסת גאומטריה לא תקינה.");
  const seen = new Set<string>();
  const normalized = cells.flatMap((cell) => {
    if (!Number.isSafeInteger(cell.x) || !Number.isSafeInteger(cell.y)) throw new Error("קואורדינטות משבצת חייבות להיות מספרים שלמים.");
    const key = `${cell.x},${cell.y}`;
    if (seen.has(key)) throw new Error(`יש יותר מרשומה אחת למשבצת (${key}).`);
    seen.add(key);
    const regions = normalizeCellRegions(cell.regions);
    const count = normalizeCountOverride(cell.count);
    const post = normalizePosts(cell.post, regions);
    return regions.length === 0 ? [] : [{ x: cell.x, y: cell.y, regions, ...(count ? { count } : {}), ...(post ? { post } : {}) }];
  });

  if (normalized.length === 0) {
    return { cells: [], canonicalJson: JSON.stringify({ v: geometryVersion, cells: [] }) };
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const cell of normalized) {
    minX = Math.min(minX, cell.x);
    minY = Math.min(minY, cell.y);
  }
  const shifted = normalized
    .map((cell) => {
      const x = cell.x - minX;
      const y = cell.y - minY;
      if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new Error("התרשים רחב מדי לנרמול קואורדינטות.");
      return { ...cell, x, y };
    })
    .sort((left, right) => left.y - right.y || left.x - right.x);
  // A manual count override changes what the drawing measures, so it is part
  // of the canonical form — but only when present, keeping older fingerprints.
  const rows = shifted.map((cell) => [
    cell.y,
    cell.x,
    cell.regions.map((region) => [
      fractionString(region.xStart),
      fractionString(region.xEnd),
      fractionString(region.yStart),
      fractionString(region.yEnd),
      region.typeId,
    ]),
    ...(cell.count ? [{ h: cell.count.horizontal ?? null, v: cell.count.vertical ?? null }] : []),
    ...(cell.post ? [{ ph: Boolean(cell.post.horizontal), pv: Boolean(cell.post.vertical) }] : []),
  ]);
  return {
    cells: shifted,
    canonicalJson: JSON.stringify({ v: geometryVersion, cells: rows }),
  };
}

export async function fingerprintGeometry(cells: CellRecord[], geometryVersion = 1): Promise<string | undefined> {
  const { canonicalJson, cells: normalizedCells } = canonicalizeGeometry(cells, geometryVersion);
  if (normalizedCells.length === 0) return undefined;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface CellCounts {
  byType: Record<string, number>;
  marked: number;
}

export function countByType(cells: Iterable<CellRecord>): CellCounts {
  const byType: Record<string, number> = {};
  let marked = 0;
  for (const cell of cells) {
    const typeId = cell.regions.length === 1 && isFullRegion(cell.regions[0]!) ? cell.regions[0]!.typeId : undefined;
    if (!typeId) continue;
    byType[typeId] = (byType[typeId] ?? 0) + 1;
    marked++;
  }
  return { byType, marked };
}

export function isFullRegion(region: SubCellRegion): boolean {
  return compareFractions(region.xStart, ZERO) === 0 && compareFractions(region.xEnd, ONE) === 0 &&
    compareFractions(region.yStart, ZERO) === 0 && compareFractions(region.yEnd, ONE) === 0;
}

export type RunDirection = "horizontal" | "vertical";
/** `thickness` is present only on a run that is not a whole square thick (D-173). */
export interface CellRun { typeId: string; line: number; start: number; length: number; thickness?: number; }

type Edge = "left" | "right" | "top" | "bottom";
const numeric = (value: Fraction) => value.n / value.d;

/** True when the cell reaches one of its edges along the whole of it: a thin wall that only touches a square does not make it a corner (D-173). */
function coversEdge(cell: CellRecord | undefined, edge: Edge): boolean {
  if (!cell) return false;
  const covered = cell.regions.reduce((sum, region) => {
    const touches = edge === "left" ? numeric(region.xStart) === 0 : edge === "right" ? numeric(region.xEnd) === 1
      : edge === "top" ? numeric(region.yStart) === 0 : numeric(region.yEnd) === 1;
    if (!touches) return sum;
    return sum + (edge === "left" || edge === "right" ? numeric(region.yEnd) - numeric(region.yStart) : numeric(region.xEnd) - numeric(region.xStart));
  }, 0);
  return covered > 1 - 1e-8;
}

function isBuiltRegion(cell: CellRecord | undefined, edge?: Edge): boolean {
  if (!cell || edge && !coversEdge(cell, edge)) return false;
  return cell.regions.some((region) => region.typeId === "built" && (!edge || (
    edge === "left" ? compareFractions(region.xStart, ZERO) === 0 :
    edge === "right" ? compareFractions(region.xEnd, ONE) === 0 :
    edge === "top" ? compareFractions(region.yStart, ZERO) === 0 : compareFractions(region.yEnd, ONE) === 0
  )));
}

function geometricCornerKeys(cells: Iterable<CellRecord>): Set<string> {
  const all = [...cells];
  const byPosition = new Map(all.map((cell) => [`${cell.x},${cell.y}`, cell]));
  const reaches = (x: number, y: number, edge: Edge) => Number(coversEdge(byPosition.get(`${x},${y}`), edge));
  return new Set(all.filter((cell) => {
    if (cell.regions.length !== 1 || !isFullRegion(cell.regions[0]!)) return false;
    const horizontalNeighbors = reaches(cell.x - 1, cell.y, "right") + reaches(cell.x + 1, cell.y, "left");
    const verticalNeighbors = reaches(cell.x, cell.y - 1, "bottom") + reaches(cell.x, cell.y + 1, "top");
    return horizontalNeighbors === 1 && verticalNeighbors === 1;
  })
    .map((cell) => `${cell.x},${cell.y}`));
}

/** Built/built turns are the only dark, uncounted corners (automatic rule, before overrides). */
function autoDarkCornerKeys(cells: Iterable<CellRecord>): Set<string> {
  const all = [...cells];
  const byPosition = new Map(all.map((cell) => [`${cell.x},${cell.y}`, cell]));
  return new Set([...geometricCornerKeys(all)].filter((key) => {
    const [x, y] = key.split(",").map(Number);
    const cell = byPosition.get(key);
    if (!isBuiltRegion(cell)) return false;
    const horizontal = isBuiltRegion(byPosition.get(`${x - 1},${y}`), "right") || isBuiltRegion(byPosition.get(`${x + 1},${y}`), "left");
    const vertical = isBuiltRegion(byPosition.get(`${x},${y - 1}`), "bottom") || isBuiltRegion(byPosition.get(`${x},${y + 1}`), "top");
    return horizontal && vertical;
  }));
}

/** Full open cells at geometric turns are excluded from counting (automatic rule, before overrides). */
function autoOpenCornerKeys(cells: Iterable<CellRecord>): Set<string> {
  const all = [...cells];
  const byPosition = new Map(all.map((cell) => [`${cell.x},${cell.y}`, cell]));
  const corners = geometricCornerKeys(all);
  return new Set([...corners].filter((key) => {
    const cell = byPosition.get(key);
    return Boolean(cell && cell.regions.length === 1 && isFullRegion(cell.regions[0]!) && cell.regions[0]!.typeId === "open");
  }));
}

function autoExcludedKeys(cells: Iterable<CellRecord>, direction: RunDirection): Set<string> {
  const all = [...cells];
  const byPosition = new Map(all.map((cell) => [`${cell.x},${cell.y}`, cell]));
  const dark = autoDarkCornerKeys(all);
  const corners = geometricCornerKeys(all);
  // At a T-junction, assign the shared tile to the wall that continues straight through it.
  for (const cell of all) {
    if (cell.regions.length !== 1 || !isFullRegion(cell.regions[0]!)) continue;
    const left = isBuiltRegion(byPosition.get(`${cell.x - 1},${cell.y}`), "right");
    const right = isBuiltRegion(byPosition.get(`${cell.x + 1},${cell.y}`), "left");
    const top = isBuiltRegion(byPosition.get(`${cell.x},${cell.y - 1}`), "bottom");
    const bottom = isBuiltRegion(byPosition.get(`${cell.x},${cell.y + 1}`), "top");
    if ((left !== right && top && bottom) || (top !== bottom && left && right)) corners.add(`${cell.x},${cell.y}`);
  }
  return new Set([...corners].filter((key) => {
    if (dark.has(key)) return true;
    const [x, y] = key.split(",").map(Number);
    const corner = byPosition.get(key);
    const horizontalBuilt = isBuiltRegion(byPosition.get(`${x - 1},${y}`), "right") || isBuiltRegion(byPosition.get(`${x + 1},${y}`), "left");
    const verticalBuilt = isBuiltRegion(byPosition.get(`${x},${y - 1}`), "bottom") || isBuiltRegion(byPosition.get(`${x},${y + 1}`), "top");
    const horizontalThrough = isBuiltRegion(byPosition.get(`${x - 1},${y}`), "right") && isBuiltRegion(byPosition.get(`${x + 1},${y}`), "left");
    const verticalThrough = isBuiltRegion(byPosition.get(`${x},${y - 1}`), "bottom") && isBuiltRegion(byPosition.get(`${x},${y + 1}`), "top");
    // At a T junction, count its shared tile only with the straight-through direction,
    // including when the shared tile itself is open.
    if (horizontalThrough !== verticalThrough) return direction === "horizontal" ? !horizontalThrough : !verticalThrough;
    // Open corners never count. A built corner is counted once along a built continuation.
    if (!corner || corner.regions.length !== 1 || !isFullRegion(corner.regions[0]!) || corner.regions[0]!.typeId !== "built") return true;
    // When neither side is built, still count the standing corner once horizontally.
    const countHorizontally = horizontalBuilt || !verticalBuilt;
    return direction === "horizontal" ? !countHorizontally : countHorizontally;
  }));
}

/**
 * Cells left out of runs in one direction: the automatic corner/T rules, then
 * the manual per-cell override on top (D-091). "skip" always leaves the cell
 * out; "count" always keeps it in.
 */
export function excludedCellKeys(cells: Iterable<CellRecord>, direction: RunDirection): Set<string> {
  const all = [...cells];
  const excluded = autoExcludedKeys(all, direction);
  for (const cell of all) {
    const mode = cell.count?.[direction];
    if (mode === "skip") excluded.add(`${cell.x},${cell.y}`);
    else if (mode === "count") excluded.delete(`${cell.x},${cell.y}`);
  }
  return excluded;
}

function fullTypeKeysExcludedBothWays(cells: Iterable<CellRecord>, typeId: string, automatic: Set<string>): Set<string> {
  const all = [...cells];
  if (!all.some((cell) => cell.count)) return automatic;
  const horizontal = excludedCellKeys(all, "horizontal");
  const vertical = excludedCellKeys(all, "vertical");
  return new Set(all.filter((cell) => {
    const key = `${cell.x},${cell.y}`;
    if (!horizontal.has(key) || !vertical.has(key)) return false;
    if (cell.regions.length !== 1 || !isFullRegion(cell.regions[0]!) || cell.regions[0]!.typeId !== typeId) return false;
    return automatic.has(key) || Boolean(cell.count);
  }).map((cell) => `${cell.x},${cell.y}`));
}

/** A lechi is never counted and never changes how its neighbours are counted (D-164). */
function withoutLechi(cells: Iterable<CellRecord>): CellRecord[] {
  return [...cells].filter((cell) => !cell.regions.some((region) => region.typeId === LECHI));
}

/** Built cells that are counted in neither direction: dark corners, plus manual "skip both". */
export function cornerCellKeys(cells: Iterable<CellRecord>): Set<string> {
  const all = withoutLechi(cells);
  return fullTypeKeysExcludedBothWays(all, "built", autoDarkCornerKeys(all));
}

/** Open cells that are counted in neither direction: open corners, plus manual "skip both". */
export function openCornerCellKeys(cells: Iterable<CellRecord>): Set<string> {
  const all = withoutLechi(cells);
  return fullTypeKeysExcludedBothWays(all, "open", autoOpenCornerKeys(all));
}

/**
 * The regions of a cell as seen by a run in one direction. When a whole-square-thick wall goes on
 * into a square that also holds a thinner wall, the stored regions are cut along the thin wall;
 * here the slices that continue the thick wall are put back together, so it keeps its full length.
 */
function regionsForRun(cell: CellRecord, direction: RunDirection, byPosition: ReadonlyMap<string, CellRecord>): SubCellRegion[] {
  const horizontal = direction === "horizontal";
  const along = (region: SubCellRegion) => horizontal ? [region.xStart, region.xEnd] as const : [region.yStart, region.yEnd] as const;
  const across = (region: SubCellRegion) => horizontal ? [region.yStart, region.yEnd] as const : [region.xStart, region.xEnd] as const;
  const isThick = (region: SubCellRegion) => numeric(across(region)[0]) === 0 && numeric(across(region)[1]) === 1;
  if (cell.regions.length < 2 || cell.regions.every(isThick)) return cell.regions;
  const slices = new Map<string, SubCellRegion[]>();
  for (const region of cell.regions) {
    const id = along(region).map(fractionString).join("-");
    slices.set(id, [...(slices.get(id) ?? []), region]);
  }
  const ordered = [...slices.values()].sort((left, right) => compareFractions(along(left[0]!)[0], along(right[0]!)[0]));
  const wholeSlice = (slice: SubCellRegion[]) => slice.every((region) => region.typeId === slice[0]!.typeId)
    && slice.reduce((sum, region) => sum + numeric(across(region)[1]) - numeric(across(region)[0]), 0) > 1 - 1e-8;
  const merged = new Set<SubCellRegion[]>();
  for (const side of [-1, 1]) {
    const neighbour = byPosition.get(horizontal ? `${cell.x + side},${cell.y}` : `${cell.x},${cell.y + side}`);
    const thick = neighbour?.regions.find((region) => isThick(region) && numeric(along(region)[side < 0 ? 1 : 0]) === (side < 0 ? 1 : 0));
    if (!thick) continue;
    let edge = side < 0 ? 0 : 1;
    for (const slice of side < 0 ? ordered : [...ordered].reverse()) {
      const [start, end] = along(slice[0]!).map(numeric) as [number, number];
      if ((side < 0 ? start : end) !== edge || slice[0]!.typeId !== thick.typeId || !wholeSlice(slice)) break;
      merged.add(slice);
      edge = side < 0 ? end : start;
    }
  }
  if (!merged.size) return cell.regions;
  return ordered.flatMap((slice) => merged.has(slice)
    ? [{ ...slice[0]!, ...(horizontal ? { yStart: ZERO, yEnd: ONE } : { xStart: ZERO, xEnd: ONE }) }]
    : slice);
}

export function computeRuns(cells: Iterable<CellRecord>, direction: RunDirection, options: { includeCorners?: boolean } = {}): CellRun[] {
  const all = withoutLechi(cells);
  const corners = options.includeCorners ? new Set<string>() : excludedCellKeys(all, direction);
  const byPosition = new Map(all.map((cell) => [`${cell.x},${cell.y}`, cell]));
  const segments = all.filter((cell) => !corners.has(`${cell.x},${cell.y}`)).flatMap((cell) => regionsForRun(cell, direction, byPosition).map((region) => {
    const crossStart = direction === "horizontal" ? cell.y + region.yStart.n / region.yStart.d : cell.x + region.xStart.n / region.xStart.d;
    const crossEnd = direction === "horizontal" ? cell.y + region.yEnd.n / region.yEnd.d : cell.x + region.xEnd.n / region.xEnd.d;
    const start = direction === "horizontal" ? cell.x + region.xStart.n / region.xStart.d : cell.y + region.yStart.n / region.yStart.d;
    const end = direction === "horizontal" ? cell.x + region.xEnd.n / region.xEnd.d : cell.y + region.yEnd.n / region.yEnd.d;
    // A hand-added post starts a new tzurat hapetach at this cell (D-133).
    const splits = region.typeId === DOORFRAME && Boolean(cell.post?.[direction]);
    return { typeId: region.typeId, crossStart, crossEnd, start, end, splits };
  })).sort((left, right) => left.crossStart - right.crossStart || left.crossEnd - right.crossEnd || left.start - right.start || left.typeId.localeCompare(right.typeId));
  const runs: CellRun[] = [];
  const epsilon = 1e-8;
  let active: { typeId: string; crossStart: number; crossEnd: number; start: number; end: number } | undefined;
  const finish = () => {
    if (active) {
      const thickness = active.crossEnd - active.crossStart;
      runs.push({ typeId: active.typeId, line: (active.crossStart + active.crossEnd) / 2 - 0.5, start: active.start, length: active.end - active.start, ...(thickness < 1 - epsilon ? { thickness } : {}) });
    }
    active = undefined;
  };

  for (const segment of segments) {
    const sameBand = active && Math.abs(active.crossStart - segment.crossStart) < epsilon && Math.abs(active.crossEnd - segment.crossEnd) < epsilon;
    const joins = active && sameBand && !segment.splits && active.typeId === segment.typeId && segment.start <= active.end + epsilon;
    if (active && joins && segment.end > active.end) {
      active.end = segment.end;
    } else if (joins) {
      continue;
    } else {
      finish();
      active = { typeId: segment.typeId, crossStart: segment.crossStart, crossEnd: segment.crossEnd, start: segment.start, end: segment.end };
    }
  }
  finish();
  return runs;
}

/** Returns a 4-neighbor component of whole cells that share one semantic type. */
export function findConnectedComponent(cells: Iterable<CellRecord>, startX: number, startY: number): CellRecord[] {
  const byPosition = new Map<string, CellRecord>();
  for (const cell of cells) byPosition.set(`${cell.x},${cell.y}`, cell);
  const start = byPosition.get(`${startX},${startY}`);
  const startRegion = start?.regions.length === 1 && isFullRegion(start.regions[0]!) ? start.regions[0] : undefined;
  if (!start || !startRegion) return [];

  const component: CellRecord[] = [];
  const visited = new Set<string>();
  const pending: Array<{ x: number; y: number }> = [{ x: startX, y: startY }];
  while (pending.length > 0) {
    const point = pending.pop()!;
    const pointKey = `${point.x},${point.y}`;
    if (visited.has(pointKey)) continue;
    visited.add(pointKey);
    const cell = byPosition.get(pointKey);
    const region = cell?.regions.length === 1 && isFullRegion(cell.regions[0]!) ? cell.regions[0] : undefined;
    if (!cell || region?.typeId !== startRegion.typeId) continue;
    component.push(cell);
    pending.push(
      { x: point.x - 1, y: point.y }, { x: point.x + 1, y: point.y },
      { x: point.x, y: point.y - 1 }, { x: point.x, y: point.y + 1 },
    );
  }
  return component.sort((left, right) => left.y - right.y || left.x - right.x);
}

/** Returns every occupied cell connected orthogonally to the starting cell, regardless of type. */
export function findDrawingComponent(cells: Iterable<CellRecord>, startX: number, startY: number): CellRecord[] {
  const byPosition = new Map<string, CellRecord>();
  for (const cell of cells) if (cell.regions.length > 0) byPosition.set(`${cell.x},${cell.y}`, cell);
  if (!byPosition.has(`${startX},${startY}`)) return [];
  const result: CellRecord[] = [];
  const visited = new Set<string>();
  const pending = [{ x: startX, y: startY }];
  while (pending.length) {
    const point = pending.pop()!;
    const key = `${point.x},${point.y}`;
    if (visited.has(key)) continue;
    visited.add(key);
    const cell = byPosition.get(key);
    if (!cell) continue;
    result.push(cell);
    pending.push({ x: point.x - 1, y: point.y }, { x: point.x + 1, y: point.y }, { x: point.x, y: point.y - 1 }, { x: point.x, y: point.y + 1 });
  }
  return result.sort((left, right) => left.y - right.y || left.x - right.x);
}

export function spansTwoDimensions(cells: readonly CellRecord[]): boolean {
  if (cells.length < 3) return false;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const cell of cells) {
    minX = Math.min(minX, cell.x); maxX = Math.max(maxX, cell.x);
    minY = Math.min(minY, cell.y); maxY = Math.max(maxY, cell.y);
  }
  return minX < maxX && minY < maxY;
}

/** Closes a hand-drawn cell path and rasterizes its perimeter; rejects a line or a zero-area loop. */
export function rectanglePerimeter(start: Point, end: Point): Point[] | undefined {
  const minX = Math.min(start.x, end.x);
  const maxX = Math.max(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxY = Math.max(start.y, end.y);
  if (maxX - minX < 1 || maxY - minY < 1) return undefined;
  const perimeter: Point[] = [];
  for (let x = minX; x <= maxX; x++) {
    perimeter.push({ x, y: minY });
    perimeter.push({ x, y: maxY });
  }
  for (let y = minY + 1; y < maxY; y++) {
    perimeter.push({ x: minX, y });
    perimeter.push({ x: maxX, y });
  }
  return perimeter.sort((left, right) => left.y - right.y || left.x - right.x);
}

/** Resamples a sparse drawing into new grid dimensions, keeping its upper-left corner anchored. */
export function resizeCellDrawing(cells: Iterable<CellRecord>, width: number, height: number): CellRecord[] {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > 100_000) {
    throw new Error("הרוחב והגובה חייבים להיות מספרים שלמים חיוביים, עד 100,000 משבצות בסך הכול.");
  }
  const source = [...cells];
  if (source.length === 0) return [];
  const minX = Math.min(...source.map((cell) => cell.x));
  const minY = Math.min(...source.map((cell) => cell.y));
  const sourceWidth = Math.max(...source.map((cell) => cell.x)) - minX + 1;
  const sourceHeight = Math.max(...source.map((cell) => cell.y)) - minY + 1;
  const byPosition = new Map(source.map((cell) => [`${cell.x},${cell.y}`, cell]));
  const result: CellRecord[] = [];
  for (let y = 0; y < height; y++) {
    const sourceY = minY + Math.floor((y + 0.5) * sourceHeight / height);
    for (let x = 0; x < width; x++) {
      const sourceX = minX + Math.floor((x + 0.5) * sourceWidth / width);
      const cell = byPosition.get(`${sourceX},${sourceY}`);
      if (cell) result.push({ x: minX + x, y: minY + y, regions: cell.regions });
    }
  }
  return result;
}

export interface RectangleBounds { minX: number; maxX: number; minY: number; maxY: number; }
export interface RectangleMeasurement extends CellCounts {
  width: number;
  height: number;
  area: number;
  empty: number;
}

export function measureRectangle(cells: Iterable<CellRecord>, bounds: RectangleBounds): RectangleMeasurement {
  const minX = Math.min(bounds.minX, bounds.maxX);
  const maxX = Math.max(bounds.minX, bounds.maxX);
  const minY = Math.min(bounds.minY, bounds.maxY);
  const maxY = Math.max(bounds.minY, bounds.maxY);
  const width = maxX - minX + 1;
  const height = maxY - minY + 1;
  if (!Number.isSafeInteger(width * height)) throw new Error("האזור גדול מדי למדידה מדויקת.");
  const byType: Record<string, number> = {};
  let marked = 0;
  for (const cell of cells) {
    if (cell.x < minX || cell.x > maxX || cell.y < minY || cell.y > maxY) continue;
    if (cell.regions.length !== 1 || !isFullRegion(cell.regions[0]!)) continue;
    const typeId = cell.regions[0]!.typeId;
    byType[typeId] = (byType[typeId] ?? 0) + 1;
    marked++;
  }
  const area = width * height;
  return { width, height, area, byType, marked, empty: area - marked };
}

export function summarizeLine(cells: Iterable<CellRecord>, bounds: RectangleBounds): Array<{ typeId: string | null; length: number }> {
  const horizontal = bounds.minY === bounds.maxY;
  const start = horizontal ? Math.min(bounds.minX, bounds.maxX) : Math.min(bounds.minY, bounds.maxY);
  const end = horizontal ? Math.max(bounds.minX, bounds.maxX) : Math.max(bounds.minY, bounds.maxY);
  const line = horizontal ? bounds.minY : bounds.minX;
  const map = new Map<number, string>();
  const all = [...cells];
  const corners = excludedCellKeys(all, horizontal ? "horizontal" : "vertical");
  for (const cell of all) {
    if ((horizontal ? cell.y : cell.x) !== line || cell.regions.length !== 1 || !isFullRegion(cell.regions[0]!)) continue;
    if (corners.has(`${cell.x},${cell.y}`)) continue;
    map.set(horizontal ? cell.x : cell.y, cell.regions[0]!.typeId);
  }
  const result: Array<{ typeId: string | null; length: number }> = [];
  for (let position = start; position <= end; position++) {
    const typeId = map.get(position) ?? null;
    const last = result[result.length - 1];
    if (last?.typeId === typeId) last.length++;
    else result.push({ typeId, length: 1 });
  }
  return result;
}
