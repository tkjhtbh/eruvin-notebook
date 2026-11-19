import type { LibraryBackup } from "../domain/model";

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
