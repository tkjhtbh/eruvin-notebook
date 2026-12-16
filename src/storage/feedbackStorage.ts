import type { FeedbackContext, FeedbackNote } from "../domain/model";
import { openNotebookDatabase } from "./draftStorage";

const STORE_NAME = "feedbackNotes";

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("שמירת המשוב נכשלה."));
    transaction.onabort = () => reject(transaction.error ?? new Error("שמירת המשוב בוטלה."));
  });
}

export async function listFeedbackNotes(): Promise<FeedbackNote[]> {
  const database = await openNotebookDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve((request.result as FeedbackNote[]).sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
      request.onerror = () => reject(request.error ?? new Error("טעינת הערות המשוב נכשלה."));
    });
  } finally { database.close(); }
}

export async function saveFeedbackNote(context: FeedbackContext, content: string, existing?: FeedbackNote): Promise<FeedbackNote> {
  const note: FeedbackNote = existing
    ? { ...existing, context: { ...context }, content: content.trim(), sentAt: undefined, sendError: undefined, queuedInOtzaria: undefined }
    : { id: `feedback-${crypto.randomUUID()}`, context: { ...context }, content: content.trim(), createdAt: new Date().toISOString() };
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(note);
    await waitForTransaction(transaction);
    if (typeof window !== "undefined") window.dispatchEvent(new Event("eruvin-feedback-saved"));
    return note;
  } finally { database.close(); }
}

/** מסמן הערה כנשלחה, אבל רק אם התוכן שלה לא השתנה מאז השליחה (אחרת תישלח שוב). */
export async function markFeedbackSent(id: string, sentContent: string, sentAt: string, queuedInOtzaria = false): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id);
    request.onsuccess = () => {
      const current = request.result as FeedbackNote | undefined;
      if (current && current.content === sentContent) store.put({ ...current, sentAt, sendError: undefined, queuedInOtzaria: queuedInOtzaria || undefined });
    };
    await waitForTransaction(transaction);
  } finally { database.close(); }
}

export async function deleteFeedbackNote(id: string): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    await waitForTransaction(transaction);
  } finally { database.close(); }
}

/** שומר את סיבת הכישלון האחרון של השליחה, כדי שהמשתמש יראה למה ההערה עדיין ממתינה. */
export async function markFeedbackFailed(id: string, sendError: string): Promise<void> {
  const database = await openNotebookDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(id);
    request.onsuccess = () => {
      const current = request.result as FeedbackNote | undefined;
      if (current && !current.sentAt) store.put({ ...current, sendError });
    };
    await waitForTransaction(transaction);
  } finally { database.close(); }
}
