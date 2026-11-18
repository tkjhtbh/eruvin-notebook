import { beforeEach, describe, expect, it } from "vitest";
import { getBackupReminderStatus, markBackupCompleted, markNotebookChanged } from "./backupReminder";

const STORAGE_KEY = "eruvin-notebook-backup-reminder";
const DAY = 24 * 60 * 60 * 1000;

describe("backup reminder", () => {
  beforeEach(() => localStorage.removeItem(STORAGE_KEY));

  it("recommends a backup after twenty saved changes", () => {
    for (let change = 0; change < 19; change += 1) markNotebookChanged();
    expect(getBackupReminderStatus().shouldBackup).toBe(false);
    markNotebookChanged();
    expect(getBackupReminderStatus()).toMatchObject({ changesSinceBackup: 20, shouldBackup: true, reason: "changes" });
  });

  it("resets the counter after a backup and reminds after thirty days", () => {
    const completed = "2026-01-01T00:00:00.000Z";
    markNotebookChanged();
    markBackupCompleted(completed);
    expect(getBackupReminderStatus(Date.parse(completed) + 29 * DAY).shouldBackup).toBe(false);
    expect(getBackupReminderStatus(Date.parse(completed) + 30 * DAY)).toMatchObject({ changesSinceBackup: 0, shouldBackup: true, reason: "time" });
  });
});
