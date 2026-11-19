import { useState, type FormEvent } from "react";
import type { DiagramExplanation, DiagramGeometry } from "../domain/model";
import type { ExplanationInput } from "../storage/libraryStorage";

export interface ExplanationDefaults {
  explanation?: DiagramExplanation;
  personalNote?: string;
  title?: string;
  content?: string;
}

interface Props {
  defaults?: ExplanationDefaults;
  tags: string[];
  duplicate?: DiagramGeometry;
  onCancel: () => void;
  onSave: (input: ExplanationInput) => Promise<void>;
  onAttachDuplicate: (input: ExplanationInput) => Promise<void>;
  onAddTag: (title: string) => Promise<string>;
  onOpenDuplicate: () => void;
  onBackToEditing: () => void;
}

export function ExplanationDialog({ defaults, tags, duplicate, onCancel, onSave, onAttachDuplicate, onAddTag, onOpenDuplicate, onBackToEditing }: Props) {
  const existing = defaults?.explanation;
  const [title, setTitle] = useState(existing?.title ?? defaults?.title ?? "");
  const [source, setSource] = useState(existing?.source ?? "");
  const [availableTags, setAvailableTags] = useState(() => [...new Set([...tags, ...(existing?.tags ?? [])])]);
  const [selectedTags, setSelectedTags] = useState<string[]>(existing?.tags ?? []);
  const [newTag, setNewTag] = useState("");
  const [content, setContent] = useState(existing?.content ?? defaults?.content ?? "");
  const [personalNote, setPersonalNote] = useState(defaults?.personalNote ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const readInput = (): ExplanationInput | undefined => {
    if (!title.trim()) { setError("צריך לתת שם להסבר."); return undefined; }
    return {
      title,
      source,
      tags: selectedTags, content, personalNote,
    };
  };

  const createTag = async () => {
    try {
      const tag = await onAddTag(newTag);
      setAvailableTags((current) => [...new Set([...current, tag])]);
      setSelectedTags((current) => [...new Set([...current, tag])]);
      setNewTag(""); setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "הוספת התגית נכשלה."); }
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
          <label className="form-wide">מקור<input value={source} onChange={(event) => setSource(event.target.value)} placeholder="למשל: עירובין, דף ה ע״א — מבוי שנפרץ" /></label>
          <fieldset className="form-wide tag-picker"><legend>תגיות</legend><div className="tag-options">{availableTags.map((tag) => <label className="tag-option" key={tag}><input type="checkbox" checked={selectedTags.includes(tag)} onChange={(event) => setSelectedTags((current) => event.target.checked ? [...current, tag] : current.filter((item) => item !== tag))} />{tag}</label>)}</div><div className="new-tag-row"><input value={newTag} onChange={(event) => setNewTag(event.target.value)} placeholder="תגית חדשה" /><button type="button" className="secondary-button" onClick={() => void createTag()} disabled={!newTag.trim()}>הוסף תגית</button></div></fieldset>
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
