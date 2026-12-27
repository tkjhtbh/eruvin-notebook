import type { FreeStroke } from "../domain/freeStrokes";
import { sanitizeFreeStrokes } from "../domain/freeStrokes";
import { CELL_TYPES } from "../domain/cellTypes";
import type { CanvasText, CellRecord, DiagramDraft, DiagramGeometry, DiagramExplanation, DiagramCollection, DiagramLink, DiagramTag, LibraryBackup, OverlayCell, PersonalNote } from "../domain/model";
import { openNotebookDatabase } from "./draftStorage";
import type { StoredDraft } from "./draftStorage";
import { markNotebookChanged } from "./backupReminder";

const ACTIVE_DRAFT_ID = "active-board";
/**
 * 2 (D-091): cells may carry an optional manual `count` override. Version 1
 * files are identical minus that field, so they load unchanged (migration is a
 * no-op). Older app versions reject version 2, instead of silently dropping
 * the overrides.
 */
/**
 * 3 (D-095): cards may carry `kind: "multi"` and `parts` (multi-drawing cards).
 * Versions 1 and 2 have no such fields and load unchanged. Older app versions
 * reject version 3 instead of silently dropping the parts lists.
 */
/**
 * 5 (D-133): the tzurat hapetach cell type, and cells may carry `post`. Older
 * files load unchanged; older app versions reject version 5 instead of silently
 * not showing those cells.
 */
/** 7 (D-163): the lechi cell type. */
/** 6 (D-162): the beam cell type. Older app versions reject version 6 instead of silently not showing it. */
export const BACKUP_SCHEMA_VERSION = 7;
const SUPPORTED_BACKUP_SCHEMA_VERSIONS = new Set([1, 2, 3, 4, 5, 6, 7]);
const STORE_NAMES = ["drafts", "geometries", "explanations", "collections", "customTags", "personalNotes", "links"] as const;

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("קריאת נתוני הגיבוי נכשלה"));
  });
}

function transactionResult(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("שמירת הגיבוי נכשלה"));
    transaction.onabort = () => reject(transaction.error ?? new Error("ייבוא הגיבוי בוטל"));
  });
}

export async function createNotebookBackup(cells: CellRecord[], context: { explanationId?: string; baseGeometryId?: string; title?: string; explanation?: string; overlayCells?: OverlayCell[]; annotations?: CanvasText[]; saveMode?: "multi" | "single"; strokes?: FreeStroke[] }): Promise<LibraryBackup> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(STORE_NAMES, "readonly");
    const store = (name: typeof STORE_NAMES[number]) => transaction.objectStore(name);
    const [geometries, explanations, collections, customTags, personalNotes, links, storedDrafts] = await Promise.all([
      requestResult(store("geometries").getAll() as IDBRequest<DiagramGeometry[]>),
      requestResult(store("explanations").getAll() as IDBRequest<DiagramExplanation[]>),
      requestResult(store("collections").getAll() as IDBRequest<DiagramCollection[]>),
      requestResult(store("customTags").getAll() as IDBRequest<DiagramTag[]>),
      requestResult(store("personalNotes").getAll() as IDBRequest<PersonalNote[]>),
      requestResult(store("links").getAll() as IDBRequest<DiagramLink[]>),
      requestResult(store("drafts").getAll() as IDBRequest<StoredDraft[]>),
    ]);
    const draft: DiagramDraft = { id: ACTIVE_DRAFT_ID, cells, updatedAt: new Date().toISOString(), ...context };
    return {
      format: "eruvin-notebook-backup", schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: new Date().toISOString(),
      cellTypes: [...CELL_TYPES], geometries, explanations, collections, customTags, personalNotes, links,
      drafts: [...storedDrafts.filter((item) => item.id !== ACTIVE_DRAFT_ID), draft],
    };
  } finally { database.close(); }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === "string";
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);
const isSourceReference = (value: unknown): boolean => isObject(value)
  && isString(value.bookId) && isString(value.title) && isString(value.reference)
  && (value.bookUid === undefined || isString(value.bookUid))
  && (value.type === undefined || isString(value.type))
  && (value.source === undefined || isString(value.source))
  && (value.index === undefined || Number.isInteger(value.index))
  && (value.isPdf === undefined || typeof value.isPdf === "boolean")
  && (value.bookPath === undefined || isString(value.bookPath));

function validExtras(row: Record<string, unknown>, typeIds: Set<string>): boolean {
  if (row.strokes !== undefined && sanitizeFreeStrokes(row.strokes) === undefined) return false;
  const overlays = row.overlayCells;
  const annotations = row.annotations;
  const validOverlays = overlays === undefined || Array.isArray(overlays) && overlays.every((item) => isObject(item) && isString(item.id) && Number.isFinite(item.x) && Number.isFinite(item.y) && Number.isFinite(item.angle) && isString(item.typeId) && typeIds.has(item.typeId));
  const validAnnotations = annotations === undefined || Array.isArray(annotations) && annotations.every((item) => isObject(item) && isString(item.id) && Number.isFinite(item.x) && Number.isFinite(item.y) && isString(item.text) && item.text.length <= 5000 && Number.isFinite(item.fontSize) && (item.fontSize as number) >= 6 && (item.fontSize as number) <= 96 && (item.fontId === undefined || isString(item.fontId)) && typeof item.bold === "boolean" && typeof item.italic === "boolean" && typeof item.underline === "boolean" && isString(item.color) && /^#[0-9a-fA-F]{6}$/.test(item.color) && (item.isComment === undefined || typeof item.isComment === "boolean"));
  return validOverlays && validAnnotations;
}

function validCell(value: unknown, typeIds: Set<string>): value is CellRecord {
  if (!isObject(value) || !Number.isInteger(value.x) || !Number.isInteger(value.y) || !Array.isArray(value.regions)) return false;
  const countMode = (mode: unknown) => mode === undefined || mode === "count" || mode === "skip";
  if (value.count !== undefined && (!isObject(value.count) || !countMode(value.count.horizontal) || !countMode(value.count.vertical))) return false;
  const flag = (value: unknown) => value === undefined || typeof value === "boolean";
  if (value.post !== undefined && (!isObject(value.post) || !flag(value.post.horizontal) || !flag(value.post.vertical))) return false;
  const fractionValue = (fraction: unknown): number | undefined => {
    if (!isObject(fraction) || !Number.isInteger(fraction.n) || !Number.isInteger(fraction.d)
      || (fraction.d as number) <= 0 || (fraction.n as number) < 0 || (fraction.n as number) > (fraction.d as number)) return undefined;
    return (fraction.n as number) / (fraction.d as number);
  };
  return value.regions.every((region) => {
    if (!isObject(region) || !isString(region.typeId) || !typeIds.has(region.typeId)) return false;
    const xStart = fractionValue(region.xStart); const xEnd = fractionValue(region.xEnd);
    const yStart = fractionValue(region.yStart); const yEnd = fractionValue(region.yEnd);
    return xStart !== undefined && xEnd !== undefined && yStart !== undefined && yEnd !== undefined && xStart < xEnd && yStart < yEnd;
  });
}

/** `kind`/`parts` of a multi-drawing card (schema 3); absent on every older card. */
function validMultiFields(row: Record<string, unknown>): boolean {
  if (row.kind !== undefined && row.kind !== "card" && row.kind !== "multi") return false;
  if (row.parts === undefined) return true;
  return row.kind === "multi" && Array.isArray(row.parts) && row.parts.every((part) => isObject(part) && isString(part.explanationId) && Number.isFinite(part.x) && Number.isFinite(part.y));
}

function requireRows<T>(value: unknown, name: string, isRow: (row: unknown) => row is T): T[] {
  if (!Array.isArray(value) || !value.every(isRow)) throw new Error(`קובץ הגיבוי פגום: ${name}.`);
  return value;
}

export function validateNotebookBackup(value: unknown): LibraryBackup {
  if (!isObject(value) || value.format !== "eruvin-notebook-backup" || !SUPPORTED_BACKUP_SCHEMA_VERSIONS.has(value.schemaVersion as number) || !isString(value.exportedAt)) {
    throw new Error("קובץ הגיבוי אינו מוכר או שגרסתו אינה נתמכת.");
  }
  const cellTypes = requireRows(value.cellTypes, "סוגי משבצות", (row): row is LibraryBackup["cellTypes"][number] => isObject(row) && isString(row.id) && isString(row.label) && isString(row.color) && Number.isInteger(row.order) && (row.pattern === "solid" || row.pattern === "dots"));
  const typeIds = new Set(cellTypes.map((type) => type.id));
  const geometries = requireRows(value.geometries, "ציורים", (row): row is DiagramGeometry => isObject(row) && isString(row.id) && Number.isInteger(row.geometryVersion) && isString(row.fingerprint) && isString(row.createdAt) && Array.isArray(row.cells) && row.cells.every((cell) => validCell(cell, typeIds)) && validExtras(row, typeIds));
  const explanations = requireRows(value.explanations, "הסברים", (row): row is DiagramExplanation => isObject(row) && isString(row.id) && isString(row.geometryId) && isString(row.title) && isString(row.source) && (row.sourceReference === undefined || isSourceReference(row.sourceReference)) && isStringArray(row.tags) && isString(row.content) && (row.visibility === "private" || row.visibility === "shared") && isString(row.createdAt) && isString(row.updatedAt) && (row.collectionId === undefined || isString(row.collectionId)) && (row.collectionOrder === undefined || Number.isInteger(row.collectionOrder)) && validMultiFields(row));
  const collections = requireRows(value.collections, "אוספים", (row): row is DiagramCollection => isObject(row) && isString(row.id) && isString(row.title) && (row.source === undefined || isString(row.source)) && (row.description === undefined || isString(row.description)) && isString(row.createdAt) && isString(row.updatedAt));
  const customTags = requireRows(value.customTags, "תגיות אישיות", (row): row is DiagramTag => isObject(row) && isString(row.id) && isString(row.title) && isString(row.createdAt));
  const personalNotes = requireRows(value.personalNotes, "הערות אישיות", (row): row is PersonalNote => isObject(row) && isString(row.id) && isString(row.explanationId) && isString(row.content) && isString(row.createdAt) && isString(row.updatedAt));
  const links = requireRows(value.links, "קישורים", (row): row is DiagramLink => isObject(row) && isString(row.id) && isString(row.fromExplanationId) && isString(row.toExplanationId) && isString(row.condition) && isString(row.createdAt));
  const drafts = requireRows(value.drafts ?? [], "טיוטות", (row): row is DiagramDraft => isObject(row) && isString(row.id) && Array.isArray(row.cells) && row.cells.every((cell) => validCell(cell, typeIds)) && isString(row.updatedAt) && (row.strokes === undefined || sanitizeFreeStrokes(row.strokes) !== undefined) && (row.explanationId === undefined || isString(row.explanationId)) && (row.baseGeometryId === undefined || isString(row.baseGeometryId)) && (row.title === undefined || isString(row.title)) && (row.explanation === undefined || isString(row.explanation)) && (row.saveMode === undefined || row.saveMode === "multi" || row.saveMode === "single") && validExtras(row, typeIds));
  const unique = <T extends { id: string }>(rows: T[], label: string) => {
    if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error(`קובץ הגיבוי פגום: מזהים כפולים ב${label}.`);
  };
  unique(geometries, "ציורים"); unique(explanations, "הסברים"); unique(collections, "אוספים"); unique(customTags, "תגיות"); unique(personalNotes, "הערות");
  const geometryIds = new Set(geometries.map((row) => row.id));
  const explanationIds = new Set(explanations.map((row) => row.id));
  const collectionIds = new Set(collections.map((row) => row.id));
  if (explanations.some((row) => !geometryIds.has(row.geometryId) || (row.collectionId && !collectionIds.has(row.collectionId)))) throw new Error("קובץ הגיבוי פגום: הסבר מפנה לציור או לאוסף חסר.");
  if (personalNotes.some((row) => !explanationIds.has(row.explanationId))) throw new Error("קובץ הגיבוי פגום: הערה מפנה להסבר חסר.");
  const multiIds = new Set(explanations.filter((row) => row.kind === "multi").map((row) => row.id));
  if (explanations.some((row) => {
    const partIds = (row.parts ?? []).map((part) => part.explanationId);
    return new Set(partIds).size !== partIds.length || partIds.some((id) => id === row.id || !explanationIds.has(id) || multiIds.has(id));
  })) throw new Error("קובץ הגיבוי פגום: כרטיס מרובה ציורים מפנה לכרטיס חסר, לעצמו או לכרטיס מרובה ציורים אחר.");
  if (links.some((row) => !explanationIds.has(row.fromExplanationId) || !explanationIds.has(row.toExplanationId) || row.fromExplanationId === row.toExplanationId || !row.condition.trim())) throw new Error("קובץ הגיבוי פגום: קישור מפנה להסבר חסר, לעצמו או ללא תנאי.");
  // A draft may outlive the card it was opened from (the card was deleted in the library). The drawing
  // itself is whole, so only the dead link is dropped; refusing the file would lock the whole notebook (D-151).
  const linkedDrafts = drafts.map((row) => {
    const { explanationId, baseGeometryId, ...draft } = row;
    return {
      ...draft,
      ...(explanationId && explanationIds.has(explanationId) ? { explanationId } : {}),
      ...(baseGeometryId && geometryIds.has(baseGeometryId) ? { baseGeometryId } : {}),
    } as DiagramDraft;
  });
  unique(links, "קישורים");
  return { format: "eruvin-notebook-backup", schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: value.exportedAt, cellTypes, geometries, explanations, collections, customTags, personalNotes, links, drafts: linkedDrafts };
}

/** `replaceActiveDraft`: the user agreed that the drawing now on the board is replaced. Saved data is never overwritten. */
export async function importNotebookBackup(input: unknown, options: { replaceActiveDraft?: boolean } = {}): Promise<LibraryBackup> {
  const backup = validateNotebookBackup(input);
  const database = await openNotebookDatabase();
  try {
    const read = database.transaction(STORE_NAMES, "readonly");
    const store = (name: typeof STORE_NAMES[number]) => read.objectStore(name);
    const [geometries, explanations, collections, customTags, personalNotes, links, drafts] = await Promise.all([
      requestResult(store("geometries").getAll()), requestResult(store("explanations").getAll()),
      requestResult(store("collections").getAll()), requestResult(store("customTags").getAll()),
      requestResult(store("personalNotes").getAll()), requestResult(store("links").getAll()), requestResult(store("drafts").getAll() as IDBRequest<StoredDraft[]>),
    ]);
    const onlyEmptyDraft = drafts.every((draft) => draft.id === ACTIVE_DRAFT_ID && (options.replaceActiveDraft || (Array.isArray(draft.cells) && draft.cells.length === 0 && !draft.strokes?.length && !draft.overlayCells?.length && !draft.annotations?.length && !draft.explanationId && !draft.baseGeometryId)));
    if (geometries.length || explanations.length || collections.length || customTags.length || personalNotes.length || links.length || !onlyEmptyDraft) {
      throw new Error("כדי למנוע דריסה, אפשר לייבא רק לדפדפן שבו הספרייה ריקה. ייצא קודם גיבוי של הנתונים הקיימים.");
    }
    const transaction = database.transaction(STORE_NAMES, "readwrite");
    for (const row of backup.geometries) transaction.objectStore("geometries").put(row);
    for (const row of backup.explanations) transaction.objectStore("explanations").put(row);
    for (const row of backup.collections) transaction.objectStore("collections").put(row);
    for (const row of backup.customTags) transaction.objectStore("customTags").put(row);
    for (const row of backup.personalNotes) transaction.objectStore("personalNotes").put(row);
    for (const row of backup.links) transaction.objectStore("links").put(row);
    for (const row of backup.drafts ?? []) transaction.objectStore("drafts").put({ id: row.id, schemaVersion: 2, cells: row.cells, updatedAt: row.updatedAt, explanationId: row.explanationId, baseGeometryId: row.baseGeometryId, title: row.title, explanation: row.explanation, overlayCells: row.overlayCells, strokes: sanitizeFreeStrokes(row.strokes) ?? [], annotations: row.annotations, ...(row.saveMode ? { saveMode: row.saveMode } : {}) } satisfies StoredDraft);
    await transactionResult(transaction);
    return backup;
  } finally { database.close(); }
}

/** Replaces the browser working copy with an already-validated shared-folder file. */
export async function replaceNotebookWithBackup(input: unknown): Promise<LibraryBackup> {
  const backup = validateNotebookBackup(input);
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(STORE_NAMES, "readwrite");
    for (const name of STORE_NAMES) transaction.objectStore(name).clear();
    for (const row of backup.geometries) transaction.objectStore("geometries").put(row);
    for (const row of backup.explanations) transaction.objectStore("explanations").put(row);
    for (const row of backup.collections) transaction.objectStore("collections").put(row);
    for (const row of backup.customTags) transaction.objectStore("customTags").put(row);
    for (const row of backup.personalNotes) transaction.objectStore("personalNotes").put(row);
    for (const row of backup.links) transaction.objectStore("links").put(row);
    for (const row of backup.drafts ?? []) transaction.objectStore("drafts").put({ id: row.id, schemaVersion: 2, cells: row.cells, updatedAt: row.updatedAt, explanationId: row.explanationId, baseGeometryId: row.baseGeometryId, title: row.title, explanation: row.explanation, overlayCells: row.overlayCells, strokes: sanitizeFreeStrokes(row.strokes) ?? [], annotations: row.annotations, ...(row.saveMode ? { saveMode: row.saveMode } : {}) } satisfies StoredDraft);
    await transactionResult(transaction);
    markNotebookChanged();
    return backup;
  } finally { database.close(); }
}
