export function FolderSettingsDialog({ path, fileName, syncStatus, error, onChoose, onReload, onClose }: {
  path: string;
  fileName: string;
  syncStatus: string;
  error?: string;
  onChoose: () => void;
  onReload: () => void;
  onClose: () => void;
}) {
  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog folder-settings-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="folder-settings-title">
    <div className="dialog-heading"><div><p className="eyebrow">שמירה משותפת</p><h2 id="folder-settings-title">תיקיית נתונים</h2></div><button type="button" className="icon-button" aria-label="סגירת הגדרות תיקייה" onClick={onClose}>×</button></div>
    <p>הציורים נשמרים בקובץ רגיל בתיקייה הזו. כל דפדפן שפותח את המחברת במחשב הזה משתמש באותו קובץ. אפשר להעתיק את הקובץ או את התיקייה למחשב אחר, ואז לבחור אותה שם.</p>
    <div className="data-folder-location"><strong>תיקייה</strong><code dir="ltr">{path || "מתחבר לתיקייה המקומית…"}</code><span>קובץ נתונים: {fileName || "eruvin-notebook-data.json"}</span></div>
    <p className="data-folder-status" role="status">{syncStatus}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>סגור</button><button type="button" className="secondary-button" onClick={onReload}>טען מחדש מהתיקייה</button><button type="button" className="primary-button" onClick={onChoose}>בחר תיקייה אחרת…</button></div>
  </section></div>;
}
