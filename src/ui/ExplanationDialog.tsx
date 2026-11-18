import { useState, type FormEvent } from "react";
import { parseHebrewPage } from "../domain/hebrewPage";
import type { DiagramExplanation, DiagramGeometry } from "../domain/model";
import type { ExplanationInput } from "../storage/libraryStorage";

export interface ExplanationDefaults {
  explanation?: DiagramExplanation;
  personalNote?: string;
}

interface Props {
  defaults?: ExplanationDefaults;
  duplicate?: DiagramGeometry;
  onCancel: () => void;
  onSave: (input: ExplanationInput) => Promise<void>;
  onAttachDuplicate: (input: ExplanationInput) => Promise<void>;
  onOpenDuplicate: () => void;
  onBackToEditing: () => void;
}

export function ExplanationDialog({ defaults, duplicate, onCancel, onSave, onAttachDuplicate, onOpenDuplicate, onBackToEditing }: Props) {
  const existing = defaults?.explanation;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [tractate, setTractate] = useState(existing?.source.tractate ?? "עירובין");
  const [chapter, setChapter] = useState(existing?.source.chapter ?? "");
  const [daf, setDaf] = useState(existing?.source.daf ? String(existing.source.daf) : "");
  const [side, setSide] = useState(existing?.source.side ?? "unknown");
  const [topic, setTopic] = useState(existing?.source.topic ?? "");
  const [tags, setTags] = useState(existing?.tags.join(", ") ?? "");
  const [content, setContent] = useState(existing?.content ?? "");
  const [personalNote, setPersonalNote] = useState(defaults?.personalNote ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const readInput = (): ExplanationInput | undefined => {
    if (!title.trim()) { setError("צריך לתת שם להסבר."); return undefined; }
    const parsedDaf = daf.trim() ? parseHebrewPage(daf) : undefined;
    if (daf.trim() && parsedDaf === undefined) { setError("מספר הדף לא תקין. אפשר לכתוב ספרות או אותיות עבריות, למשל ט״ו."); return undefined; }
    return {
      title,
      source: {
        ...(tractate.trim() ? { tractate: tractate.trim() } : {}),
        ...(chapter.trim() ? { chapter: chapter.trim() } : {}),
        ...(parsedDaf ? { daf: parsedDaf } : {}),
        side,
        ...(topic.trim() ? { topic: topic.trim() } : {}),
      },
      tags: tags.split(","), content, personalNote,
    };
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const input = readInput();
    if (!input) return;
    setSaving(true); setError("");
    try { await onSave(input); } catch (reason) { setError(reason instanceof Error ? reason.message : "שמירת ההסבר נכשלה."); }
    finally { setSaving(false); }
  };

  return (
    <div className="modal-overlay" role="presentation">
      <form className="explanation-dialog" dir="rtl" onSubmit={submit}>
        <div className="dialog-heading"><div><p className="eyebrow">שמירה בספרייה</p><h2>{existing ? "עריכת הסבר" : "הסבר חדש"}</h2></div><button type="button" className="icon-button" onClick={onCancel} aria-label="סגירה">×</button></div>
        <label>שם ההסבר<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="למשל: מבוי שנפרץ לרחבה" /></label>
        <div className="form-grid">
          <label>מסכת<input value={tractate} onChange={(event) => setTractate(event.target.value)} /></label>
          <label>פרק<input value={chapter} onChange={(event) => setChapter(event.target.value)} placeholder="פרק ראשון" /></label>
          <label>דף<input value={daf} onChange={(event) => setDaf(event.target.value)} placeholder="ה או 5" /></label>
          <label>עמוד<select value={side} onChange={(event) => setSide(event.target.value as typeof side)}><option value="unknown">לא צוין</option><option value="a">ע״א</option><option value="b">ע״ב</option></select></label>
          <label className="form-wide">נושא<input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="נושא או מילות מפתח" /></label>
          <label className="form-wide">תגיות, מופרדות בפסיקים<input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="מבוי, פרצה" /></label>
          <label className="form-wide">הסבר<textarea rows={5} value={content} onChange={(event) => setContent(event.target.value)} placeholder="כתוב כאן את מהלך הסוגיה והפירוש לתרשים" /></label>
          <label className="form-wide private-note-field">הערה אישית — נשארת פרטית<textarea rows={3} value={personalNote} onChange={(event) => setPersonalNote(event.target.value)} /></label>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {duplicate && <div className="duplicate-notice" role="alert"><strong>הציור הזה כבר קיים בספרייה.</strong><span>אפשר לצרף אליו את ההסבר החדש, לפתוח אותו, או לחזור לעריכה.</span><div><button type="button" className="primary-button" disabled={saving} onClick={async () => { const input = readInput(); if (!input) return; setSaving(true); try { await onAttachDuplicate(input); } catch (reason) { setError(reason instanceof Error ? reason.message : "הצירוף נכשל."); } finally { setSaving(false); } }}>צירוף ההסבר לקיים</button><button type="button" className="secondary-button" onClick={onOpenDuplicate}>פתח את הציור הקיים</button><button type="button" className="secondary-button" onClick={onBackToEditing}>חזרה לעריכה</button></div></div>}
        {!duplicate && <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onCancel}>ביטול</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "שומר…" : "שמור בספרייה"}</button></div>}
      </form>
    </div>
  );
}
