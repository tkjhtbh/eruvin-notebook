import { useState, type FormEvent } from "react";
import type { CanvasText } from "../domain/model";
import { TEXT_FONT_OPTIONS } from "../domain/textFont";

export function CanvasTextDialog({ value, isNew, onSave, onDelete, onCancel }: {
  value: CanvasText;
  isNew: boolean;
  onSave: (next: CanvasText) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const [annotation, setAnnotation] = useState(value);
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (annotation.text.trim()) onSave({ ...annotation, text: annotation.text.trim() }); };
  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog canvas-text-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="canvas-text-title">
    <div className="dialog-heading"><div><p className="eyebrow">כתיבה על הלוח</p><h2 id="canvas-text-title">{annotation.isComment ? isNew ? "פתק צף חדש" : "עריכת פתק צף" : isNew ? "תווית חדשה" : "עריכת תווית"}</h2></div><button type="button" className="icon-button" aria-label="סגירה" onClick={onCancel}>×</button></div>
    <form onSubmit={submit}><label>טקסט<textarea autoFocus rows={4} maxLength={5000} value={annotation.text} onChange={(event) => setAnnotation({ ...annotation, text: event.target.value })} placeholder="כתוב כאן…" /></label>
      <div className="form-grid canvas-text-format"><label>גופן<select aria-label="גופן הכתב" value={annotation.fontId ?? TEXT_FONT_OPTIONS[0].id} onChange={(event) => setAnnotation({ ...annotation, fontId: event.target.value })}>{TEXT_FONT_OPTIONS.map((option) => <option key={option.id} value={option.id} style={{ fontFamily: option.family }}>{option.label}</option>)}</select></label><label>גודל כתב<input type="number" min="6" max="96" value={annotation.fontSize} onChange={(event) => setAnnotation({ ...annotation, fontSize: Math.max(6, Math.min(96, Number(event.target.value))) })} /></label><label>צבע כתב<input type="color" value={annotation.color} onChange={(event) => setAnnotation({ ...annotation, color: event.target.value })} /></label></div>
      <div className="canvas-text-style-controls"><label><input type="checkbox" checked={annotation.bold} onChange={(event) => setAnnotation({ ...annotation, bold: event.target.checked })} /><strong>מודגש</strong></label><label><input type="checkbox" checked={annotation.italic} onChange={(event) => setAnnotation({ ...annotation, italic: event.target.checked })} /><em>נטוי</em></label><label><input type="checkbox" checked={annotation.underline} onChange={(event) => setAnnotation({ ...annotation, underline: event.target.checked })} /><u>קו תחתון</u></label></div>
      <div className="dialog-actions">{!isNew && <button type="button" className="danger-button" onClick={onDelete}>מחק {annotation.isComment ? "פתק" : "תווית"}</button>}<button type="button" className="secondary-button" onClick={onCancel}>ביטול</button><button type="submit" className="primary-button">{isNew ? annotation.isComment ? "הוסף פתק" : "הוסף ללוח" : "שמור שינויים"}</button></div>
    </form>
  </section></div>;
}
