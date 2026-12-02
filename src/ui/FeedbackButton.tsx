import { useEffect, useState, type FormEvent } from "react";
import type { FeedbackContext, FeedbackNote } from "../domain/model";
import { buildFeedbackMarkdown } from "../domain/feedbackExport";
import { deleteFeedbackNote, listFeedbackNotes, saveFeedbackNote } from "../storage/feedbackStorage";
import { ToolbarIconButton } from "./ToolbarIconButton";

interface Props {
  context: FeedbackContext;
  label: string;
  variant?: "floating" | "inline" | "toolbar" | "dialog";
}

function contextLines(context: FeedbackContext): string[] {
  return [context.location, context.targetLabel, context.targetId ? `מזהה פריט: ${context.targetId}` : undefined, context.details]
    .filter((line): line is string => Boolean(line?.trim()));
}

function FeedbackDialog({ context, onClose }: { context: FeedbackContext; onClose: () => void }) {
  const [notes, setNotes] = useState<FeedbackNote[]>([]);
  const [content, setContent] = useState("");
  const [editingNote, setEditingNote] = useState<FeedbackNote>();
  const [status, setStatus] = useState("טוען הערות שמורות…");
  const [error, setError] = useState("");
  const [copyFallback, setCopyFallback] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    try {
      setNotes(await listFeedbackNotes());
      setStatus("");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "טעינת המשוב נכשלה.");
      setStatus("");
    }
  };
  useEffect(() => { void refresh(); }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!content.trim()) return;
    setBusy(true); setError("");
    try {
      await saveFeedbackNote(editingNote?.context ?? context, content, editingNote);
      setContent("");
      setEditingNote(undefined);
      setStatus(editingNote ? "ההערה עודכנה." : "ההערה נשמרה במכשיר הזה בלבד.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "שמירת ההערה נכשלה.");
    } finally { setBusy(false); }
  };

  const remove = async (note: FeedbackNote) => {
    if (!window.confirm("למחוק את ההערה המקומית הזאת?")) return;
    try { await deleteFeedbackNote(note.id); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "מחיקת ההערה נכשלה."); }
  };

  const edit = (note: FeedbackNote) => { setEditingNote(note); setContent(note.content); setError(""); setStatus("עריכת הערה קיימת"); };

  const copyAll = async () => {
    const markdown = buildFeedbackMarkdown(notes);
    setCopyFallback("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("העתקה אינה זמינה בסביבה הזאת.");
      await navigator.clipboard.writeText(markdown);
      setStatus("כל ההערות הועתקו. אפשר להדביק אותן בהודעה ל-AI.");
    } catch {
      setCopyFallback(markdown);
      setStatus("ההעתקה נחסמה בדפדפן. אפשר לסמן את ההערות ולהעתיק אותן ידנית.");
    }
  };

  return <div className="modal-overlay feedback-overlay" role="presentation"><section className="explanation-dialog feedback-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="feedback-title">
    <div className="dialog-heading"><div><p className="eyebrow">משוב נשמר אופליין</p><h2 id="feedback-title">הערות למפתח</h2></div><button type="button" className="icon-button" aria-label="סגור חלון משוב" onClick={onClose}>×</button></div>
    <div className="feedback-context" aria-label="ההקשר של ההערה החדשה">
      <strong>ההערה החדשה תשויך אל:</strong>
      {contextLines(context).map((line, index) => <span key={`${index}-${line}`}>{line}</span>)}
    </div>
    <form onSubmit={(event) => void submit(event)}>
      <label className="feedback-input-label" htmlFor="feedback-note-content">{editingNote ? "עריכת הערת מפתח" : "מה תרצה לשנות או לבדוק כאן?"}</label>
      <textarea id="feedback-note-content" autoFocus rows={4} maxLength={10000} value={content} onChange={(event) => setContent(event.target.value)} placeholder="כתוב הערה חופשית. היא תישמר במכשיר ולא תישלח אוטומטית." />
      <div className="feedback-form-footer"><span>{content.length}/10,000</span><button type="submit" className="primary-button" disabled={busy || !content.trim()}>{busy ? "שומר…" : editingNote ? "עדכן הערה" : "שמור הערה"}</button>{editingNote && <button type="button" className="text-button" onClick={() => { setEditingNote(undefined); setContent(""); setStatus(""); }}>ביטול עריכה</button>}</div>
    </form>
    <section className="feedback-saved-list" aria-label="הערות שנשמרו">
      <div className="feedback-list-heading"><strong>ההערות שנאספו</strong><span>{notes.length}</span></div>
      {status && <p role="status" className="feedback-status">{status}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {notes.length === 0 ? <p className="feedback-empty">עדיין לא נשמרו הערות.</p> : <ul>{notes.map((note) => <li key={note.id}>
        <div className="feedback-note-content"><strong>{contextLines(note.context).join(" · ")}</strong><time dateTime={note.createdAt}>{new Date(note.createdAt).toLocaleString("he-IL")}</time><p>{note.content}</p></div>
        <div className="feedback-note-actions"><button type="button" className="text-button" onClick={() => edit(note)}>ערוך</button><button type="button" className="text-button danger-text" onClick={() => void remove(note)}>מחק</button></div>
      </li>)}</ul>}
    </section>
    {copyFallback && <label className="feedback-copy-fallback">הערות להעתקה ידנית<textarea readOnly rows={8} value={copyFallback} onFocus={(event) => event.currentTarget.select()} /></label>}
    <p className="feedback-privacy-note">ההערות נשארות מקומיות גם ללא אינטרנט. הן מועתקות רק בלחיצה מפורשת על „העתק הערות”.</p>
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={() => void copyAll()} disabled={notes.length === 0}>העתק הערות</button></div>
    <p className="feedback-contact-note">אשמח אם תעתיקו את הערותיכם ותשלחו למייל <a href="mailto:3124498@gmail.com">3124498@gmail.com</a>. נא לכתוב באופן ברור, כיון שהערות שיתקבלו יועברו כמות שהן ל-AI לתיקון.</p>
  </section></div>;
}

export function FeedbackButton({ context, label, variant = "inline" }: Props) {
  const [open, setOpen] = useState(false);
  return <>
    {variant === "toolbar" ? <ToolbarIconButton icon="feedback" label={`${label} — ההערות נשמרות במכשיר`} onClick={() => setOpen(true)} />
      : variant === "dialog" ? <button type="button" className="feedback-dialog-button" onClick={() => setOpen(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M7 10h9M7 14h6" /></svg><span>{label}</span></button>
      : variant === "floating" ? <button type="button" className="feedback-launcher" onClick={() => setOpen(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M7 10h9M7 14h6" /></svg><span>{label}</span></button>
        : <button type="button" className="feedback-dialog-button feedback-inline-button" onClick={() => setOpen(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M7 10h9M7 14h6" /></svg><span>{label}</span></button>}
    {open && <FeedbackDialog context={context} onClose={() => setOpen(false)} />}
  </>;
}
