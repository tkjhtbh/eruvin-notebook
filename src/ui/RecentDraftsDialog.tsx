import type { StoredDraft } from "../storage/draftStorage";

function savedDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short" }).format(date);
}

export function RecentDraftsDialog({ drafts, onClose, onOpen, onDelete }: {
  drafts: StoredDraft[];
  onClose: () => void;
  onOpen: (draft: StoredDraft) => void;
  onDelete: (draft: StoredDraft) => void;
}) {
  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog recent-drafts-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="recent-drafts-title">
    <div className="dialog-heading"><div><p className="eyebrow">הטיוטות שלך</p><h2 id="recent-drafts-title">ציורים קודמים</h2></div><button type="button" className="icon-button" aria-label="סגירת ציורים קודמים" onClick={onClose}>×</button></div>
    {drafts.length === 0 ? <p className="recent-drafts-empty">כשתתחיל ציור חדש, הציור הקודם יישמר כאן.</p> : <ul className="recent-drafts-list">{drafts.map((draft) => <li key={draft.id}>
      <button type="button" className="recent-draft-open" onClick={() => onOpen(draft)}><strong>{draft.title?.trim() || "ציור ללא שם"}</strong><span>{savedDate(draft.updatedAt)} · {draft.cells.length} משבצות</span>{draft.explanation && <p>{draft.explanation.slice(0, 120)}{draft.explanation.length > 120 ? "…" : ""}</p>}</button>
      <button type="button" className="text-button danger-text" onClick={() => onDelete(draft)} aria-label={`מחק טיוטה: ${draft.title || "ציור ללא שם"}`}>מחק</button>
    </li>)}</ul>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>סגור</button></div>
  </section></div>;
}
