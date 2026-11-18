import type { CellRecord } from "../domain/model";

const DATABASE_NAME = "eruvin-notebook";
const DATABASE_VERSION = 1;
const DRAFTS_STORE = "drafts";
const ACTIVE_DRAFT_ID = "active-board";

interface StoredDraft {
  id: string;
  schemaVersion: number;
  cells: CellRecord[];
  updatedAt: string;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("האחסון המקומי אינו זמין בדפדפן הזה"));
      return;
    }
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(DRAFTS_STORE)) {
        database.createObjectStore(DRAFTS_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("פתיחת האחסון נכשלה"));
    request.onblocked = () => reject(new Error("האחסון המקומי עסוק בלשונית אחרת"));
  });
}

export async function loadActiveDraft(): Promise<StoredDraft | undefined> {
  const database = await openDatabase();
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

export async function saveActiveDraft(cells: CellRecord[]): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(DRAFTS_STORE, "readwrite");
      transaction.objectStore(DRAFTS_STORE).put({
        id: ACTIVE_DRAFT_ID,
        schemaVersion: 1,
        cells,
        updatedAt: new Date().toISOString(),
      } satisfies StoredDraft);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("שמירת הטיוטה נכשלה"));
      transaction.onabort = () => reject(transaction.error ?? new Error("שמירת הטיוטה בוטלה"));
    });
  } finally {
    database.close();
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return navigator.storage.persist();
}
