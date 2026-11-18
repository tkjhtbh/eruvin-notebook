import { useState, type FormEvent } from "react";
import type { DiagramCollection } from "../domain/model";

interface Props {
  collection?: DiagramCollection;
  onCancel: () => void;
  onSave: (values: { title: string; source?: string; description?: string }) => Promise<void>;
}

export function CollectionDialog({ collection, onCancel, onSave }: Props) {
  const [title, setTitle] = useState(collection?.title ?? "");
  const [source, setSource] = useState(collection?.source ?? "");
  const [description, setDescription] = useState(collection?.description ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true); setError("");
    try { await onSave({ title, source, description }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "שמירת האוסף נכשלה."); }
    finally { setSaving(false); }
  };

  return <div className="modal-overlay" role="presentation"><form className="explanation-dialog collection-dialog" dir="rtl" onSubmit={submit}>
    <div className="dialog-heading"><div><p className="eyebrow">אוסף סוגיה</p><h2>{collection ? "עריכת אוסף" : "אוסף חדש"}</h2></div><button type="button" className="icon-button" onClick={onCancel} aria-label="סגירה">×</button></div>
    <label>שם האוסף<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="למשל: דיני מבוי" /></label>
    <label>מקור או נושא<input value={source} onChange={(event) => setSource(event.target.value)} placeholder="פרק ראשון, מבוי" /></label>
    <label>תיאור קצר<textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onCancel}>ביטול</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "שומר…" : "שמור אוסף"}</button></div>
  </form></div>;
}
