const STORAGE_KEY = "eruvin-notebook-backup-reminder";
const CHANGE_LIMIT = 20;
const DAY_LIMIT_MS = 30 * 24 * 60 * 60 * 1000;

interface StoredReminder { lastBackupAt?: string; changesSinceBackup: number }

export interface BackupReminderStatus extends StoredReminder {
  shouldBackup: boolean;
  reason?: "changes" | "time";
}

function readStored(): StoredReminder {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { changesSinceBackup: 0 };
    const value = JSON.parse(raw) as Partial<StoredReminder>;
    return {
      ...(typeof value.lastBackupAt === "string" ? { lastBackupAt: value.lastBackupAt } : {}),
      changesSinceBackup: Number.isInteger(value.changesSinceBackup) && (value.changesSinceBackup ?? 0) >= 0 ? value.changesSinceBackup! : 0,
    };
  } catch { return { changesSinceBackup: 0 }; }
}

function writeStored(value: StoredReminder): void {
  try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* backup tracking is optional */ }
}

function notifyStatusChanged(): void {
  try { window.dispatchEvent(new Event("notebook-backup-status-change")); } catch { /* non-browser environments */ }
}

export function getBackupReminderStatus(now = Date.now()): BackupReminderStatus {
  const stored = readStored();
  const overdue = stored.lastBackupAt ? now - Date.parse(stored.lastBackupAt) >= DAY_LIMIT_MS : false;
  const reason = stored.changesSinceBackup >= CHANGE_LIMIT ? "changes" : overdue ? "time" : undefined;
  return { ...stored, shouldBackup: reason !== undefined, reason };
}

export function markNotebookChanged(): void {
  const stored = readStored();
  writeStored({ ...stored, changesSinceBackup: Math.min(CHANGE_LIMIT, stored.changesSinceBackup + 1) });
  notifyStatusChanged();
}

export function markBackupCompleted(at = new Date().toISOString()): void {
  writeStored({ lastBackupAt: at, changesSinceBackup: 0 });
  notifyStatusChanged();
}

export function formatBackupDate(value?: string): string {
  if (!value) return "עוד לא נוצר";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "לא ידוע";
  return new Intl.DateTimeFormat("he-IL", { dateStyle: "medium", timeStyle: "short" }).format(date);
}
