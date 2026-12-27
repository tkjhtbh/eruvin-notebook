import type { LibraryBackup } from "../domain/model";
import { createNotebookBackup, validateNotebookBackup } from "./backupStorage";
import { loadActiveDraft } from "./draftStorage";
import { readSharedFolderBackup, saveDataCopy, writeSharedFolderBackup } from "./localFolderData";

/**
 * Remembers what this browser last had in common with the data folder (D-171), so that opening the
 * notebook never replaces drawings that did not reach the folder.
 */
const SYNC_KEY = "eruvin-notebook.folder-sync.v1";

export interface FolderSyncRecord { revision: string; signature: string }

/**
 * - "load": the folder is taken; nothing here is missing from it.
 * - "push": only this browser changed, so its data goes to the folder.
 * - "keepAndLoad": it is not known which side is right: the local data is kept as a copy, then the folder is taken.
 */
export type FolderStartAction = "load" | "push" | "keepAndLoad";

/** Same content gives the same text: key order, empty fields and save times do not matter. */
function stableText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableText).join(",")}]`;
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    return `{${Object.keys(row).sort()
      .filter((key) => row[key] !== undefined && row[key] !== null && row[key] !== "" && !(Array.isArray(row[key]) && (row[key] as unknown[]).length === 0))
      .map((key) => `${JSON.stringify(key)}:${stableText(row[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const byId = <T extends { id: string }>(rows: T[] | undefined): T[] => [...(rows ?? [])].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

export async function backupSignature(backup: LibraryBackup): Promise<string> {
  const drafts = byId(backup.drafts).map((draft) => ({ ...draft, updatedAt: undefined, schemaVersion: undefined }));
  const text = stableText({
    geometries: byId(backup.geometries), explanations: byId(backup.explanations), collections: byId(backup.collections),
    customTags: byId(backup.customTags), personalNotes: byId(backup.personalNotes), links: byId(backup.links), drafts,
  });
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function hasNotebookContent(backup: LibraryBackup): boolean {
  return backup.geometries.length > 0 || backup.explanations.length > 0 || backup.collections.length > 0 || backup.customTags.length > 0
    || (backup.drafts ?? []).some((draft) => draft.cells.length > 0 || Boolean(draft.overlayCells?.length || draft.annotations?.length || draft.strokes?.length || draft.title?.trim() || draft.explanation?.trim()));
}

/** What to do when both this browser and the folder hold a notebook. */
export function decideFolderStart(input: {
  localHasContent: boolean; localSignature: string; folderSignature: string; folderRevision: string | null; last?: FolderSyncRecord;
}): FolderStartAction {
  // An empty browser (for example after its data was cleared) never overwrites the folder.
  if (!input.localHasContent || input.localSignature === input.folderSignature) return "load";
  if (input.last?.signature === input.localSignature) return "load";
  return input.last && input.last.revision === input.folderRevision ? "push" : "keepAndLoad";
}

export function readFolderSync(): FolderSyncRecord | undefined {
  try {
    const value = JSON.parse(window.localStorage.getItem(SYNC_KEY) ?? "null") as Partial<FolderSyncRecord> | null;
    return value && typeof value.revision === "string" && typeof value.signature === "string" ? { revision: value.revision, signature: value.signature } : undefined;
  } catch { return undefined; }
}

/** Without a record the next opening keeps a copy instead of guessing, so a failure here is safe. */
export async function rememberFolderSync(revision: string | null, backup: LibraryBackup): Promise<void> {
  try {
    if (revision === null) window.localStorage.removeItem(SYNC_KEY);
    else window.localStorage.setItem(SYNC_KEY, JSON.stringify({ revision, signature: await backupSignature(backup) } satisfies FolderSyncRecord));
  } catch { /* see above */ }
}

/** The whole notebook as it is stored in this browser now, with the drawing on the board. */
export async function storedNotebookBackup(): Promise<LibraryBackup> {
  const draft = await loadActiveDraft();
  return createNotebookBackup(draft?.cells ?? [], {
    explanationId: draft?.explanationId, baseGeometryId: draft?.baseGeometryId, title: draft?.title, explanation: draft?.explanation,
    overlayCells: draft?.overlayCells, annotations: draft?.annotations, saveMode: draft?.saveMode, strokes: draft?.strokes,
  });
}

export interface FolderReconcileResult {
  /** The folder's notebook, when it should replace the one in this browser. */
  take?: LibraryBackup;
  revision: string | null;
  /** The local notebook was different and was kept as a copy in the folder. */
  kept?: boolean;
  /** Local drawings that were missing from the folder were written to it. */
  pushed?: boolean;
}

/**
 * Compares this browser with the data folder and saves whatever only this browser has. It throws,
 * and nothing here is replaced, when the folder's file is damaged or the copy cannot be written.
 */
export async function reconcileWithFolder(options: { preferFolder?: boolean } = {}): Promise<FolderReconcileResult> {
  const shared = await readSharedFolderBackup();
  const local = await storedNotebookBackup();
  if (!shared.exists) {
    const { revision } = await writeSharedFolderBackup(local, shared.revision);
    await rememberFolderSync(revision, local);
    return { revision };
  }
  if (!shared.backup) throw new Error("קובץ הנתונים שבתיקייה פגום. אפשר לחזור לעותק קודם מהרשימה.");
  const folder = validateNotebookBackup(shared.backup);
  const action = decideFolderStart({
    localHasContent: hasNotebookContent(local), localSignature: await backupSignature(local),
    folderSignature: await backupSignature(folder), folderRevision: shared.revision, last: readFolderSync(),
  });
  if (action === "push" && !options.preferFolder) {
    const { revision } = await writeSharedFolderBackup(local, shared.revision);
    await rememberFolderSync(revision, local);
    return { revision, pushed: true };
  }
  if (action !== "load") await saveDataCopy(local, "unsynced");
  return { take: folder, revision: shared.revision, ...(action !== "load" ? { kept: true } : {}) };
}
