import { canonicalizeGeometry, fingerprintGeometry } from "../domain/geometry";
import type { CellRecord, DiagramExplanation, DiagramGeometry, PersonalNote } from "../domain/model";
import { DATABASE_VERSION } from "./draftStorage";

const DATABASE_NAME = "eruvin-notebook";
const GEOMETRIES = "geometries";
const EXPLANATIONS = "explanations";
const NOTES = "personalNotes";

export interface LibraryData {
  geometries: DiagramGeometry[];
  explanations: DiagramExplanation[];
  notes: PersonalNote[];
}

export interface ExplanationInput {
  title: string;
  source: DiagramExplanation["source"];
  tags: string[];
  content: string;
  personalNote: string;
}

export type SaveExplanationResult =
  | { kind: "saved"; explanation: DiagramExplanation; geometry: DiagramGeometry }
  | { kind: "duplicate"; geometry: DiagramGeometry };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      for (const store of ["drafts", GEOMETRIES, EXPLANATIONS, NOTES]) {
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("פתיחת הספרייה נכשלה"));
    request.onblocked = () => reject(new Error("סגירת לשוניות אחרות דרושה לשדרוג האחסון המקומי"));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("קריאת הספרייה נכשלה"));
  });
}

function transactionResult(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("שמירת הספרייה נכשלה"));
    transaction.onabort = () => reject(transaction.error ?? new Error("עדכון הספרייה בוטל"));
  });
}

export async function loadLibrary(): Promise<LibraryData> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction([GEOMETRIES, EXPLANATIONS, NOTES], "readonly");
    const [geometries, explanations, notes] = await Promise.all([
      requestResult(transaction.objectStore(GEOMETRIES).getAll() as IDBRequest<DiagramGeometry[]>),
      requestResult(transaction.objectStore(EXPLANATIONS).getAll() as IDBRequest<DiagramExplanation[]>),
      requestResult(transaction.objectStore(NOTES).getAll() as IDBRequest<PersonalNote[]>),
    ]);
    return { geometries, explanations, notes };
  } finally {
    database.close();
  }
}

export async function saveExplanation(
  cells: CellRecord[], input: ExplanationInput, currentExplanationId?: string, baseGeometryId?: string,
  duplicateAction?: "attach",
): Promise<SaveExplanationResult> {
  const geometryVersion = 1;
  const fingerprint = await fingerprintGeometry(cells, geometryVersion);
  if (!fingerprint) throw new Error("צריך לצייר לפחות משבצת אחת לפני שמירה לספרייה.");
  const canonical = canonicalizeGeometry(cells, geometryVersion).cells;
  const database = await openDatabase();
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
        id: crypto.randomUUID(), geometryVersion, fingerprint, cells: canonical, createdAt: new Date().toISOString(),
      };
      geometryStore.put(targetGeometry);
    }
    const now = new Date().toISOString();
    const explanation: DiagramExplanation = {
      id: existing?.id ?? crypto.randomUUID(),
      geometryId: targetGeometry.id,
      title: input.title.trim(),
      source: { ...input.source },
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
  const database = await openDatabase();
  try {
    const transaction = database.transaction([GEOMETRIES, EXPLANATIONS, NOTES], "readwrite");
    const explanationStore = transaction.objectStore(EXPLANATIONS);
    const explanation = await requestResult(explanationStore.get(explanationId) as IDBRequest<DiagramExplanation | undefined>);
    if (!explanation) return;
    explanationStore.delete(explanationId);
    const notes = await requestResult(transaction.objectStore(NOTES).getAll() as IDBRequest<PersonalNote[]>);
    for (const note of notes.filter((item) => item.explanationId === explanationId)) transaction.objectStore(NOTES).delete(note.id);
    const explanations = await requestResult(explanationStore.getAll() as IDBRequest<DiagramExplanation[]>);
    if (!explanations.some((item) => item.id !== explanationId && item.geometryId === explanation.geometryId)) {
      transaction.objectStore(GEOMETRIES).delete(explanation.geometryId);
    }
    await transactionResult(transaction);
  } finally {
    database.close();
  }
}
