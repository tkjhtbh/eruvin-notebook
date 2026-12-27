import { useEffect, useState } from "react";
import { formatBackupDate } from "../storage/backupReminder";
import { listDataCopies, type DataCopy } from "../storage/localFolderData";

const COPY_LABELS: Record<DataCopy["kind"], string> = {
  auto: "עותק אוטומטי",
  unsynced: "נתונים שלא היו בתיקייה",
  restore: "לפני חזרה לעותק קודם",
};

export function FolderSettingsDialog({ path, fileName, syncStatus, error, onChoose, onReload, onRestore, onClose }: {
  path: string;
  fileName: string;
  syncStatus: string;
  error?: string;
  onChoose: () => void;
  onReload: () => void;
  onRestore: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [copies, setCopies] = useState<DataCopy[]>([]);
  const [restoring, setRestoring] = useState(false);
  useEffect(() => {
    let active = true;
    // Without a data folder (inside Otzaria) there are no copies to show.
    listDataCopies().then((found) => { if (active) setCopies(found); }).catch(() => undefined);
    return () => { active = false; };
  }, [syncStatus, path]);
  const restore = async (copy: DataCopy) => {
    if (!window.confirm(`לחזור לעותק מ-${formatBackupDate(copy.savedAt)}? כל המחברת תחזור למצב שהיה אז. המצב הנוכחי יישמר ברשימת העותקים.`)) return;
    setRestoring(true);
    try { await onRestore(copy.name); } finally { setRestoring(false); }
  };
  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog folder-settings-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="folder-settings-title">
    <div className="dialog-heading"><div><p className="eyebrow">שמירה משותפת</p><h2 id="folder-settings-title">תיקיית נתונים</h2></div><button type="button" className="icon-button" aria-label="סגירת הגדרות תיקייה" onClick={onClose}>×</button></div>
    <p>הציורים נשמרים בקובץ רגיל בתיקייה הזו. כל דפדפן שפותח את המחברת במחשב הזה משתמש באותו קובץ. אפשר להעתיק את הקובץ או את התיקייה למחשב אחר, ואז לבחור אותה שם.</p>
    <div className="data-folder-location"><strong>תיקייה</strong><code dir="ltr">{path || "מתחבר לתיקייה המקומית…"}</code><span>קובץ נתונים: {fileName || "eruvin-notebook-data.json"}</span></div>
    <p className="data-folder-status" role="status">{syncStatus}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {copies.length > 0 && <section className="data-copies" aria-labelledby="data-copies-title">
      <h3 id="data-copies-title">עותקים קודמים</h3>
      <ul>{copies.map((copy) => <li key={copy.name}><span>{formatBackupDate(copy.savedAt)} · {COPY_LABELS[copy.kind]}</span><button type="button" className="secondary-button" disabled={restoring} onClick={() => void restore(copy)}>חזור לעותק הזה</button></li>)}</ul>
    </section>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>סגור</button><button type="button" className="secondary-button" onClick={onReload}>טען מחדש מהתיקייה</button><button type="button" className="primary-button" onClick={onChoose}>בחר תיקייה אחרת…</button></div>
  </section></div>;
}
