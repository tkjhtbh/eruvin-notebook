import { useState, type ChangeEvent } from "react";
import { formatBackupDate, type BackupReminderStatus } from "../storage/backupReminder";

interface Props {
  onClose: () => void;
  onExport: () => Promise<void>;
  onImport: (file: File) => Promise<void>;
  backupStatus: BackupReminderStatus;
}

export function BackupDialog({ onClose, onExport, onImport, backupStatus }: Props) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const exportFile = async () => {
    setBusy(true); setStatus("");
    try { await onExport(); setStatus("קובץ הגיבוי נוצר. שמור אותו במקום בטוח או העבר אותו לדפדפן אחר."); }
    catch (error) { setStatus(error instanceof Error ? error.message : "ייצוא הגיבוי נכשל."); }
    finally { setBusy(false); }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true); setStatus("");
    try { await onImport(file); setStatus("הגיבוי נטען בהצלחה."); }
    catch (error) { setStatus(error instanceof Error ? error.message : "ייבוא הגיבוי נכשל."); }
    finally { setBusy(false); event.target.value = ""; }
  };

  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog backup-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="backup-dialog-title">
    <div className="dialog-heading"><div><p className="eyebrow">גיבוי והעברה בין דפדפנים</p><h2 id="backup-dialog-title">הנתונים נשמרים מקומית</h2></div><button type="button" className="icon-button" aria-label="סגירה" onClick={onClose}>×</button></div>
    <p>כדי להעביר ציורים לדפדפן אחר, ייצא קובץ כאן וייבא אותו בדפדפן היעד. הקובץ כולל את הספרייה, האוספים, התגיות, ההערות האישיות והטיוטה הפעילה.</p>
    <p className="backup-private-note">הערות אישיות כלולות בקובץ. שמור אותו במקום פרטי.</p>
    <p className="backup-last-date">גיבוי אחרון: <strong>{formatBackupDate(backupStatus.lastBackupAt)}</strong></p>
    {backupStatus.shouldBackup && <p className="backup-reminder" role="status">{backupStatus.reason === "time" ? "מומלץ ליצור גיבוי — עברו 30 יום מאז הגיבוי האחרון." : `מומלץ ליצור גיבוי — נשמרו ${backupStatus.changesSinceBackup} שינויים מאז הגיבוי.`}</p>}
    <div className="backup-actions"><button type="button" className="primary-button" onClick={() => void exportFile()} disabled={busy}>ייצוא קובץ גיבוי</button><label className="secondary-button backup-import-label">ייבוא קובץ גיבוי<input type="file" accept="application/json,.json" onChange={(event) => void importFile(event)} disabled={busy} /></label></div>
    {status && <p role="status" className="backup-status">{status}</p>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>סיום</button></div>
  </section></div>;
}
