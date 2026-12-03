import { canonicalizeGeometry, fingerprintGeometry } from "../domain/geometry";
import type { CanvasText, CellRecord, DiagramCollection, DiagramExplanation, DiagramGeometry, DiagramLink, DiagramPart, DiagramSourceReference, DiagramTag, OverlayCell, PersonalNote } from "../domain/model";
import { automaticPartTitle, composeParts, containersOf, isMultiCard, keepGaps, planMerge, resolvePartCollisions, type BoardLayers, type PartChange, type PlacedPart } from "../domain/multiDrawing";
import { DEFAULT_TAGS, normalizeTagId } from "../domain/tagRegistry";
import { openNotebookDatabase } from "./draftStorage";
import { markNotebookChanged } from "./backupReminder";

const GEOMETRIES = "geometries";
const EXPLANATIONS = "explanations";
const NOTES = "personalNotes";
const COLLECTIONS = "collections";
const CUSTOM_TAGS = "customTags";
const LINKS = "links";

export interface LibraryData {
  geometries: DiagramGeometry[];
  explanations: DiagramExplanation[];
  notes: PersonalNote[];
  collections: DiagramCollection[];
  customTags: DiagramTag[];
  /** Old "linked drawings" (D-030): read only so backups keep them; no screen shows them (D-099). */
  links: DiagramLink[];
}

export interface ExplanationInput {
  title: string;
  source: string;
  sourceReference?: DiagramSourceReference;
  tags: string[];
  content: string;
  personalNote: string;
}

/** A part that was moved aside inside a multi-drawing card because it grew into another drawing. */
export interface MovedPart { containerId: string; containerTitle: string; explanationId: string }

export interface ExplanationDetailsInput { title: string; source: string; tags: string[]; content: string; personalNote: string }

export type SaveExplanationResult =
  | { kind: "saved"; explanation: DiagramExplanation; geometry: DiagramGeometry; movedInContainers?: MovedPart[] }
  | { kind: "duplicate"; geometry: DiagramGeometry };

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("קריאת הספרייה נכשלה"));
  });
}

function transactionResult(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => { markNotebookChanged(); resolve(); };
    transaction.onerror = () => reject(transaction.error ?? new Error("שמירת הספרייה נכשלה"));
    transaction.onabort = () => reject(transaction.error ?? new Error("עדכון הספרייה בוטל"));
  });
}

function normalizeDiagramData(cells: CellRecord[], extras: { overlayCells?: OverlayCell[]; annotations?: CanvasText[] }) {
  const coordinates = [
    ...cells.flatMap((cell) => [{ x: cell.x, y: cell.y }, { x: cell.x + 1, y: cell.y + 1 }]),
    ...(extras.overlayCells ?? []).map(({ x, y }) => ({ x, y })),
    ...(extras.annotations ?? []).map(({ x, y }) => ({ x, y })),
  ];
  if (!coordinates.length) return undefined;
  const minX = Math.min(...coordinates.map((point) => point.x));
  const minY = Math.min(...coordinates.map((point) => point.y));
  const canonicalCells = canonicalizeGeometry(cells, 2).cells;
  const minCellX = cells.length ? Math.min(...cells.map((cell) => cell.x)) : minX;
  const minCellY = cells.length ? Math.min(...cells.map((cell) => cell.y)) : minY;
  const normalizedCells = canonicalCells.map((cell) => ({ ...cell, x: cell.x + minCellX - minX, y: cell.y + minCellY - minY }));
  const normalizedOverlays = (extras.overlayCells ?? []).map((item) => ({ ...item, x: Number((item.x - minX).toFixed(6)), y: Number((item.y - minY).toFixed(6)) }));
  const normalizedAnnotations = (extras.annotations ?? []).map((item) => ({ ...item, x: Number((item.x - minX).toFixed(6)), y: Number((item.y - minY).toFixed(6)) }));
  return { cells: normalizedCells, overlayCells: normalizedOverlays, annotations: normalizedAnnotations };
}

async function fingerprintDiagram(cells: CellRecord[], version: number, extras: { overlayCells?: OverlayCell[]; annotations?: CanvasText[] }): Promise<string | undefined> {
  if (version === 1) return fingerprintGeometry(cells, version);
  const normalized = normalizeDiagramData(cells, extras);
  if (!normalized) return undefined;
  const normalizedOverlays = normalized.overlayCells.map(({ id: _id, x, y, angle, typeId }) => ({ x, y, angle: Number(angle.toFixed(6)), typeId })).sort((a, b) => a.y - b.y || a.x - b.x || a.angle - b.angle || a.typeId.localeCompare(b.typeId));
  const normalizedAnnotations = normalized.annotations.map(({ id: _id, x, y, text, fontSize, bold, italic, underline, color, isComment }) => ({ x, y, text, fontSize, bold, italic, underline, color, ...(isComment ? { isComment: true } : {}) })).sort((a, b) => a.y - b.y || a.x - b.x || a.text.localeCompare(b.text));
  const serialized = JSON.stringify({ v: version, cells: normalized.cells, overlayCells: normalizedOverlays, annotations: normalizedAnnotations });
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(serialized));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function loadLibrary(): Promise<LibraryData> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction([GEOMETRIES, EXPLANATIONS, NOTES, COLLECTIONS, CUSTOM_TAGS, LINKS], "readonly");
    const [geometries, explanations, notes, collections, customTags, links] = await Promise.all([
      requestResult(transaction.objectStore(GEOMETRIES).getAll() as IDBRequest<DiagramGeometry[]>),
      requestResult(transaction.objectStore(EXPLANATIONS).getAll() as IDBRequest<DiagramExplanation[]>),
      requestResult(transaction.objectStore(NOTES).getAll() as IDBRequest<PersonalNote[]>),
      requestResult(transaction.objectStore(COLLECTIONS).getAll() as IDBRequest<DiagramCollection[]>),
      requestResult(transaction.objectStore(CUSTOM_TAGS).getAll() as IDBRequest<DiagramTag[]>),
      requestResult(transaction.objectStore(LINKS).getAll() as IDBRequest<DiagramLink[]>),
    ]);
    return { geometries, explanations, notes, collections, customTags, links };
  } finally {
    database.close();
  }
}

export async function updateExplanationDetails(explanationId: string, input: ExplanationDetailsInput): Promise<DiagramExplanation> {
  if (!input.title.trim()) throw new Error("צריך לתת שם להסבר.");
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction([EXPLANATIONS, NOTES], "readwrite");
    const explanations = transaction.objectStore(EXPLANATIONS); const notes = transaction.objectStore(NOTES);
    const existing = await requestResult(explanations.get(explanationId) as IDBRequest<DiagramExplanation | undefined>);
    if (!existing) throw new Error("הפרטים נערכו במקום אחר או שהציור נמחק.");
    const now = new Date().toISOString();
    const explanation: DiagramExplanation = {
      ...existing,
      title: input.title.trim(), source: input.source.trim(),
      ...(input.source.trim() !== existing.source ? { sourceReference: undefined } : {}),
      tags: [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))],
      content: input.content.trim(), updatedAt: now,
    };
    if (explanation.sourceReference === undefined) delete explanation.sourceReference;
    explanations.put(explanation);
    const currentNotes = await requestResult(notes.getAll() as IDBRequest<PersonalNote[]>);
    const currentNote = currentNotes.find((note) => note.explanationId === explanationId);
    if (input.personalNote.trim()) {
      notes.put({ id: currentNote?.id ?? crypto.randomUUID(), explanationId, content: input.personalNote.trim(), createdAt: currentNote?.createdAt ?? now, updatedAt: now } satisfies PersonalNote);
    } else if (currentNote) notes.delete(currentNote.id);
    await transactionResult(transaction);
    return explanation;
  } finally { database.close(); }
}

export async function addCustomTag(titleInput: string): Promise<DiagramTag> {
  const title = titleInput.trim();
  if (!title) throw new Error("צריך לכתוב שם לתגית.");
  const id = normalizeTagId(title);
  if (DEFAULT_TAGS.some((tag) => normalizeTagId(tag) === id)) throw new Error("התגית כבר נמצאת ברשימת ברירת המחדל.");
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(CUSTOM_TAGS, "readwrite");
    const store = transaction.objectStore(CUSTOM_TAGS);
    const existing = await requestResult(store.get(id) as IDBRequest<DiagramTag | undefined>);
    if (existing) throw new Error("התגית הזאת כבר קיימת.");
    const tag = { id, title, createdAt: new Date().toISOString() } satisfies DiagramTag;
    store.put(tag);
    await transactionResult(transaction);
    return tag;
  } finally { database.close(); }
}

export async function saveCollection(input: { title: string; source?: string; description?: string }, collectionId?: string): Promise<DiagramCollection> {
  const title = input.title.trim();
  if (!title) throw new Error("צריך לתת שם לאוסף.");
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(COLLECTIONS, "readwrite");
    const store = transaction.objectStore(COLLECTIONS);
    const existing = collectionId ? await requestResult(store.get(collectionId) as IDBRequest<DiagramCollection | undefined>) : undefined;
    if (collectionId && !existing) throw new Error("האוסף נערך במקום אחר או נמחק.");
    const now = new Date().toISOString();
    const collection: DiagramCollection = {
      id: existing?.id ?? crypto.randomUUID(), title,
      ...(input.source?.trim() ? { source: input.source.trim() } : {}),
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      createdAt: existing?.createdAt ?? now, updatedAt: now,
    };
    store.put(collection);
    await transactionResult(transaction);
    return collection;
  } finally {
    database.close();
  }
}

export async function deleteCollection(collectionId: string): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction([COLLECTIONS, EXPLANATIONS], "readwrite");
    const collectionStore = transaction.objectStore(COLLECTIONS);
    const explanationStore = transaction.objectStore(EXPLANATIONS);
    const collection = await requestResult(collectionStore.get(collectionId) as IDBRequest<DiagramCollection | undefined>);
    if (!collection) return;
    collectionStore.delete(collectionId);
    const explanations = await requestResult(explanationStore.getAll() as IDBRequest<DiagramExplanation[]>);
    for (const explanation of explanations.filter((item) => item.collectionId === collectionId)) {
      const { collectionId: _collectionId, collectionOrder: _collectionOrder, ...withoutCollection } = explanation;
      explanationStore.put(withoutCollection);
    }
    await transactionResult(transaction);
  } finally {
    database.close();
  }
}

export async function assignExplanationToCollection(explanationId: string, collectionId?: string): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const stores = collectionId ? [EXPLANATIONS, COLLECTIONS] : [EXPLANATIONS];
    const transaction = database.transaction(stores, "readwrite");
    const explanationStore = transaction.objectStore(EXPLANATIONS);
    const explanation = await requestResult(explanationStore.get(explanationId) as IDBRequest<DiagramExplanation | undefined>);
    if (!explanation) throw new Error("ההסבר לא נמצא בספרייה.");
    if (collectionId) {
      const collection = await requestResult(transaction.objectStore(COLLECTIONS).get(collectionId) as IDBRequest<DiagramCollection | undefined>);
      if (!collection) throw new Error("האוסף לא נמצא.");
      const explanations = await requestResult(explanationStore.getAll() as IDBRequest<DiagramExplanation[]>);
      const order = explanations.filter((item) => item.collectionId === collectionId).reduce((max, item) => Math.max(max, item.collectionOrder ?? -1), -1) + 1;
      explanationStore.put({ ...explanation, collectionId, collectionOrder: order, updatedAt: new Date().toISOString() });
    } else {
      const { collectionId: _collectionId, collectionOrder: _collectionOrder, ...withoutCollection } = explanation;
      explanationStore.put({ ...withoutCollection, updatedAt: new Date().toISOString() });
    }
    await transactionResult(transaction);
  } finally {
    database.close();
  }
}

export async function moveExplanationInCollection(explanationId: string, direction: -1 | 1): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(EXPLANATIONS, "readwrite");
    const store = transaction.objectStore(EXPLANATIONS);
    const explanations = await requestResult(store.getAll() as IDBRequest<DiagramExplanation[]>);
    const target = explanations.find((item) => item.id === explanationId);
    if (!target?.collectionId) throw new Error("ההסבר אינו משויך לאוסף.");
    const ordered = explanations.filter((item) => item.collectionId === target.collectionId)
      .sort((left, right) => (left.collectionOrder ?? 0) - (right.collectionOrder ?? 0));
    const index = ordered.findIndex((item) => item.id === explanationId);
    const other = ordered[index + direction];
    if (index < 0 || !other) return;
    const now = new Date().toISOString();
    store.put({ ...target, collectionOrder: other.collectionOrder, updatedAt: now });
    store.put({ ...other, collectionOrder: target.collectionOrder, updatedAt: now });
    await transactionResult(transaction);
  } finally {
    database.close();
  }
}

export async function saveExplanation(
  cells: CellRecord[], input: ExplanationInput, currentExplanationId?: string, baseGeometryId?: string,
  duplicateAction?: "attach",
  extras: { overlayCells?: OverlayCell[]; annotations?: CanvasText[] } = {},
): Promise<SaveExplanationResult> {
  const hasExtras = Boolean(extras.overlayCells?.length || extras.annotations?.length);
  const geometryVersion = hasExtras ? 2 : 1;
  const fingerprint = await fingerprintDiagram(cells, geometryVersion, extras);
  if (!fingerprint) throw new Error("צריך לצייר לפחות משבצת אחת, משבצת אלכסונית או כתיבה לפני שמירה לספרייה.");
  const normalized = hasExtras ? normalizeDiagramData(cells, extras) : undefined;
  const canonical = normalized?.cells ?? canonicalizeGeometry(cells, geometryVersion).cells;
  const database = await openNotebookDatabase();
  try {
    if (currentExplanationId && isMultiCard(await getExplanation(database, currentExplanationId))) throw new Error("כרטיס מרובה ציורים נשמר דרך שמירת כל הציורים שעל הלוח.");
    const check = database.transaction(GEOMETRIES, "readonly");
    const geometries = await requestResult(check.objectStore(GEOMETRIES).getAll() as IDBRequest<DiagramGeometry[]>);
    const match = geometries.find((geometry) => geometry.fingerprint === fingerprint);
    let targetGeometry = match;
    const isCurrentGeometry = !!(match && (match.id === baseGeometryId || (currentExplanationId && match.id === (await getExplanation(database, currentExplanationId))?.geometryId)));
    if (match && !isCurrentGeometry && !duplicateAction) return { kind: "duplicate", geometry: match };

    const transaction = database.transaction([GEOMETRIES, EXPLANATIONS, NOTES], "readwrite");
    const geometryStore = transaction.objectStore(GEOMETRIES);
    const explanationStore = transaction.objectStore(EXPLANATIONS);
    const noteStore = transaction.objectStore(NOTES);
    const existing = currentExplanationId ? await requestResult(explanationStore.get(currentExplanationId) as IDBRequest<DiagramExplanation | undefined>) : undefined;
    if (currentExplanationId && !existing) throw new Error("ההסבר נערך במקום אחר או נמחק. רענן את הספרייה ונסה שוב.");

    if (!targetGeometry) {
      targetGeometry = {
        id: crypto.randomUUID(), geometryVersion, fingerprint, cells: canonical,
        ...(extras.overlayCells?.length ? { overlayCells: (normalized?.overlayCells ?? extras.overlayCells).map((item) => ({ ...item, id: crypto.randomUUID() })) } : {}),
        ...(extras.annotations?.length ? { annotations: normalized?.annotations ?? extras.annotations } : {}),
        createdAt: new Date().toISOString(),
      };
      geometryStore.put(targetGeometry);
    }
    const now = new Date().toISOString();
    const explanation: DiagramExplanation = {
      id: existing?.id ?? crypto.randomUUID(),
      geometryId: targetGeometry.id,
      title: input.title.trim(),
      source: input.source.trim(),
      ...(input.sourceReference ? { sourceReference: input.sourceReference } : {}),
      tags: [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))],
      content: input.content.trim(),
      visibility: "private",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    explanationStore.put(explanation);
    const noteText = input.personalNote.trim();
    if (noteText) {
      const oldNote = await requestResult(noteStore.getAll() as IDBRequest<PersonalNote[]>);
      const currentNote = oldNote.find((note) => note.explanationId === explanation.id);
      const note: PersonalNote = {
        id: currentNote?.id ?? crypto.randomUUID(), explanationId: explanation.id, content: noteText,
        createdAt: currentNote?.createdAt ?? now, updatedAt: now,
      };
      noteStore.put(note);
    } else {
      const oldNote = await requestResult(noteStore.getAll() as IDBRequest<PersonalNote[]>);
      for (const note of oldNote.filter((item) => item.explanationId === explanation.id)) noteStore.delete(note.id);
    }

    if (existing && existing.geometryId !== targetGeometry.id) {
      const all = await requestResult(explanationStore.getAll() as IDBRequest<DiagramExplanation[]>);
      if (!all.some((item) => item.id !== explanation.id && item.geometryId === existing.geometryId)) geometryStore.delete(existing.geometryId);
    }
    const done = transactionResult(transaction);
    await done;
    if (existing && existing.geometryId !== targetGeometry.id) {
      const library = await loadLibrary();
      const containers = containersOf(explanation.id, library.explanations).map((item) => item.id);
      const oldGeometry = geometries.find((item) => item.id === existing.geometryId);
      if (containers.length) {
        // The card was opened alone at its stored place, so how far normalising moved the drawing is how far
        // its origin moved: cells added on the left or top (D-103).
        const shift = normalisingShift(cells, extras, targetGeometry);
        const rebuilt = await rebuildMultiCards(containers, oldGeometry && shift ? [{ explanationId: explanation.id, oldGeometry, shift }] : []);
        return { kind: "saved", explanation, geometry: targetGeometry, movedInContainers: rebuilt.moved };
      }
    }
    return { kind: "saved", explanation, geometry: targetGeometry };
  } finally {
    database.close();
  }
}

/** How far normalising moved a drawing: where its stored geometry's first element was on the board. */
function normalisingShift(cells: readonly CellRecord[], extras: { overlayCells?: OverlayCell[]; annotations?: CanvasText[] }, geometry: DiagramGeometry): { x: number; y: number } | undefined {
  const min = (values: number[]) => Math.min(...values);
  if (cells.length && geometry.cells.length) return { x: min(cells.map((cell) => cell.x)) - min(geometry.cells.map((cell) => cell.x)), y: min(cells.map((cell) => cell.y)) - min(geometry.cells.map((cell) => cell.y)) };
  const overlays = extras.overlayCells ?? []; const stored = geometry.overlayCells ?? [];
  if (overlays.length && stored.length) return { x: Math.round(min(overlays.map((item) => item.x)) - min(stored.map((item) => item.x))), y: Math.round(min(overlays.map((item) => item.y)) - min(stored.map((item) => item.y))) };
  return undefined;
}

async function getExplanation(database: IDBDatabase, id: string): Promise<DiagramExplanation | undefined> {
  const transaction = database.transaction(EXPLANATIONS, "readonly");
  return requestResult(transaction.objectStore(EXPLANATIONS).get(id) as IDBRequest<DiagramExplanation | undefined>);
}

export async function deleteExplanation(explanationId: string): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction([GEOMETRIES, EXPLANATIONS, NOTES, LINKS], "readwrite");
    const explanationStore = transaction.objectStore(EXPLANATIONS);
    const explanation = await requestResult(explanationStore.get(explanationId) as IDBRequest<DiagramExplanation | undefined>);
    if (!explanation) return;
    explanationStore.delete(explanationId);
    const notes = await requestResult(transaction.objectStore(NOTES).getAll() as IDBRequest<PersonalNote[]>);
    for (const note of notes.filter((item) => item.explanationId === explanationId)) transaction.objectStore(NOTES).delete(note.id);
    // Old "linked drawings" (D-030) have no screen any more (D-099), but a link to a deleted card would break the backup.
    const links = await requestResult(transaction.objectStore(LINKS).getAll() as IDBRequest<DiagramLink[]>);
    for (const link of links.filter((item) => item.fromExplanationId === explanationId || item.toExplanationId === explanationId)) transaction.objectStore(LINKS).delete(link.id);
    const explanations = await requestResult(explanationStore.getAll() as IDBRequest<DiagramExplanation[]>);
    if (!explanations.some((item) => item.id !== explanationId && item.geometryId === explanation.geometryId)) {
      transaction.objectStore(GEOMETRIES).delete(explanation.geometryId);
    }
    const containers = containersOf(explanationId, explanations);
    const now = new Date().toISOString();
    for (const container of containers) explanationStore.put({ ...container, parts: (container.parts ?? []).filter((part) => part.explanationId !== explanationId), updatedAt: now });
    await transactionResult(transaction);
    if (containers.length) await rebuildMultiCards(containers.map((item) => item.id));
  } finally {
    database.close();
  }
}

// ---------------------------------------------------------------------------
// Multi-drawing cards (D-094, D-095)
// ---------------------------------------------------------------------------

interface PreparedGeometry {
  fingerprint: string;
  geometryVersion: number;
  cells: CellRecord[];
  overlayCells?: OverlayCell[];
  annotations?: CanvasText[];
}

/** Computes everything a geometry record needs. Async (hashing), so it runs before any transaction opens. */
async function prepareGeometry(layers: BoardLayers): Promise<PreparedGeometry | undefined> {
  const extras = { overlayCells: layers.overlayCells, annotations: layers.annotations };
  const hasExtras = Boolean(extras.overlayCells.length || extras.annotations.length);
  const geometryVersion = hasExtras ? 2 : 1;
  const fingerprint = await fingerprintDiagram(layers.cells, geometryVersion, extras);
  if (!fingerprint) return undefined;
  const normalized = hasExtras ? normalizeDiagramData(layers.cells, extras) : undefined;
  return {
    fingerprint, geometryVersion,
    cells: normalized?.cells ?? canonicalizeGeometry(layers.cells, geometryVersion).cells,
    ...(extras.overlayCells.length ? { overlayCells: (normalized?.overlayCells ?? extras.overlayCells).map((item) => ({ ...item, id: crypto.randomUUID() })) } : {}),
    ...(extras.annotations.length ? { annotations: normalized?.annotations ?? extras.annotations } : {}),
  };
}

/** Reuses a stored geometry with the same fingerprint, or stores a new one (inside the caller's transaction). */
function findOrCreateGeometry(store: IDBObjectStore, known: DiagramGeometry[], prepared: PreparedGeometry): DiagramGeometry {
  const match = known.find((geometry) => geometry.fingerprint === prepared.fingerprint);
  if (match) return match;
  const geometry: DiagramGeometry = { id: crypto.randomUUID(), ...prepared, createdAt: new Date().toISOString() };
  store.put(geometry);
  known.push(geometry);
  return geometry;
}

/** Deletes the given geometries if no card uses them any more (inside the caller's transaction). */
async function dropUnusedGeometries(transaction: IDBTransaction, candidates: Iterable<string>): Promise<void> {
  const explanations = await requestResult(transaction.objectStore(EXPLANATIONS).getAll() as IDBRequest<DiagramExplanation[]>);
  const used = new Set(explanations.map((item) => item.geometryId));
  for (const id of new Set(candidates)) if (!used.has(id)) transaction.objectStore(GEOMETRIES).delete(id);
}

function placedParts(parts: readonly DiagramPart[], explanations: readonly DiagramExplanation[], geometries: readonly DiagramGeometry[]): PlacedPart[] {
  return parts.flatMap((part) => {
    const explanation = explanations.find((item) => item.id === part.explanationId);
    const geometry = explanation && geometries.find((item) => item.id === explanation.geometryId);
    return explanation && geometry && !isMultiCard(explanation) ? [{ ...part, geometry }] : [];
  });
}

/**
 * Brings multi-drawing cards up to date after one of their parts changed: a
 * part that grew pushes the parts beside it so the gaps stay (`changes`, D-103),
 * a part that still touches another part is moved aside, drops parts that no longer
 * exist, and stores the combined drawing again. A card left with no parts
 * becomes an ordinary card that keeps its last combined drawing (D-095).
 */
export async function rebuildMultiCards(containerIds: readonly string[], changes: readonly PartChange[] = []): Promise<{ moved: MovedPart[] }> {
  const library = await loadLibrary();
  const moved: MovedPart[] = [];
  const updates: Array<{ container: DiagramExplanation; parts: DiagramPart[]; prepared?: PreparedGeometry }> = [];
  for (const id of new Set(containerIds)) {
    const container = library.explanations.find((item) => item.id === id);
    if (!container || !isMultiCard(container)) continue;
    // A drawing that grew pushes the drawings beside it, so the gaps stay as drawn (D-103); touching is the last resort.
    const placed = changes.reduce((parts, change) => keepGaps(parts, change), placedParts(container.parts ?? [], library.explanations, library.geometries));
    const { positions, moved: movedIds } = resolvePartCollisions(placed);
    const parts = placed.map((part, index) => ({ explanationId: part.explanationId, ...positions[index]! }));
    for (const explanationId of movedIds) moved.push({ containerId: container.id, containerTitle: container.title, explanationId });
    const composed = composeParts(placed.map((part, index) => ({ ...part, ...positions[index]! })));
    updates.push({ container, parts, prepared: await prepareGeometry(composed) });
  }
  if (!updates.length) return { moved };
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction([GEOMETRIES, EXPLANATIONS], "readwrite");
    const geometryStore = transaction.objectStore(GEOMETRIES);
    const explanationStore = transaction.objectStore(EXPLANATIONS);
    const known = await requestResult(geometryStore.getAll() as IDBRequest<DiagramGeometry[]>);
    const now = new Date().toISOString();
    const oldGeometries: string[] = [];
    for (const { container, parts, prepared } of updates) {
      const current = await requestResult(explanationStore.get(container.id) as IDBRequest<DiagramExplanation | undefined>);
      if (!current || !isMultiCard(current)) continue;
      if (!parts.length || !prepared) {
        const { kind: _kind, parts: _parts, ...ordinary } = current;
        explanationStore.put({ ...ordinary, updatedAt: now });
        continue;
      }
      const geometry = findOrCreateGeometry(geometryStore, known, prepared);
      if (geometry.id !== current.geometryId) oldGeometries.push(current.geometryId);
      explanationStore.put({ ...current, parts, geometryId: geometry.id, updatedAt: now });
    }
    await dropUnusedGeometries(transaction, oldGeometries);
    await transactionResult(transaction);
    return { moved };
  } finally { database.close(); }
}

/** One drawing of a board saved as a multi-drawing card. */
export interface MultiPartInput {
  /** The part's own card when it already exists (matched by shared cells). */
  explanationId?: string;
  /** Name and explanation for the part; empty title = keep the existing name or name it automatically. */
  title?: string;
  content?: string;
  layers: BoardLayers;
  origin: { x: number; y: number };
}

export interface SaveMultiCardResult { container: DiagramExplanation; parts: DiagramExplanation[]; geometry: DiagramGeometry; movedInContainers: MovedPart[] }

/**
 * Saves a whole board as a multi-drawing card in one transaction: every
 * drawing updates its own card (or creates one), and the multi-drawing card
 * keeps the list of parts with their place and the combined drawing. Parts
 * removed from the board leave the card but stay in the library.
 */
export async function saveMultiCard(input: ExplanationInput, partInputs: readonly MultiPartInput[], containerId?: string): Promise<SaveMultiCardResult> {
  if (!input.title.trim()) throw new Error("צריך לתת שם לכרטיס.");
  if (!partInputs.length) throw new Error("צריך לצייר לפחות ציור אחד לפני שמירה לספרייה.");
  const preparedParts = await Promise.all(partInputs.map((part) => prepareGeometry(part.layers)));
  if (preparedParts.some((item) => !item)) throw new Error("אחד הציורים ריק ולא ניתן לשמור אותו.");
  const combined = await prepareGeometry({
    cells: partInputs.flatMap((part) => part.layers.cells),
    overlayCells: partInputs.flatMap((part) => part.layers.overlayCells),
    annotations: partInputs.flatMap((part) => part.layers.annotations),
  });
  if (!combined) throw new Error("צריך לצייר לפחות ציור אחד לפני שמירה לספרייה.");
  const database = await openNotebookDatabase();
  let result: Omit<SaveMultiCardResult, "movedInContainers">;
  const changedPartIds: string[] = [];
  const partChanges: PartChange[] = [];
  try {
    const transaction = database.transaction([GEOMETRIES, EXPLANATIONS, NOTES], "readwrite");
    const geometryStore = transaction.objectStore(GEOMETRIES);
    const explanationStore = transaction.objectStore(EXPLANATIONS);
    const known = await requestResult(geometryStore.getAll() as IDBRequest<DiagramGeometry[]>);
    const existing = containerId ? await requestResult(explanationStore.get(containerId) as IDBRequest<DiagramExplanation | undefined>) : undefined;
    if (containerId && !existing) throw new Error("הכרטיס נערך במקום אחר או נמחק. רענן את הספרייה ונסה שוב.");
    if (existing && !isMultiCard(existing)) {
      const all = await requestResult(explanationStore.getAll() as IDBRequest<DiagramExplanation[]>);
      if (containersOf(existing.id, all).length) throw new Error("הציור הזה הוא חלק מכרטיס מרובה ציורים, ולכן נשמר ככרטיס אחד.");
    }
    const now = new Date().toISOString();
    const oldGeometries: string[] = existing ? [existing.geometryId] : [];
    const usedIds = new Set<string>();
    const savedParts: DiagramExplanation[] = [];
    for (const [index, part] of partInputs.entries()) {
      const geometry = findOrCreateGeometry(geometryStore, known, preparedParts[index]!);
      const current = part.explanationId && !usedIds.has(part.explanationId)
        ? await requestResult(explanationStore.get(part.explanationId) as IDBRequest<DiagramExplanation | undefined>)
        : undefined;
      const title = part.title?.trim() || current?.title || automaticPartTitle(input.title, index);
      const card: DiagramExplanation = current && !isMultiCard(current)
        ? { ...current, geometryId: geometry.id, title, ...(part.content !== undefined ? { content: part.content.trim() } : {}), updatedAt: current.geometryId !== geometry.id || current.title !== title || (part.content !== undefined && part.content.trim() !== current.content) ? now : current.updatedAt }
        : {
          id: crypto.randomUUID(), geometryId: geometry.id, title,
          source: input.source.trim(), ...(input.sourceReference ? { sourceReference: input.sourceReference } : {}),
          tags: [], content: part.content?.trim() ?? "", visibility: "private", createdAt: now, updatedAt: now,
        };
      if (current && current.geometryId !== geometry.id) {
        oldGeometries.push(current.geometryId); changedPartIds.push(card.id);
        // Where it was in this card and where it is now: other cards that hold it keep their gaps too (D-103).
        const oldPlace = existing?.parts?.find((item) => item.explanationId === card.id);
        const oldGeometry = known.find((item) => item.id === current.geometryId);
        if (oldPlace && oldGeometry) partChanges.push({ explanationId: card.id, oldGeometry, shift: { x: part.origin.x - oldPlace.x, y: part.origin.y - oldPlace.y } });
      }
      usedIds.add(card.id);
      explanationStore.put(card);
      savedParts.push(card);
    }
    const geometry = findOrCreateGeometry(geometryStore, known, combined);
    const container: DiagramExplanation = {
      ...(existing ?? {}),
      id: existing?.id ?? crypto.randomUUID(),
      geometryId: geometry.id,
      kind: "multi",
      parts: savedParts.map((card, index) => ({ explanationId: card.id, x: partInputs[index]!.origin.x, y: partInputs[index]!.origin.y })),
      title: input.title.trim(),
      source: input.source.trim(),
      tags: [...new Set(input.tags.map((tag) => tag.trim()).filter(Boolean))],
      content: input.content.trim(),
      visibility: existing?.visibility ?? "private",
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    if (input.sourceReference) container.sourceReference = input.sourceReference;
    else delete container.sourceReference;
    explanationStore.put(container);
    await writePersonalNote(transaction.objectStore(NOTES), container.id, input.personalNote, now);
    await dropUnusedGeometries(transaction, oldGeometries);
    await transactionResult(transaction);
    result = { container, parts: savedParts, geometry };
  } finally { database.close(); }
  // Parts shared with other multi-drawing cards: bring those cards up to date too.
  const library = await loadLibrary();
  const others = changedPartIds.flatMap((id) => containersOf(id, library.explanations)).map((item) => item.id).filter((id) => id !== result.container.id);
  const rebuilt = others.length ? await rebuildMultiCards(others, partChanges) : { moved: [] };
  return { ...result, movedInContainers: rebuilt.moved };
}

async function writePersonalNote(store: IDBObjectStore, explanationId: string, text: string, now: string): Promise<void> {
  const notes = await requestResult(store.getAll() as IDBRequest<PersonalNote[]>);
  const current = notes.find((note) => note.explanationId === explanationId);
  if (text.trim()) store.put({ id: current?.id ?? crypto.randomUUID(), explanationId, content: text.trim(), createdAt: current?.createdAt ?? now, updatedAt: now } satisfies PersonalNote);
  else for (const note of notes.filter((item) => item.explanationId === explanationId)) store.delete(note.id);
}

/**
 * Merges cards into a new multi-drawing card. The chosen cards become its
 * parts: they are not copied and not deleted. A chosen multi-drawing card
 * contributes its parts (and itself stays as it is).
 */
export async function mergeIntoMultiCard(explanationIds: readonly string[], input: { title: string; source?: string; content?: string; tags?: string[] }): Promise<DiagramExplanation> {
  if (!input.title.trim()) throw new Error("צריך לתת שם לכרטיס.");
  const library = await loadLibrary();
  const selected = explanationIds.map((id) => library.explanations.find((item) => item.id === id));
  if (selected.some((item) => !item)) throw new Error("אחד הכרטיסים שנבחרו כבר אינו בספרייה.");
  const parts = planMerge(selected as DiagramExplanation[], library.explanations, library.geometries);
  if (parts.length < 2) throw new Error("צריך לבחור לפחות שני ציורים שונים למיזוג.");
  const placed = placedParts(parts, library.explanations, library.geometries);
  const prepared = await prepareGeometry(composeParts(placed));
  if (!prepared) throw new Error("הציורים שנבחרו ריקים.");
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction([GEOMETRIES, EXPLANATIONS], "readwrite");
    const known = await requestResult(transaction.objectStore(GEOMETRIES).getAll() as IDBRequest<DiagramGeometry[]>);
    const geometry = findOrCreateGeometry(transaction.objectStore(GEOMETRIES), known, prepared);
    const now = new Date().toISOString();
    const container: DiagramExplanation = {
      id: crypto.randomUUID(), geometryId: geometry.id, kind: "multi", parts,
      title: input.title.trim(), source: input.source?.trim() ?? "", tags: [...new Set((input.tags ?? []).map((tag) => tag.trim()).filter(Boolean))],
      content: input.content?.trim() ?? "", visibility: "private", createdAt: now, updatedAt: now,
    };
    transaction.objectStore(EXPLANATIONS).put(container);
    await transactionResult(transaction);
    return container;
  } finally { database.close(); }
}

/** Adds existing ordinary cards to a multi-drawing card, to the left of its drawings. */
export async function addPartsToMultiCard(containerId: string, explanationIds: readonly string[]): Promise<{ moved: MovedPart[] }> {
  const library = await loadLibrary();
  const container = library.explanations.find((item) => item.id === containerId);
  if (!container || !isMultiCard(container)) throw new Error("כרטיס מרובה הציורים לא נמצא.");
  const current = container.parts ?? [];
  const additions = explanationIds.filter((id) => id !== containerId && !current.some((part) => part.explanationId === id));
  if (additions.some((id) => isMultiCard(library.explanations.find((item) => item.id === id)))) throw new Error("אי אפשר להכניס כרטיס מרובה ציורים לתוך כרטיס אחר. השתמשו במיזוג.");
  const placedCurrent = placedParts(current, library.explanations, library.geometries);
  let right = placedCurrent.length ? Math.min(...placedCurrent.flatMap((part) => part.geometry.cells.map((cell) => cell.x + part.x))) : 0;
  const positioned = [...current, ...additions.map((explanationId) => {
    const explanation = library.explanations.find((item) => item.id === explanationId);
    const geometry = explanation && library.geometries.find((item) => item.id === explanation.geometryId);
    if (!geometry) throw new Error("אחד הציורים שנבחרו חסר בספריה.");
    right = right - 3 - Math.max(1, ...geometry.cells.map((cell) => cell.x + 1));
    return { explanationId, x: right, y: 0 };
  })];
  await updateContainerParts(containerId, positioned);
  return rebuildMultiCards([containerId]);
}

async function updateContainerParts(containerId: string, parts: DiagramPart[]): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(EXPLANATIONS, "readwrite");
    const store = transaction.objectStore(EXPLANATIONS);
    const container = await requestResult(store.get(containerId) as IDBRequest<DiagramExplanation | undefined>);
    if (!container || !isMultiCard(container)) throw new Error("כרטיס מרובה הציורים לא נמצא.");
    store.put({ ...container, parts, updatedAt: new Date().toISOString() });
    await transactionResult(transaction);
  } finally { database.close(); }
}

/** Takes one drawing out of a multi-drawing card; it stays in the library as an ordinary card. */
export async function detachPart(containerId: string, explanationId: string): Promise<void> {
  const library = await loadLibrary();
  const container = library.explanations.find((item) => item.id === containerId);
  if (!container || !isMultiCard(container)) throw new Error("כרטיס מרובה הציורים לא נמצא.");
  await updateContainerParts(containerId, (container.parts ?? []).filter((part) => part.explanationId !== explanationId));
  await rebuildMultiCards([containerId]);
}

/** Deletes only the multi-drawing card itself. Its drawings stay as ordinary cards. */
export async function dissolveMultiCard(containerId: string): Promise<void> {
  const library = await loadLibrary();
  const container = library.explanations.find((item) => item.id === containerId);
  if (!container) return;
  if (!isMultiCard(container)) throw new Error("הכרטיס אינו כרטיס מרובה ציורים.");
  await deleteExplanation(containerId);
}

/** Turns a multi-drawing card into an ordinary card (keeps its combined drawing and texts; its parts stay in the library). */
export async function makeOrdinaryCard(containerId: string): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(EXPLANATIONS, "readwrite");
    const store = transaction.objectStore(EXPLANATIONS);
    const container = await requestResult(store.get(containerId) as IDBRequest<DiagramExplanation | undefined>);
    if (container && isMultiCard(container)) {
      const { kind: _kind, parts: _parts, ...ordinary } = container;
      store.put({ ...ordinary, updatedAt: new Date().toISOString() });
    }
    await transactionResult(transaction);
  } finally { database.close(); }
}
