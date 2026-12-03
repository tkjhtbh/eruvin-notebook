import type { CanvasText, CellRecord, OverlayCell } from "../domain/model";
import type { FreeStroke } from "../domain/freeStrokes";
import { DEFAULT_TAGS, normalizeTagId } from "../domain/tagRegistry";
import { markNotebookChanged } from "./backupReminder";

const DATABASE_NAME = "eruvin-notebook";
/**
 * 7 (D-095): cards may be multi-drawing cards (`kind: "multi"`, `parts`). The
 * fields are optional on the existing "explanations" store, so the upgrade
 * creates nothing new; the bump stops an older app from opening data it would
 * not understand. The "links" store stays only so old backups keep their data.
 */
export const DATABASE_VERSION = 7;
/**
 * Draft schema 2 (D-101): drafts may carry `strokes`. The field is optional, so a
 * schema 1 draft is read as having no strokes; nothing is rewritten on upgrade.
 */
export const DRAFT_SCHEMA_VERSION = 2;
const DRAFTS_STORE = "drafts";
const FEEDBACK_STORE = "feedbackNotes";
const ACTIVE_DRAFT_ID = "active-board";
const LIBRARY_STORES = ["geometries", "explanations", "personalNotes", "collections", "customTags", "links"] as const;

export interface StoredDraft {
  id: string;
  schemaVersion: number;
  cells: CellRecord[];
  overlayCells?: OverlayCell[];
  annotations?: CanvasText[];
  updatedAt: string;
  explanationId?: string;
  baseGeometryId?: string;
  title?: string;
  explanation?: string;
  /** How the board saves to the library (D-096). Absent = automatic. */
  saveMode?: "multi" | "single";
  strokes?: FreeStroke[];
}

export interface DraftContext { explanationId?: string; baseGeometryId?: string; title?: string; explanation?: string; overlayCells?: OverlayCell[]; annotations?: CanvasText[]; saveMode?: "multi" | "single"; strokes?: FreeStroke[] }

function legacySource(value: unknown): string {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  const source = value as Record<string, unknown>;
  const page = source.daf ? `דף ${String(source.daf)}${source.side === "a" ? " ע״א" : source.side === "b" ? " ע״ב" : ""}` : "";
  return [source.tractate, source.chapter, page, source.topic].filter((part) => typeof part === "string" && part.trim()).join(" · ");
}

export function openNotebookDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("האחסון המקומי אינו זמין בדפדפן הזה"));
      return;
    }
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = (event) => {
      const database = request.result;
      if (!database.objectStoreNames.contains(DRAFTS_STORE)) {
        database.createObjectStore(DRAFTS_STORE, { keyPath: "id" });
      }
      for (const store of LIBRARY_STORES) {
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(FEEDBACK_STORE)) database.createObjectStore(FEEDBACK_STORE, { keyPath: "id" });
      if ((event as IDBVersionChangeEvent).oldVersion < 4) {
        const explanationsStore = request.transaction!.objectStore("explanations");
        const customTagsStore = request.transaction!.objectStore("customTags");
        const defaults = new Set(DEFAULT_TAGS.map(normalizeTagId));
        const migratedTags = new Set<string>();
        const getExplanations = explanationsStore.getAll();
        getExplanations.onsuccess = () => {
          for (const raw of getExplanations.result as Array<Record<string, unknown>>) {
            const previousSource = raw.source;
            const source = legacySource(previousSource);
            if (source !== previousSource) explanationsStore.put({ ...raw, source });
            const tags = Array.isArray(raw.tags) ? raw.tags : [];
            for (const item of tags) {
              if (typeof item !== "string" || !item.trim()) continue;
              const title = item.trim();
              const id = normalizeTagId(title);
              if (defaults.has(id) || migratedTags.has(id)) continue;
              migratedTags.add(id);
              customTagsStore.put({ id, title, createdAt: new Date().toISOString() });
            }
          }
        };
        const collectionsStore = request.transaction!.objectStore("collections");
        const getCollections = collectionsStore.getAll();
        getCollections.onsuccess = () => {
          for (const raw of getCollections.result as Array<Record<string, unknown>>) {
            if (raw.source && typeof raw.source === "object") collectionsStore.put({ ...raw, source: legacySource(raw.source) });
          }
        };
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("פתיחת האחסון נכשלה"));
    request.onblocked = () => reject(new Error("האחסון המקומי עסוק בלשונית אחרת"));
  });
}

export async function loadActiveDraft(): Promise<StoredDraft | undefined> {
  const database = await openNotebookDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(DRAFTS_STORE, "readonly");
      const request = transaction.objectStore(DRAFTS_STORE).get(ACTIVE_DRAFT_ID);
      request.onsuccess = () => resolve(request.result as StoredDraft | undefined);
      request.onerror = () => reject(request.error ?? new Error("טעינת הטיוטה נכשלה"));
    });
  } finally {
    database.close();
  }
}

export async function saveActiveDraft(cells: CellRecord[], context: DraftContext = {}): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(DRAFTS_STORE, "readwrite");
      transaction.objectStore(DRAFTS_STORE).put({
        id: ACTIVE_DRAFT_ID,
        schemaVersion: DRAFT_SCHEMA_VERSION,
        cells,
        updatedAt: new Date().toISOString(),
        ...context,
      } satisfies StoredDraft);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("שמירת הטיוטה נכשלה"));
      transaction.onabort = () => reject(transaction.error ?? new Error("שמירת הטיוטה בוטלה"));
    });
    markNotebookChanged();
  } finally {
    database.close();
  }
}

export async function saveDraftSnapshot(cells: CellRecord[], context: DraftContext = {}): Promise<StoredDraft> {
  const database = await openNotebookDatabase();
  const draft: StoredDraft = { id: `draft-${crypto.randomUUID()}`, schemaVersion: DRAFT_SCHEMA_VERSION, cells, updatedAt: new Date().toISOString(), ...context };
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(DRAFTS_STORE, "readwrite");
      transaction.objectStore(DRAFTS_STORE).put(draft);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("שמירת הציור הקודם נכשלה"));
      transaction.onabort = () => reject(transaction.error ?? new Error("שמירת הציור הקודם בוטלה"));
    });
    markNotebookChanged();
    return draft;
  } finally { database.close(); }
}

export async function loadDraftSnapshots(): Promise<StoredDraft[]> {
  const database = await openNotebookDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(DRAFTS_STORE, "readonly");
      const request = transaction.objectStore(DRAFTS_STORE).getAll();
      request.onsuccess = () => resolve((request.result as StoredDraft[]).filter((draft) => draft.id !== ACTIVE_DRAFT_ID).sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)));
      request.onerror = () => reject(request.error ?? new Error("טעינת הציורים הקודמים נכשלה"));
    });
  } finally { database.close(); }
}

export async function activateDraftSnapshot(id: string): Promise<StoredDraft> {
  const database = await openNotebookDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(DRAFTS_STORE, "readwrite");
      const store = transaction.objectStore(DRAFTS_STORE);
      const request = store.get(id);
      request.onsuccess = () => {
        const draft = request.result as StoredDraft | undefined;
        if (!draft) { transaction.abort(); reject(new Error("הציור השמור כבר אינו קיים.")); return; }
        store.put({ ...draft, id: ACTIVE_DRAFT_ID, updatedAt: new Date().toISOString() });
        store.delete(id);
        transaction.oncomplete = () => { markNotebookChanged(); resolve(draft); };
      };
      request.onerror = () => reject(request.error ?? new Error("פתיחת הציור השמור נכשלה"));
      transaction.onerror = () => reject(transaction.error ?? new Error("פתיחת הציור השמור נכשלה"));
    });
  } finally { database.close(); }
}

export async function deleteDraftSnapshot(id: string): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(DRAFTS_STORE, "readwrite");
      transaction.objectStore(DRAFTS_STORE).delete(id);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("מחיקת הציור נכשלה"));
    });
    markNotebookChanged();
  } finally { database.close(); }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}
