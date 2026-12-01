import { canonicalizeGeometry, fingerprintGeometry } from "../domain/geometry";
import type { CanvasText, CellRecord, DiagramCollection, DiagramExplanation, DiagramGeometry, DiagramLink, DiagramSourceReference, DiagramTag, OverlayCell, PersonalNote } from "../domain/model";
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

export interface ExplanationDetailsInput { title: string; source: string; tags: string[]; content: string; personalNote: string }

export type SaveExplanationResult =
  | { kind: "saved"; explanation: DiagramExplanation; geometry: DiagramGeometry }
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

export async function createDiagramLink(fromExplanationId: string, toExplanationId: string, conditionInput: string): Promise<DiagramLink> {
  const condition = conditionInput.trim();
  if (!condition) throw new Error("צריך לכתוב מה הקשר בין הציורים.");
  if (fromExplanationId === toExplanationId) throw new Error("צריך לבחור ציור אחר לקישור.");
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction([EXPLANATIONS, LINKS], "readwrite");
    const explanationStore = transaction.objectStore(EXPLANATIONS);
    const [from, to] = await Promise.all([
      requestResult(explanationStore.get(fromExplanationId) as IDBRequest<DiagramExplanation | undefined>),
      requestResult(explanationStore.get(toExplanationId) as IDBRequest<DiagramExplanation | undefined>),
    ]);
    if (!from || !to) throw new Error("אחד ההסברים לקישור לא נמצא בספרייה.");
    const linksStore = transaction.objectStore(LINKS);
    const existing = await requestResult(linksStore.getAll() as IDBRequest<DiagramLink[]>);
    if (existing.some((link) => link.fromExplanationId === fromExplanationId && link.toExplanationId === toExplanationId && link.condition === condition)) {
      throw new Error("הקישור הזה כבר קיים.");
    }
    const link: DiagramLink = { id: crypto.randomUUID(), fromExplanationId, toExplanationId, condition, createdAt: new Date().toISOString() };
    linksStore.put(link);
    await transactionResult(transaction);
    return link;
  } finally { database.close(); }
}

export async function deleteDiagramLink(linkId: string): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(LINKS, "readwrite");
    transaction.objectStore(LINKS).delete(linkId);
    await transactionResult(transaction);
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
    return { kind: "saved", explanation, geometry: targetGeometry };
  } finally {
    database.close();
  }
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
    const links = await requestResult(transaction.objectStore(LINKS).getAll() as IDBRequest<DiagramLink[]>);
    for (const link of links.filter((item) => item.fromExplanationId === explanationId || item.toExplanationId === explanationId)) transaction.objectStore(LINKS).delete(link.id);
    const explanations = await requestResult(explanationStore.getAll() as IDBRequest<DiagramExplanation[]>);
    if (!explanations.some((item) => item.id !== explanationId && item.geometryId === explanation.geometryId)) {
      transaction.objectStore(GEOMETRIES).delete(explanation.geometryId);
    }
    await transactionResult(transaction);
  } finally {
    database.close();
  }
}
