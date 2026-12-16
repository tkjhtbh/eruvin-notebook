import { useEffect, useState, type FormEvent } from "react";
import type { FeedbackContext, FeedbackNote } from "../domain/model";
import { buildFeedbackMarkdown } from "../domain/feedbackExport";
import { deleteFeedbackNote, listFeedbackNotes, saveFeedbackNote } from "../storage/feedbackStorage";
import { type FlushResult, flushPendingFeedback, getCooldownUntil, getReplyEmail, isAutoSendEnabled, isPlausibleEmail, setAutoSendEnabled, setReplyEmail } from "../storage/feedbackSender";
import { hasOtzariaReporterEmail, isOtzariaHost } from "../otzaria/api";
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
  const [autoSend, setAutoSend] = useState(isAutoSendEnabled);
  const [replyEmail, setReplyEmailState] = useState(getReplyEmail);
  const [sendStatus, setSendStatus] = useState("");
  const inOtzaria = isOtzariaHost();
  const appMode = inOtzaria ? "otzaria" : "browser";
  // אוצריא חותכת דיווח מעל 5000 תווים; משאירים מקום לשורת ההקשר.
  const maxLength = inOtzaria ? 4500 : 10000;
  const [emailSavedInOtzaria, setEmailSavedInOtzaria] = useState(false);
  useEffect(() => { if (inOtzaria) void hasOtzariaReporterEmail().then(setEmailSavedInOtzaria); }, [inOtzaria]);
  const [showHistory, setShowHistory] = useState(false);
  const pendingCount = notes.filter((note) => !note.sentAt).length;
  const historyNotes = notes.filter((note) => note.sentAt).sort((left, right) => (right.sentAt ?? "").localeCompare(left.sentAt ?? ""));
  const visibleNotes = showHistory ? historyNotes : notes.filter((note) => !note.sentAt);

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
  useEffect(() => {
    const onChange = () => { void refresh(); };
    window.addEventListener("eruvin-feedback-sent", onChange);
    return () => window.removeEventListener("eruvin-feedback-sent", onChange);
  }, []);

  const otzariaSendStatus = (result: FlushResult): string => {
    if (result.skipped === "busy") return "חלון אישור של דיווח כבר פתוח באוצריא.";
    const parts = [
      result.sent ? `✅ נשלחו ${result.sent} הערות למפתח.` : "",
      result.queued ? `${result.queued} הערות נשמרו בתור של אוצריא ויישלחו אוטומטית כשיהיה חיבור.` : "",
      result.failed ? `❌ ${result.failed} הערות לא נשלחו. ${result.lastReason ?? ""}` : "",
      result.cancelled ? "השליחה בוטלה. ההערות שלא נשלחו נשמרו, ואפשר לשלוח אותן בלחיצה על „שלח עכשיו”." : "",
    ].filter(Boolean);
    return parts.join(" ") || "אין הערות שממתינות לשליחה.";
  };

  const sendNow = async (noteId?: string) => {
    setBusy(true); setError(""); setSendStatus(inOtzaria ? "ממתין לאישור בחלון של אוצריא…" : "שולח…");
    try {
      const result = await flushPendingFeedback({ force: true, appMode, noteId });
      setSendStatus(inOtzaria ? otzariaSendStatus(result) : result.skipped === "cooldown" ? `השירות הגביל זמנית את מספר השליחות. ננסה שוב אוטומטית בעוד ${Math.max(1, Math.ceil((getCooldownUntil() - Date.now()) / 60000))} דקות. ההערות שמורות.`
        : result.skipped === "busy" ? "שליחה כבר מתבצעת ברקע. נסו שוב בעוד רגע."
        : result.skipped === "offline" ? "אין חיבור לרשת. ההערות נשמרו וישלחו אוטומטית כשיהיה חיבור."
        : result.failed ? `❌ נשלחו ${result.sent}, ונכשלו ${result.failed}. ${result.lastReason ?? ""} ננסה שוב אוטומטית.` : result.sent ? `✅ נשלחו ${result.sent} הערות למפתח.` : "אין הערות שממתינות לשליחה.");
      await refresh();
    } finally { setBusy(false); }
  };

  const toggleAutoSend = (enabled: boolean) => { setAutoSend(enabled); setAutoSendEnabled(enabled); if (enabled) window.dispatchEvent(new Event("eruvin-feedback-saved")); };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!content.trim()) return;
    setBusy(true); setError("");
    try {
      const saved = await saveFeedbackNote(editingNote?.context ?? context, content, editingNote);
      setContent("");
      setEditingNote(undefined);
      setStatus(editingNote ? "ההערה עודכנה." : inOtzaria ? "ההערה נשמרה במכשיר." : (autoSend ? "ההערה נשמרה. היא תישלח למפתח אוטומטית כשיש חיבור לרשת." : "ההערה נשמרה במכשיר. השליחה האוטומטית כבויה."));
      await refresh();
      if (inOtzaria && autoSend) await sendNow(saved.id);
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
    const markdown = buildFeedbackMarkdown(visibleNotes);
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
    <div className="dialog-heading"><div><p className="eyebrow">{inOtzaria ? "נשמר במכשיר, נשלח דרך אוצריא" : "נשמר במכשיר, נשלח כשיש רשת"}</p><h2 id="feedback-title">הערות למפתח</h2></div><button type="button" className="icon-button" aria-label="סגור חלון משוב" onClick={onClose}>×</button></div>
    <div className="feedback-context" aria-label="ההקשר של ההערה החדשה">
      <strong>ההערה החדשה תשויך אל:</strong>
      {contextLines(context).map((line, index) => <span key={`${index}-${line}`}>{line}</span>)}
    </div>
    <form onSubmit={(event) => void submit(event)}>
      <label className="feedback-input-label" htmlFor="feedback-note-content">{editingNote ? "עריכת הערת מפתח" : "מה תרצה לשנות או לבדוק כאן?"}</label>
      <textarea id="feedback-note-content" autoFocus rows={4} maxLength={maxLength} value={content} onChange={(event) => setContent(event.target.value)} placeholder={inOtzaria ? "כתוב באג או בקשה. ההערה נשמרת במכשיר ונשלחת למפתח דרך אוצריא, אחרי אישור שלך." : "כתוב באג או בקשה. ההערה נשמרת במכשיר ונשלחת למפתח אוטומטית כשיש חיבור לרשת."} />
      <div className="feedback-form-footer"><span>{content.length}/{maxLength.toLocaleString("en-US")}</span><button type="submit" className="primary-button" disabled={busy || !content.trim()}>{busy ? "שומר…" : editingNote ? "עדכן הערה" : "שמור הערה"}</button>{editingNote && <button type="button" className="text-button" onClick={() => { setEditingNote(undefined); setContent(""); setStatus(""); }}>ביטול עריכה</button>}</div>
    </form>
    <section className="feedback-saved-list" aria-label="הערות שנשמרו">
      <div className="feedback-list-heading"><strong>{showHistory ? "היסטוריה: הערות שנשלחו" : "הערות שממתינות לשליחה"}</strong><span>{visibleNotes.length}</span><button type="button" className="text-button" onClick={() => setShowHistory((value) => !value)}>{showHistory ? "חזרה להערות" : `היסטוריה (${historyNotes.length})`}</button></div>
      {status && <p role="status" className="feedback-status">{status}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      {visibleNotes.length === 0 ? <p className="feedback-empty">{showHistory ? "עדיין לא נשלחו הערות." : "אין הערות שממתינות. הערות שנשלחו נמצאות בהיסטוריה."}</p> : <ul>{visibleNotes.map((note) => <li key={note.id}>
        <div className="feedback-note-content"><strong>{contextLines(note.context).join(" · ")}</strong><time dateTime={note.createdAt}>{new Date(note.createdAt).toLocaleString("he-IL")} · {note.queuedInOtzaria ? "נמסרה לתור השליחה של אוצריא" : note.sentAt ? `נשלחה למפתח ✓ ${new Date(note.sentAt).toLocaleString("he-IL")}` : "ממתינה לשליחה"}</time>{!note.sentAt && note.sendError && <small className="form-error">הניסיון האחרון נכשל: {note.sendError}</small>}<p>{note.content}</p></div>
        <div className="feedback-note-actions">{!note.sentAt && <button type="button" className="text-button" onClick={() => edit(note)}>ערוך</button>}<button type="button" className="text-button danger-text" onClick={() => void remove(note)}>מחק</button></div>
      </li>)}</ul>}
    </section>
    {copyFallback && <label className="feedback-copy-fallback">הערות להעתקה ידנית<textarea readOnly rows={8} value={copyFallback} onFocus={(event) => event.currentTarget.select()} /></label>}
    {!emailSavedInOtzaria && <label className="feedback-reply-email">מייל לחזרה (לא חובה)
      <input type="email" dir="ltr" inputMode="email" autoComplete="email" placeholder="name@example.com" value={replyEmail} onChange={(event) => { setReplyEmailState(event.target.value); setReplyEmail(event.target.value); }} />
      {replyEmail.trim() && !isPlausibleEmail(replyEmail) && <small className="form-error">כתובת המייל אינה תקינה ולא תישלח.</small>}
    </label>}
    <label className="feedback-autosend"><input type="checkbox" checked={autoSend} onChange={(event) => toggleAutoSend(event.target.checked)} /> {inOtzaria ? "אחרי שמירת הערה, פתח מיד את חלון השליחה של אוצריא" : "שלח הערות למפתח אוטומטית כשיש חיבור לרשת"}</label>
    <p className="feedback-privacy-note">{inOtzaria ? "ההערות נשמרות במכשיר. השליחה היא דרך אתר אוצריא, שמעביר את הדיווח למפתח. לפני כל שליחה אוצריא מציגה את הטקסט ומבקשת את אישורך (נשלח רק טקסט ההערה, המקום והזמן שבהם נכתבה וכתובת לחזרה אם יש, בלי ציורים). בלי חיבור לרשת אוצריא שומרת את הדיווח ושולחת אותו כשיהיה חיבור." : "ההערות נשמרות במכשיר גם ללא אינטרנט. כשיש חיבור הן נשלחות למפתח במייל (נשלח רק טקסט ההערה, המקום שבו נכתבה ומייל החזרה אם הוספת, בלי ציורים). בלי חיבור הן ממתינות, ואפשר גם להעתיק אותן ידנית."}</p>
    {sendStatus && <p role="status" className="feedback-send-status">{sendStatus}</p>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={() => void sendNow()} disabled={busy || pendingCount === 0}>שלח עכשיו{pendingCount ? ` (${pendingCount})` : ""}</button><button type="button" className="secondary-button" onClick={() => void copyAll()} disabled={visibleNotes.length === 0}>העתק הערות</button></div>
    <p className="feedback-contact-note">אם שליחה לא מתבצעת או שאין לכם חיבור לרשת במחשב הזה: העתיקו את ההערות ושלחו למייל <a href="mailto:3124498@gmail.com">3124498@gmail.com</a>. נא לכתוב באופן ברור, כיון שיתכן והערות שיתקבלו יועברו כמות שהן ל-AI לתיקון.</p>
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
