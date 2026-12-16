import type { FreeStroke } from "./freeStrokes";
import type { CellTypeDefinition, CellTypeId } from "./cellTypes";

export interface Fraction {
  n: number;
  d: number;
}

export interface SubCellRegion {
  xStart: Fraction;
  xEnd: Fraction;
  yStart: Fraction;
  yEnd: Fraction;
  typeId: CellTypeId;
}

/** Manual counting decision for one axis of a cell (D-091). Absent = automatic rules. */
export type CountMode = "count" | "skip";

export interface CellCountOverride {
  horizontal?: CountMode;
  vertical?: CountMode;
}

export interface CellRecord {
  x: number;
  y: number;
  regions: SubCellRegion[];
  /**
   * Optional manual override of the automatic corner/T counting rules, per run
   * direction. Added in backup schema 2; older data simply has no field.
   */
  count?: CellCountOverride;
  /**
   * Tzurat hapetach only (D-133, backup schema 5): a post added by hand on this
   * cell's left (horizontal) or top (vertical) boundary, splitting the run there.
   */
  post?: CellPosts;
}

export interface CellPosts {
  horizontal?: boolean;
  vertical?: boolean;
}

export function hasCountOverride(cell: CellRecord): boolean {
  return Boolean(cell.count?.horizontal || cell.count?.vertical);
}

/** A rotated unit cell stored in the separate diagonal overlay layer. */
export interface OverlayCell {
  id: string;
  /** Shared by the cells created in one diagonal stroke; optional for older saved drawings. */
  strokeId?: string;
  x: number;
  y: number;
  angle: number;
  typeId: CellTypeId;
  /** Length along the stroke, in cells (D-126). Absent = 1, as in older drawings. */
  length?: number;
  /** Marks the cell centred on a stroke's start or end point (D-126). Hidden and not counted where the end meets a wall or another diagonal. */
  cap?: "start" | "end";
}

export interface CanvasText {
  id: string;
  x: number;
  y: number;
  text: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  /** Font for this text (D-113). Missing = the default font, so older drawings look the same. */
  fontId?: string;
  /** A comment-style sticky note, distinct from a plain canvas label. */
  isComment?: boolean;
}

export interface DiagramGeometry {
  id: string;
  geometryVersion: number;
  fingerprint: string;
  cells: CellRecord[];
  overlayCells?: OverlayCell[];
  annotations?: CanvasText[];
  /** Free strokes that touch this drawing (D-104). Decoration only: never counted. */
  strokes?: FreeStroke[];
  createdAt: string;
}

/** One drawing of a multi-drawing card: an ordinary card and its place on the shared board (D-095). */
export interface DiagramPart {
  explanationId: string;
  /** Board position of the part geometry's origin (its normalized 0,0). */
  x: number;
  y: number;
}

export interface DiagramExplanation {
  id: string;
  /**
   * For a multi-drawing card: the combined drawing of all its parts, kept up to
   * date for previews, export, duplicate checks and older app versions.
   */
  geometryId: string;
  /** "multi" = a card that holds several drawings (backup schema 3). Absent = an ordinary card. */
  kind?: "card" | "multi";
  /** Only on a multi-drawing card: its drawings, each an ordinary card. */
  parts?: DiagramPart[];
  title: string;
  source: string;
  sourceReference?: DiagramSourceReference;
  tags: string[];
  content: string;
  visibility: "private" | "shared";
  collectionId?: string;
  collectionOrder?: number;
  authorId?: string;
  createdAt: string;
  updatedAt: string;
}

/** A source resolved by Otzaria's library reference resolver. */
export interface DiagramSourceReference {
  bookUid?: string;
  bookId: string;
  type?: string;
  source?: string;
  title: string;
  reference: string;
  index?: number;
  isPdf?: boolean;
  bookPath?: string;
}

export interface PersonalNote {
  id: string;
  explanationId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramCollection {
  id: string;
  title: string;
  source?: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramTag {
  id: string;
  title: string;
  createdAt: string;
}

/**
 * Legacy "linked drawings" (D-030), removed from the app by D-094. Old data is
 * still read and written in backups so nothing the user wrote is lost silently.
 */
export interface DiagramLink {
  id: string;
  fromExplanationId: string;
  toExplanationId: string;
  condition: string;
  createdAt: string;
}

/** Developer feedback kept locally and exported only after an explicit user action. */
export interface FeedbackContext {
  location: string;
  targetId?: string;
  targetLabel?: string;
  details?: string;
}

export interface FeedbackNote {
  id: string;
  context: FeedbackContext;
  content: string;
  createdAt: string;
  /** D-137: מתי נשלחה למפתח. חסר = ממתינה לשליחה. */
  sentAt?: string;
  /** D-148: נמסרה לתור השליחה של אוצריא (לא היה חיבור). אוצריא אחראית להמשך, ואין לשלוח שוב. */
  queuedInOtzaria?: boolean;
  /** D-139: סיבת הכישלון בניסיון השליחה האחרון, להצגה למשתמש. */
  sendError?: string;
}

export interface DiagramDraft {
  id: string;
  explanationId?: string;
  baseGeometryId?: string;
  title?: string;
  explanation?: string;
  cells: CellRecord[];
  overlayCells?: OverlayCell[];
  annotations?: CanvasText[];
  /** Free pen/marker strokes on the board (schema 4, D-101). Absent = none. */
  strokes?: FreeStroke[];
  updatedAt: string;
  /** How the board saves to the library (schema 3, D-096). Absent = automatic. */
  saveMode?: "multi" | "single";
}

export interface LibraryBackup {
  format: "eruvin-notebook-backup";
  schemaVersion: number;
  exportedAt: string;
  cellTypes: CellTypeDefinition[];
  geometries: DiagramGeometry[];
  explanations: DiagramExplanation[];
  collections: DiagramCollection[];
  customTags: DiagramTag[];
  links: DiagramLink[];
  personalNotes: PersonalNote[];
  drafts?: DiagramDraft[];
}

export function fullCell(x: number, y: number, typeId: CellTypeId): CellRecord {
  return {
    x,
    y,
    regions: [{
      xStart: { n: 0, d: 1 },
      xEnd: { n: 1, d: 1 },
      yStart: { n: 0, d: 1 },
      yEnd: { n: 1, d: 1 },
      typeId,
    }],
  };
}
