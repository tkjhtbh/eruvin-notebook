import type { LibraryBackup } from "../domain/model";

/**
 * The data-folder file (eruvin-notebook-data.json) is a full notebook backup in
 * the same format as a manual backup, so it follows `BACKUP_SCHEMA_VERSION`
 * (3 since D-095: multi-drawing cards). Files written as schema 1 or 2 load
 * unchanged and are rewritten as schema 3 on the next save. A file this app
 * cannot read is never overwritten: loading it fails first and the folder sync
 * stays off.
 */
export interface LocalDataFolder { dataDirectory: string; fileName: string }
export interface SharedFolderBackup { exists: boolean; revision: string | null; backup: LibraryBackup | null }

async function readResponse<T>(response: Response): Promise<T> {
  const payload = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || "הגישה לתיקיית הנתונים נכשלה.");
  return payload;
}

export async function getLocalDataFolder(): Promise<LocalDataFolder> {
  return readResponse(await fetch("/api/notebook/settings"));
}

export async function chooseLocalDataFolder(): Promise<(LocalDataFolder & { cancelled?: boolean })> {
  return readResponse(await fetch("/api/notebook/select-folder", { method: "POST" }));
}

export async function readSharedFolderBackup(): Promise<SharedFolderBackup> {
  return readResponse(await fetch("/api/notebook/data", { cache: "no-store" }));
}

export async function writeSharedFolderBackup(backup: LibraryBackup, expectedRevision: string | null): Promise<{ revision: string }> {
  return readResponse(await fetch("/api/notebook/data", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ backup, expectedRevision }),
  }));
}
