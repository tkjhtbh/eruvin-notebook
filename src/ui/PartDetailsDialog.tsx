import { useState, type FormEvent } from "react";
import type { DiagramExplanation } from "../domain/model";

/**
 * "פרטי הכרטיס" for one drawing of a multi-drawing card (D-097). It edits the
 * drawing's own card, so the change shows everywhere the card appears.
 */
export function PartDetailsDialog({ card, containerTitle, onCancel, onSave }: {
  card: DiagramExplanation;
  containerTitle: string;
  onCancel: () => void;
  onSave: (values: { title: string; source: string; content: string }) => Promise<void>;
}) {
  const [title, setTitle] = useState(card.title);
  const [source, setSource] = useState(card.source);
  const [content, setContent] = useState(card.content);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) { setError("צריך לתת שם לציור."); return; }
    setSaving(true); setError("");
    try { await onSave({ title, source, content }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "שמירת הפרטים נכשלה."); }
    finally { setSaving(false); }
  };
  return <div className="modal-overlay" role="presentation">
    <form className="explanation-dialog part-details-dialog" dir="rtl" onSubmit={(event) => void submit(event)} aria-labelledby="part-details-title">
      <div className="dialog-heading"><div><p className="eyebrow">חלק מ: {containerTitle}</p><h2 id="part-details-title">פרטי הכרטיס</h2></div><button type="button" className="icon-button" onClick={onCancel} aria-label="סגירה">×</button></div>
      <label>שם הציור<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label>מקור<input value={source} onChange={(event) => setSource(event.target.value)} /></label>
      <label>הסבר<textarea rows={5} value={content} onChange={(event) => setContent(event.target.value)} /></label>
      <p className="source-reference-status">זה אותו כרטיס שמופיע גם לבד בספריה. השינוי יופיע בשני המקומות.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onCancel}>ביטול</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "שומר…" : "שמור"}</button></div>
    </form>
  </div>;
}
