import { BEAM, DOORFRAME, LECHI, LECHI_THICKNESS } from "./cellTypes";
import { findDrawingComponent } from "./geometry";
import type { CellRecord, OverlayCell } from "./model";
import { piecesOverlap } from "./lechi";

/**
 * Diagonal walls (D-126). A diagonal behaves like a straight wall:
 *
 * - It runs from the centre of one grid cell to the centre of another, so its
 *   ends land exactly where a straight wall's centreline ends and the two join
 *   into one clean corner.
 * - It is made of cells ("pieces"), and its number is the number of pieces —
 *   the count defines the drawing, the drawing only illustrates it. A piece may
 *   be a little longer or shorter than a grid cell; that rounding is accepted.
 * - Each end is a cap: a full cell centred on the end point. A free end counts
 *   like the last cell of a straight wall. Where the end meets a wall (a grid
 *   cell) or another diagonal, that point is a corner: the cap is hidden, the
 *   corner is not counted, and the grid cell there becomes an uncounted corner
 *   exactly like the corner of an L.
 */

export interface Pt { x: number; y: number }

const EPSILON = 1e-6;

const cellKeyAt = (x: number, y: number) => `${x},${y}`;
const vertexKey = (point: Pt) => `${Math.round(point.x * 1000)},${Math.round(point.y * 1000)}`;

export function pieceLength(piece: OverlayCell): number {
  return piece.length && piece.length > 0 ? piece.length : 1;
}

/** How wide a piece is across its direction: a whole cell, except the thin lechi (D-165). */
export function pieceThickness(piece: OverlayCell): number {
  return piece.typeId === LECHI ? LECHI_THICKNESS : 1;
}

/** The four corners of a piece (a rotated rectangle, `length` along and `pieceThickness` across). */
export function pieceCorners(piece: OverlayCell): Pt[] {
  const half = pieceLength(piece) / 2;
  const cosine = Math.cos(piece.angle); const sine = Math.sin(piece.angle);
  const side = pieceThickness(piece) / 2;
  return [[-half, -side], [half, -side], [half, side], [-half, side]].map(([along, across]) => ({
    x: piece.x + along! * cosine - across! * sine,
    y: piece.y + along! * sine + across! * cosine,
  }));
}

export function pieceContains(piece: OverlayCell, point: Pt): boolean {
  const dx = point.x - piece.x; const dy = point.y - piece.y;
  const cosine = Math.cos(piece.angle); const sine = Math.sin(piece.angle);
  return Math.abs(dx * cosine + dy * sine) <= pieceLength(piece) / 2 && Math.abs(-dx * sine + dy * cosine) <= pieceThickness(piece) / 2;
}

/** Number of middle cells between two end cells. The caps are added on top. */
export function middleCount(from: Pt, to: Pt): number {
  return Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) - 1));
}

/**
 * The cells of a diagonal from the centre of grid cell `from` to the centre of
 * grid cell `to` (integer cell coordinates). Returns [] for a zero-length or
 * axis-aligned line (a straight wall is drawn with the ordinary tool).
 */
export function buildDiagonalStroke(from: Pt, to: Pt, typeId: string, newId: () => string = () => crypto.randomUUID()): OverlayCell[] {
  if (from.x === to.x || from.y === to.y) return [];
  const a = { x: from.x + 0.5, y: from.y + 0.5 };
  const b = { x: to.x + 0.5, y: to.y + 0.5 };
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / distance; const uy = (b.y - a.y) / distance;
  const angle = Math.atan2(uy, ux);
  const strokeId = newId();
  const count = middleCount(a, b);
  const length = (distance - 1) / count;
  const round = (value: number) => Math.round(value * 1e9) / 1e9;
  const piece = (offset: number, pieceLengthValue: number, cap?: "start" | "end"): OverlayCell => ({
    id: newId(), strokeId, x: round(a.x + ux * offset), y: round(a.y + uy * offset), angle, typeId,
    ...(Math.abs(pieceLengthValue - 1) > 1e-9 ? { length: round(pieceLengthValue) } : {}),
    ...(cap ? { cap } : {}),
  });
  return [
    piece(0, 1, "start"),
    ...Array.from({ length: count }, (_, index) => piece(0.5 + length * (index + 0.5), length)),
    piece(distance, 1, "end"),
  ];
}

/** The cell (integer coordinates) whose centre is nearest to `to` on a 45° line from `from`. */
export function snapCellTo45(from: Pt, to: Pt): Pt {
  const dx = to.x - from.x; const dy = to.y - from.y;
  const steps = Math.max(1, Math.round((Math.abs(dx) + Math.abs(dy)) / 2));
  return { x: from.x + Math.sign(dx || 1) * steps, y: from.y + Math.sign(dy || 1) * steps };
}

/** Removes one diagonal cell; a stroke left with only its end caps is removed entirely. */
export function withoutDiagonalPiece(overlays: readonly OverlayCell[], id: string): OverlayCell[] {
  const removed = overlays.find((piece) => piece.id === id);
  if (!removed) return [...overlays];
  const strokeKey = removed.strokeId ?? removed.id;
  const rest = overlays.filter((piece) => piece.id !== id);
  const strokeLeft = rest.filter((piece) => (piece.strokeId ?? piece.id) === strokeKey);
  return strokeLeft.some((piece) => !piece.cap) ? rest : rest.filter((piece) => (piece.strokeId ?? piece.id) !== strokeKey);
}

/**
 * Diagonals saved before D-126 have no end cells: whole cells of length 1 laid
 * from a point on the half-cell lattice. Each such stroke is rebuilt as a
 * stroke between two cell centres, so it joins walls and counts like a new one.
 * An end that touches a wall cell starts at that cell (a corner); a free end
 * starts at the cell under its first cell, so the count stays about the same.
 * Types are copied from the nearest old cell. Ids are derived from the old ids,
 * so rebuilding the same data again gives the same pieces. New strokes are
 * returned unchanged.
 */
export function upgradeLegacyDiagonals(cells: readonly CellRecord[], overlays: readonly OverlayCell[]): OverlayCell[] {
  if (!overlays.length) return [...overlays];
  const capped = new Set(overlays.filter((piece) => piece.cap).map((piece) => piece.strokeId ?? piece.id));
  const legacy = overlays.filter((piece) => !capped.has(piece.strokeId ?? piece.id) && !piece.cap && piece.typeId !== LECHI);
  if (!legacy.length) return [...overlays];
  const walls = new Set(cells.filter((cell) => cell.regions.length > 0).map((cell) => cellKeyAt(cell.x, cell.y)));
  // Old pieces without a stroke id: chain neighbours of the same direction into one stroke.
  const parent = new Map(legacy.map((piece) => [piece.id, piece.id]));
  const find = (id: string): string => { let root = id; while (parent.get(root) !== root) root = parent.get(root)!; return root; };
  const sameLine = (a: OverlayCell, b: OverlayCell) => {
    if (Math.abs(Math.sin(a.angle - b.angle)) > 1e-6) return false;
    const dx = b.x - a.x; const dy = b.y - a.y;
    const along = dx * Math.cos(a.angle) + dy * Math.sin(a.angle); const across = -dx * Math.sin(a.angle) + dy * Math.cos(a.angle);
    return Math.abs(across) < 1e-3 && Math.abs(Math.abs(along) - (pieceLength(a) + pieceLength(b)) / 2) < 1e-3;
  };
  for (const a of legacy) for (const b of legacy) {
    const linked = a.strokeId ? a.strokeId === b.strokeId : !b.strokeId && sameLine(a, b);
    if (a !== b && linked) parent.set(find(a.id), find(b.id));
  }
  const groups = new Map<string, OverlayCell[]>();
  for (const piece of legacy) { const root = find(piece.id); groups.set(root, [...(groups.get(root) ?? []), piece]); }
  const rebuilt = new Map<string, OverlayCell[]>();
  for (const pieces of groups.values()) {
    const dir = { x: Math.cos(pieces[0]!.angle), y: Math.sin(pieces[0]!.angle) };
    if (Math.abs(dir.x) < EPSILON || Math.abs(dir.y) < EPSILON) continue; // a straight old line: left as it was
    const along = (point: Pt) => point.x * dir.x + point.y * dir.y;
    const ordered = [...pieces].sort((left, right) => along(left) - along(right));
    const first = ordered[0]!; const last = ordered.at(-1)!;
    const startPoint = { x: first.x - dir.x * pieceLength(first) / 2, y: first.y - dir.y * pieceLength(first) / 2 };
    const endPoint = { x: last.x + dir.x * pieceLength(last) / 2, y: last.y + dir.y * pieceLength(last) / 2 };
    const endCell = (point: Pt, outward: number, inner: OverlayCell): Pt => {
      const behind = { x: Math.floor(point.x + dir.x * outward * 0.3), y: Math.floor(point.y + dir.y * outward * 0.3) };
      if (walls.has(cellKeyAt(behind.x, behind.y))) return behind;
      return { x: Math.floor(inner.x), y: Math.floor(inner.y) };
    };
    const from = endCell(startPoint, -1, first); const to = endCell(endPoint, 1, last);
    const baseId = first.strokeId ?? first.id;
    let counter = 0;
    const stroke = buildDiagonalStroke(from, to, first.typeId, () => counter++ === 0 ? baseId : `${baseId}~${counter - 1}`);
    if (!stroke.length) continue;
    const typed = stroke.map((piece) => {
      const nearest = ordered.reduce((best, item) => Math.abs(along(item) - along(piece)) < Math.abs(along(best) - along(piece)) ? item : best);
      return { ...piece, typeId: nearest.typeId };
    });
    for (const piece of pieces) rebuilt.set(piece.id, []);
    rebuilt.set(first.id, typed);
  }
  return overlays.flatMap((piece) => rebuilt.get(piece.id) ?? [piece]);
}

export interface DiagonalStroke {
  id: string;
  /** Pieces in order from the start of the stroke to its end. */
  pieces: OverlayCell[];
  /** Unit direction from start to end. */
  dir: Pt;
}

export function groupStrokes(overlays: readonly OverlayCell[]): DiagonalStroke[] {
  const groups = new Map<string, OverlayCell[]>();
  for (const piece of overlays) {
    const key = piece.strokeId ?? piece.id;
    const list = groups.get(key);
    if (list) list.push(piece); else groups.set(key, [piece]);
  }
  return [...groups.entries()].map(([id, pieces]) => {
    const dir = { x: Math.cos(pieces[0]!.angle), y: Math.sin(pieces[0]!.angle) };
    const ordered = [...pieces].sort((left, right) => (left.x * dir.x + left.y * dir.y) - (right.x * dir.x + right.y * dir.y));
    return { id, pieces: ordered, dir };
  });
}

/** Where a stroke's end meets something: a wall cell, or other diagonals. */
export interface DiagonalJoint {
  vertex: Pt;
  /** The grid cell at the vertex, when the diagonal meets a wall. */
  cellKey?: string;
  /** Each stroke at this joint: its direction away from the vertex and the type of its first counted piece. */
  arms: Array<{ strokeId: string; dir: Pt; typeId: string }>;
  /** Directions of the straight walls leaving the wall cell at the vertex (its occupied neighbours). */
  wallArms: Pt[];
}

/** One side of a diagonal: consecutive counted pieces of one type, like one straight run. */
export interface DiagonalSide {
  id: string;
  strokeId: string;
  typeId: string;
  /** Number of pieces: the number shown for this side. */
  length: number;
  pieceIds: string[];
  /** Ends of the side along its centreline. An end at a corner is the corner point itself. */
  start: Pt;
  end: Pt;
}

export interface DiagonalAnalysis {
  strokes: DiagonalStroke[];
  /** Pieces that are drawn and counted (caps at corners are left out). */
  visible: OverlayCell[];
  hiddenCaps: Set<string>;
  joints: DiagonalJoint[];
  /** Grid cells where a diagonal meets a wall. */
  gridJointKeys: Set<string>;
  /**
   * The grid cells as the counting rules should see them: a wall cell where a
   * diagonal joins is a corner, so it is left out of its straight run unless
   * the wall continues straight through it (a T). A manual count override on
   * that cell still wins.
   */
  effectiveCells: CellRecord[];
  sides: DiagonalSide[];
}

export function analyzeDiagonals(cells: readonly CellRecord[], savedOverlays: readonly OverlayCell[]): DiagonalAnalysis {
  const overlays = upgradeLegacyDiagonals(cells, savedOverlays);
  const byPosition = new Map<string, CellRecord>();
  for (const cell of cells) if (cell.regions.length > 0 && !cell.regions.some((region) => region.typeId === LECHI)) byPosition.set(cellKeyAt(cell.x, cell.y), cell);
  const strokes = groupStrokes(overlays);
  const capsAtVertex = new Map<string, Array<{ cap: OverlayCell; stroke: DiagonalStroke; away: Pt }>>();
  for (const stroke of strokes) {
    for (const cap of stroke.pieces.filter((piece) => piece.cap)) {
      const away = cap.cap === "start" ? stroke.dir : { x: -stroke.dir.x, y: -stroke.dir.y };
      const key = vertexKey(cap);
      const list = capsAtVertex.get(key);
      if (list) list.push({ cap, stroke, away }); else capsAtVertex.set(key, [{ cap, stroke, away }]);
    }
  }

  const firstCountedType = (stroke: DiagonalStroke, cap: OverlayCell) => {
    const index = stroke.pieces.indexOf(cap);
    const neighbour = cap.cap === "start" ? stroke.pieces[index + 1] : stroke.pieces[index - 1];
    return neighbour && !neighbour.cap ? neighbour.typeId : cap.typeId;
  };

  const hiddenCaps = new Set<string>();
  const joints: DiagonalJoint[] = [];
  const gridJointKeys = new Set<string>();
  for (const list of capsAtVertex.values()) {
    const vertex = { x: list[0]!.cap.x, y: list[0]!.cap.y };
    const gridKey = cellKeyAt(Math.floor(vertex.x), Math.floor(vertex.y));
    const onCellCentre = Math.abs(vertex.x - Math.floor(vertex.x) - 0.5) < EPSILON && Math.abs(vertex.y - Math.floor(vertex.y) - 0.5) < EPSILON;
    const onWall = onCellCentre && byPosition.has(gridKey);
    if (!onWall && list.length < 2) continue;
    for (const item of list) hiddenCaps.add(item.cap.id);
    if (onWall) gridJointKeys.add(gridKey);
    joints.push({
      vertex,
      ...(onWall ? { cellKey: gridKey } : {}),
      arms: list.map((item) => ({ strokeId: item.stroke.id, dir: item.away, typeId: firstCountedType(item.stroke, item.cap) })),
      wallArms: onWall ? [{ x: -1, y: 0 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }].filter((dir) => byPosition.has(cellKeyAt(Math.floor(vertex.x) + dir.x, Math.floor(vertex.y) + dir.y))) : [],
    });
  }

  const effectiveCells = cells.map((cell) => {
    const key = cellKeyAt(cell.x, cell.y);
    if (!gridJointKeys.has(key) || cell.count?.horizontal || cell.count?.vertical) return cell;
    const throughHorizontal = byPosition.has(cellKeyAt(cell.x - 1, cell.y)) && byPosition.has(cellKeyAt(cell.x + 1, cell.y));
    const throughVertical = byPosition.has(cellKeyAt(cell.x, cell.y - 1)) && byPosition.has(cellKeyAt(cell.x, cell.y + 1));
    if (throughHorizontal && throughVertical) return cell;
    return { ...cell, count: { ...(throughHorizontal ? {} : { horizontal: "skip" as const }), ...(throughVertical ? {} : { vertical: "skip" as const }) } };
  });

  const visible = overlays.filter((piece) => !hiddenCaps.has(piece.id));
  const sides: DiagonalSide[] = [];
  for (const stroke of strokes) {
    const along = (piece: OverlayCell) => piece.x * stroke.dir.x + piece.y * stroke.dir.y;
    let run: OverlayCell[] = [];
    const flush = (endsAtCorner: OverlayCell | undefined) => {
      if (!run.length) return;
      const first = run[0]!; const last = run.at(-1)!;
      const before = stroke.pieces[stroke.pieces.indexOf(first) - 1];
      const startCorner = before && hiddenCaps.has(before.id) ? before : undefined;
      const pointAt = (piece: OverlayCell, sign: number) => ({ x: piece.x + stroke.dir.x * sign * pieceLength(piece) / 2, y: piece.y + stroke.dir.y * sign * pieceLength(piece) / 2 });
      sides.push({
        id: `${stroke.id}-${sides.length}`,
        strokeId: stroke.id,
        typeId: first.typeId,
        length: run.length,
        pieceIds: run.map((piece) => piece.id),
        start: startCorner ? { x: startCorner.x, y: startCorner.y } : pointAt(first, -1),
        end: endsAtCorner ? { x: endsAtCorner.x, y: endsAtCorner.y } : pointAt(last, 1),
      });
      run = [];
    };
    for (let index = 0; index < stroke.pieces.length; index++) {
      const piece = stroke.pieces[index]!;
      if (piece.typeId === LECHI) { flush(undefined); continue; } // never counted (D-164)
      if (hiddenCaps.has(piece.id)) { flush(run.length ? piece : undefined); continue; }
      const previous = run.at(-1);
      const touching = previous && Math.abs(along(piece) - along(previous) - (pieceLength(piece) + pieceLength(previous)) / 2) < 1e-3;
      if (previous && (previous.typeId !== piece.typeId || !touching)) flush(undefined);
      run.push(piece);
    }
    flush(undefined);
  }
  return { strokes, visible, hiddenCaps, joints, gridJointKeys, effectiveCells, sides };
}

/**
 * The whole drawing around grid cell (x, y): its connected wall cells plus every
 * wall cell joined to them through diagonals, so selecting a courtyard with a
 * diagonal side picks all of it (D-126).
 */
export function drawingWithDiagonals(cells: readonly CellRecord[], overlays: readonly OverlayCell[], x: number, y: number): CellRecord[] {
  if (!overlays.length) return findDrawingComponent(cells, x, y);
  const analysis = analyzeDiagonals(cells, overlays);
  const { cellGroup } = diagonalDrawingGroups(cells, analysis);
  const group = cellGroup.get(cellKeyAt(x, y));
  if (group === undefined) return [];
  return cells.filter((cell) => cellGroup.get(cellKeyAt(cell.x, cell.y)) === group).sort((left, right) => left.y - right.y || left.x - right.x);
}

/** `doorframe` and `beam` are present only when there is some tzurat hapetach (D-133) or beam (D-162). */
export interface LengthTotals { total: number; built: number; open: number; doorframe?: number; beam?: number }

export function diagonalTotals(sides: readonly DiagonalSide[]): LengthTotals {
  const doorframe = sides.reduce((sum, side) => sum + (side.typeId === DOORFRAME ? side.length : 0), 0);
  const beam = sides.reduce((sum, side) => sum + (side.typeId === BEAM ? side.length : 0), 0);
  const totals = sides.reduce((sum, side) => ({
    total: sum.total + side.length,
    built: sum.built + (side.typeId === "built" ? side.length : 0),
    open: sum.open + (side.typeId === "open" ? side.length : 0),
  }), { total: 0, built: 0, open: 0 });
  return { ...totals, ...(doorframe ? { doorframe } : {}), ...(beam ? { beam } : {}) };
}

function convexHull(points: Pt[]): Pt[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, point) <= 1e-12) lower.pop();
    lower.push(point);
  }
  const upper: Pt[] = [];
  for (const point of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, point) <= 1e-12) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * The corner piece at a joint: the shape where the walls meeting there (the
 * straight walls of the wall cell, and the diagonals) overlap, mitred like a
 * picture frame. Every arm is cut square at half a wall width from the corner
 * point; between two neighbouring arms the outer edges are extended until they
 * meet, so the outside of the corner is one sharp, symmetric point. For two
 * straight walls at a right angle this is exactly the corner cell.
 * `halfWidth` is half the wall's width: 0.5 on the board, less for thin lines.
 */
export function jointPolygon(joint: DiagonalJoint, halfWidth = 0.5): Pt[] {
  const { vertex } = joint;
  const arms = [...joint.wallArms, ...joint.arms.map((arm) => arm.dir)]
    .map((dir) => ({ dir, angle: Math.atan2(dir.y, dir.x) }))
    .sort((left, right) => left.angle - right.angle);
  const at = (angle: number, distance: number): Pt => ({ x: vertex.x + Math.cos(angle) * distance, y: vertex.y + Math.sin(angle) * distance });
  if (arms.length === 1) {
    // A diagonal leaving a lone cell: the corner is that cell plus the diagonal's first edge.
    const { dir } = arms[0]!;
    const points = [-1, 1].map((sign) => ({ x: vertex.x + (dir.x - dir.y * sign) * halfWidth, y: vertex.y + (dir.y + dir.x * sign) * halfWidth }));
    if (joint.cellKey) {
      const left = Math.floor(vertex.x); const top = Math.floor(vertex.y);
      points.push({ x: left, y: top }, { x: left + 1, y: top }, { x: left + 1, y: top + 1 }, { x: left, y: top + 1 });
    }
    return convexHull(points);
  }
  // Walk around the corner point, one gap between neighbouring arms at a time.
  const points: Pt[] = [];
  const cutDistance = Math.SQRT2 * halfWidth; // a cut-line end: half a width along the arm and half across
  for (let index = 0; index < arms.length; index++) {
    const from = arms[index]!; const to = arms[(index + 1) % arms.length]!;
    let gap = to.angle - from.angle;
    if (gap <= 1e-9) gap += Math.PI * 2;
    if (gap < Math.PI / 2 - 1e-9) {
      // A sharp inner angle: the two cut lines meet before the walls' edges do. The corner stops there,
      // so it does not poke into either wall.
      points.push(at(from.angle + gap / 2, halfWidth / Math.cos(gap / 2)));
      continue;
    }
    points.push(at(from.angle + Math.PI / 4, cutDistance), at(to.angle - Math.PI / 4, cutDistance));
    const distance = halfWidth / Math.sin(gap / 2);
    // The outer edges extended until they meet: the sharp point of the corner (bevelled if extremely sharp).
    if (distance <= halfWidth * 4) points.push(at(from.angle + gap / 2, distance));
  }
  return convexHull(points);
}

/** A joint without a wall cell is drawn dark (an uncounted built corner) when every arm is built. */
export function jointIsBuiltCorner(joint: DiagonalJoint): boolean {
  return joint.arms.every((arm) => arm.typeId === "built");
}

/**
 * Drawings joined by diagonals: every connected group of grid cells, plus the
 * strokes, merged wherever a stroke meets a wall cell or another stroke.
 * Returns a drawing number for every grid cell ("x,y") and every stroke id.
 */
export function diagonalDrawingGroups(cells: readonly CellRecord[], analysis: DiagonalAnalysis): { cellGroup: Map<string, number>; strokeGroup: Map<string, number> } {
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== undefined && parent.get(root) !== root) root = parent.get(root)!;
    parent.set(key, root);
    return root;
  };
  const union = (a: string, b: string) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const componentOf = new Map<string, string>();
  for (const cell of [...cells].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const key = cellKeyAt(cell.x, cell.y);
    if (componentOf.has(key)) continue;
    const node = `cell:${key}`;
    find(node);
    for (const member of findDrawingComponent(cells, cell.x, cell.y)) componentOf.set(cellKeyAt(member.x, member.y), node);
  }
  for (const stroke of analysis.strokes) find(`stroke:${stroke.id}`);
  for (const joint of analysis.joints) {
    const first = `stroke:${joint.arms[0]!.strokeId}`;
    for (const arm of joint.arms) union(first, `stroke:${arm.strokeId}`);
    const component = joint.cellKey ? componentOf.get(joint.cellKey) : undefined;
    if (component) union(first, component);
  }
  // A rotated lechi has no joint: it belongs to the drawing of the standing wall it touches (D-163).
  for (const stroke of analysis.strokes) {
    for (const lechi of stroke.pieces.filter((piece) => piece.typeId === LECHI)) {
      for (const other of analysis.strokes) {
        if (other.pieces.some((piece) => piece.typeId === "built" && piecesOverlap(lechi, piece, -0.08))) union(`stroke:${stroke.id}`, `stroke:${other.id}`);
      }
      for (const cell of cells) {
        const component = componentOf.get(cellKeyAt(cell.x, cell.y));
        if (component && piecesOverlap(lechi, { id: "", x: cell.x + 0.5, y: cell.y + 0.5, angle: 0, typeId: "" }, -0.08)) union(`stroke:${stroke.id}`, component);
      }
    }
  }
  const numbers = new Map<string, number>();
  const numberOf = (node: string) => { const root = find(node); if (!numbers.has(root)) numbers.set(root, numbers.size); return numbers.get(root)!; };
  return {
    cellGroup: new Map([...componentOf.entries()].map(([key, node]) => [key, numberOf(node)])),
    strokeGroup: new Map(analysis.strokes.map((stroke) => [stroke.id, numberOf(`stroke:${stroke.id}`)])),
  };
}

/** A whole drawing on the board: its wall cells and the diagonal strokes joined to them (D-126). */
export interface DrawingPick {
  cells: CellRecord[];
  strokeIds: string[];
}

/**
 * The drawing under a board point (in cells, fractions allowed): a wall cell, or
 * a drawn diagonal cell. A diagonal is part of the drawing of the walls it
 * meets, exactly like a straight wall, so selecting either picks all of it.
 */
export function drawingAtPoint(cells: readonly CellRecord[], overlays: readonly OverlayCell[], point: Pt): DrawingPick | undefined {
  const analysis = analyzeDiagonals(cells, overlays);
  const { cellGroup, strokeGroup } = diagonalDrawingGroups(cells, analysis);
  let group = cellGroup.get(cellKeyAt(Math.floor(point.x), Math.floor(point.y)));
  if (group === undefined) {
    const hit = [...analysis.visible].reverse().find((piece) => pieceContains(piece, point));
    if (hit) group = strokeGroup.get(hit.strokeId ?? hit.id);
  }
  if (group === undefined) return undefined;
  return {
    cells: cells.filter((cell) => cellGroup.get(cellKeyAt(cell.x, cell.y)) === group).sort((left, right) => left.y - right.y || left.x - right.x),
    strokeIds: analysis.strokes.filter((stroke) => strokeGroup.get(stroke.id) === group).map((stroke) => stroke.id),
  };
}

/** The diagonal strokes that belong to the drawings of the given wall cells. */
export function strokesOfDrawings(cells: readonly CellRecord[], overlays: readonly OverlayCell[], selected: readonly Pt[]): string[] {
  if (!overlays.length || !selected.length) return [];
  const analysis = analyzeDiagonals(cells, overlays);
  const { cellGroup, strokeGroup } = diagonalDrawingGroups(cells, analysis);
  const groups = new Set(selected.map((cell) => cellGroup.get(cellKeyAt(cell.x, cell.y))));
  return analysis.strokes.filter((stroke) => groups.has(strokeGroup.get(stroke.id))).map((stroke) => stroke.id);
}

/** Every saved piece (end cells included) of the given strokes. */
export function piecesOfStrokes(overlays: readonly OverlayCell[], strokeIds: Iterable<string>): OverlayCell[] {
  const wanted = new Set(strokeIds);
  return overlays.filter((piece) => wanted.has(piece.strokeId ?? piece.id));
}
