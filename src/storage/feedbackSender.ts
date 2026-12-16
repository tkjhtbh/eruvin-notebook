import type { FeedbackNote } from "../domain/model";
import { isOtzariaHost, OTZARIA_REPORT_MAX_LENGTH, reportToOtzaria } from "../otzaria/api";
import { listFeedbackNotes, markFeedbackFailed, markFeedbackSent } from "./feedbackStorage";

/**
 * D-137: שליחה של הערות משוב למפתח.
 * D-148: בתוך אוצריא הדיווח עובר דרך feedback.report של אוצריא (ראה flushThroughOtzaria), בלי גישה לרשת מהתוסף.
 * בדפדפן רגיל: אין שרת משלנו, לכן משתמשים בשירות העברת טפסים חינמי (FormSubmit) ששולח מייל לכתובת המפתח.
 * הכתובת מוגדרת בקבוע אחד כאן; החלפת שירות = החלפת הקבוע וגוף הבקשה בלבד.
 * ההערה נשמרת תמיד קודם מקומית; השליחה היא שכבה נפרדת שמסמנת `sentAt` רק אחרי אישור מהשרת.
 */
export const FEEDBACK_ENDPOINT = "https://formsubmit.co/ajax/3124498@gmail.com";
export const AUTO_SEND_SETTING_KEY = "eruvin-notebook.feedback.autoSend";
export const FLUSH_INTERVAL_MS = 5 * 60 * 1000;
// לשליחה מהדפדפן בלבד. על feedback.report של אוצריא אסור להטיל מגבלת זמן.
let REQUEST_TIMEOUT_MS = 45_000;
/** לבדיקות בלבד. */
export function setRequestTimeoutForTests(ms: number): void { REQUEST_TIMEOUT_MS = ms; }

export type FetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

export interface FlushResult { sent: number; failed: number; queued?: number; cancelled?: boolean; skipped: "offline" | "disabled" | "busy" | "cooldown" | undefined; lastReason?: string }

export const REPLY_EMAIL_KEY = "eruvin-notebook.feedback.replyEmail";

export function getReplyEmail(): string {
  try { return window.localStorage.getItem(REPLY_EMAIL_KEY) ?? ""; } catch { return ""; }
}

export function setReplyEmail(value: string): void {
  try { window.localStorage.setItem(REPLY_EMAIL_KEY, value.trim()); } catch { /* אחסון חסום */ }
}

export function isPlausibleEmail(value: string): boolean {
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value.trim());
}

export function isAutoSendEnabled(): boolean {
  try { return window.localStorage.getItem(AUTO_SEND_SETTING_KEY) !== "off"; } catch { return true; }
}

export function setAutoSendEnabled(enabled: boolean): void {
  try { window.localStorage.setItem(AUTO_SEND_SETTING_KEY, enabled ? "on" : "off"); } catch { /* אחסון חסום: נשארת ברירת המחדל */ }
}

/** גוף הבקשה. נשלחים רק טקסט ההערה והקשרה, בלי ציורים ובלי נתוני מחברת. */
export function buildFeedbackPayload(note: FeedbackNote, appMode: string, replyEmail = ""): Record<string, string> {
  const context = [note.context.location, note.context.targetLabel, note.context.targetId ? `מזהה: ${note.context.targetId}` : undefined, note.context.details]
    .filter((part): part is string => Boolean(part?.trim())).join(" · ");
  return {
    _subject: `משוב מחברת עירובין — ${note.context.location}`,
    _template: "table",
    _captcha: "false",
    "מזהה הערה": note.id,
    "נוצרה": note.createdAt,
    "הקשר": context,
    "תוכן": note.content,
    "סביבה": appMode,
    // השדה "email" משמש את FormSubmit ככתובת למענה: לחיצה על "השב" במייל תגיע אל המשתמש.
    ...(isPlausibleEmail(replyEmail) ? { email: replyEmail.trim() } : {}),
  };
}

/** כמה הערות נשלחות במייל אחד. פחות מיילים = פחות סיכוי למגבלת קצב של השירות. */
export const BATCH_SIZE = 10;
const COOLDOWN_KEY = "eruvin-notebook.feedback.cooldownUntil";
const COOLDOWN_MS = 15 * 60 * 1000;

export function getCooldownUntil(): number {
  try { return Number(window.localStorage.getItem(COOLDOWN_KEY)) || 0; } catch { return 0; }
}

function startCooldown(): void {
  try { window.localStorage.setItem(COOLDOWN_KEY, String(Date.now() + COOLDOWN_MS)); } catch { /* אחסון חסום */ }
}

function describeContext(note: FeedbackNote): string {
  return [note.context.location, note.context.targetLabel, note.context.targetId ? `מזהה: ${note.context.targetId}` : undefined, note.context.details]
    .filter((part): part is string => Boolean(part?.trim())).join(" · ");
}

/** הערה אחת: כמו קודם. כמה הערות: מייל אחד שמכיל את כולן. */
export function buildBatchPayload(notes: FeedbackNote[], appMode: string, replyEmail = ""): Record<string, string> {
  if (notes.length === 1) return buildFeedbackPayload(notes[0], appMode, replyEmail);
  return {
    _subject: `משוב מחברת עירובין — ${notes.length} הערות`,
    _template: "table",
    _captcha: "false",
    "מספר הערות": String(notes.length),
    "הערות": notes.map((note, index) => [`#${index + 1} · ${describeContext(note)} · ${note.createdAt} · ${note.id}`, note.content].join("\n")).join("\n\n---\n\n"),
    "סביבה": appMode,
    ...(isPlausibleEmail(replyEmail) ? { email: replyEmail.trim() } : {}),
  };
}

function isConfirmed(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return false;
  const success = (body as { success?: unknown }).success;
  return success === true || success === "true";
}

export interface SendOutcome { ok: boolean; reason?: string; rateLimited?: boolean }

/** הסבר בעברית לשגיאות הידועות של feedback.report. */
function otzariaFailureReason(message: string): string {
  if (message.includes("error.conflict")) return "חלון אישור אחר של אוצריא כבר פתוח. סגרו אותו ונסו שוב.";
  if (message.includes("error.internal")) return "אוצריא לא קיבלה את הדיווח: השרת דחה אותו, או שאין חיבור ותור הדיווחים כבוי בהגדרות אוצריא.";
  return `הדיווח דרך אוצריא נכשל (${message.slice(0, 120)}).`;
}

function failureReason(status: number, body: unknown): string {
  if (status === 429) return "השירות מגביל את מספר השליחות כרגע (429). ההערות נשמרו וננסה שוב אוטומטית בעוד כמה דקות.";
  const message = typeof body === "object" && body !== null && typeof (body as { message?: unknown }).message === "string" ? (body as { message: string }).message : "";
  if (/web server/i.test(message)) return "FormSubmit דחה את הבקשה כי לא הגיעה מאתר אינטרנט (חסר מקור הבקשה). זו מגבלה של השירות החינמי.";
  if (/activat/i.test(message)) return "השירות ממתין להפעלה: יש ללחוץ על מייל ההפעלה שנשלח ל-Gmail של המפתח (גם בספאם).";
  return `השרת לא אישר את ההודעה (קוד ${status})${message ? `: ${message.slice(0, 120)}` : ""}.`;
}

/** מגביל זמן לכל בקשה, גם כשהמעביר אינו מכבד ביטול. בלי זה בקשה תקועה חוסמת את כל השליחות. */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("תם הזמן לתשובה מהשרת")), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); }, (cause) => { clearTimeout(timer); reject(cause); });
  });
}

export function sendFeedbackNote(note: FeedbackNote, fetchImpl?: FetchLike, appMode?: string, replyEmail?: string): Promise<SendOutcome> {
  return sendFeedbackBatch([note], fetchImpl, appMode, replyEmail);
}

export async function sendFeedbackBatch(notes: FeedbackNote[], fetchImpl: FetchLike = (input, init) => fetch(input, init), appMode = "browser", replyEmail = ""): Promise<SendOutcome> {
  const controller = typeof AbortController === "undefined" ? undefined : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : undefined;
  try {
    const { response, body } = await withTimeout((async () => {
      const result = await fetchImpl(FEEDBACK_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(buildBatchPayload(notes, appMode, replyEmail)),
        signal: controller?.signal,
      });
      return { response: result, body: await result.json().catch(() => undefined) as unknown };
    })(), REQUEST_TIMEOUT_MS);
    if (response.ok && isConfirmed(body)) return { ok: true };
    return { ok: false, reason: failureReason(response.status, body), rateLimited: response.status === 429 };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "שגיאה";
    const timedOut = /timed out|timeout|תם הזמן/i.test(message);
    return { ok: false, reason: `${timedOut ? "לא התקבלה תשובה בזמן. ייתכן שההודעה בכל זאת הגיעה: כדאי לבדוק במייל לפני ניסיון נוסף. " : ""}הבקשה נכשלה (${message.slice(0, 120)}).` };
  } finally { if (timer) clearTimeout(timer); }
}

let flushing = false;
let flushStartedAt = 0;
const FLUSH_STALE_MS = 2 * 60 * 1000;

/** טקסט הדיווח לאוצריא: רק תוכן ההערות והקשרן. */
export function buildOtzariaDetails(notes: FeedbackNote[]): string {
  return notes.map((note, index) => `${notes.length > 1 ? `#${index + 1} · ` : ""}${describeContext(note)} · ${note.createdAt}\n${note.content}`).join("\n\n---\n\n");
}

/** מקבץ הערות לדיווחים עד מגבלת האורך, כדי שלכל דיווח יהיה חלון אישור אחד. הערה ארוכה מדי נשארת לבדה. */
export function groupForOtzaria(notes: FeedbackNote[]): FeedbackNote[][] {
  const groups: FeedbackNote[][] = [];
  for (const note of notes) {
    const last = groups[groups.length - 1];
    if (last && buildOtzariaDetails([...last, note]).length <= OTZARIA_REPORT_MAX_LENGTH) last.push(note); else groups.push([note]);
  }
  return groups;
}

/**
 * D-148: שליחה דרך אוצריא. נקראת רק אחרי פעולה של המשתמש, כי כל דיווח פותח חלון אישור.
 * לא בודקים כאן חיבור לרשת: בלי חיבור אוצריא שומרת את הדיווח בתור שלה. ביטול משאיר את ההערה ממתינה.
 */
async function flushThroughOtzaria(noteId?: string): Promise<FlushResult> {
  // בלי תפוגה: חלון האישור יכול להישאר פתוח זמן רב, ואוצריא מרשה חלון אחד בכל רגע.
  if (flushing) return { sent: 0, failed: 0, skipped: "busy" };
  flushing = true; flushStartedAt = Date.now();
  let sent = 0, queued = 0, failed = 0, cancelled = false, lastReason: string | undefined;
  try {
    const pending = (await listFeedbackNotes()).filter((note) => !note.sentAt && (!noteId || note.id === noteId)).reverse();
    const email = getReplyEmail().trim();
    for (const group of groupForOtzaria(pending)) {
      const details = buildOtzariaDetails(group);
      try {
        if (details.length > OTZARIA_REPORT_MAX_LENGTH) throw new Error("too-long");
        const result = await reportToOtzaria(details, isPlausibleEmail(email) ? email : undefined);
        if (result === "cancelled") { cancelled = true; break; }
        const sentAt = new Date().toISOString();
        for (const note of group) await markFeedbackSent(note.id, note.content, sentAt, result === "queued");
        if (result === "queued") queued += group.length; else sent += group.length;
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        lastReason = message === "too-long" ? "ההערה ארוכה מהמותר לדיווח באוצריא. קצרו אותה או חלקו אותה לשתי הערות." : otzariaFailureReason(message);
        failed += group.length;
        for (const note of group) await markFeedbackFailed(note.id, lastReason).catch(() => undefined);
      }
    }
    if (sent || queued || failed) window.dispatchEvent(new Event("eruvin-feedback-sent"));
    return { sent, queued, failed, cancelled, skipped: undefined, lastReason };
  } finally { flushing = false; }
}

/** שולח את כל ההערות שטרם נשלחו (או רק את `noteId`, בתוך אוצריא). כשל בהערה אחת לא עוצר את האחרות ולא מוחק דבר. */
export async function flushPendingFeedback(options: { force?: boolean; noteId?: string; fetchImpl?: FetchLike; online?: boolean; appMode?: string } = {}): Promise<FlushResult> {
  const online = options.online ?? (typeof navigator === "undefined" || navigator.onLine !== false);
  if (!options.force && !isAutoSendEnabled()) return { sent: 0, failed: 0, skipped: "disabled" };
  if (isOtzariaHost()) return flushThroughOtzaria(options.noteId);
  if (!online) return { sent: 0, failed: 0, skipped: "offline" };
  if (getCooldownUntil() > Date.now()) return { sent: 0, failed: 0, skipped: "cooldown" };
  if (flushing && Date.now() - flushStartedAt < FLUSH_STALE_MS) return { sent: 0, failed: 0, skipped: "busy" };
  flushing = true; flushStartedAt = Date.now();
  try {
    const pending = (await listFeedbackNotes()).filter((note) => !note.sentAt).reverse();
    let sent = 0, failed = 0, lastReason: string | undefined;
    const replyEmail = getReplyEmail();
    for (let from = 0; from < pending.length; from += BATCH_SIZE) {
      const batch = pending.slice(from, from + BATCH_SIZE);
      const outcome = await sendFeedbackBatch(batch, options.fetchImpl, options.appMode, replyEmail);
      if (outcome.ok) {
        const sentAt = new Date().toISOString();
        // אם הערה נערכה בזמן השליחה, markFeedbackSent משאיר אותה ממתינה.
        for (const note of batch) await markFeedbackSent(note.id, note.content, sentAt);
        sent += batch.length;
      } else {
        failed += batch.length; lastReason = outcome.reason;
        for (const note of batch) await markFeedbackFailed(note.id, outcome.reason ?? "השליחה נכשלה.").catch(() => undefined);
        if (outcome.rateLimited) { startCooldown(); break; }
      }
    }
    if ((sent || failed) && typeof window !== "undefined") window.dispatchEvent(new Event("eruvin-feedback-sent"));
    return { sent, failed, skipped: undefined, lastReason };
  } finally { flushing = false; }
}

/** בדפדפן: מפעיל שליחה בהפעלה, בחזרת החיבור לרשת ומדי כמה דקות. באוצריא אין שליחה ברקע, כי כל דיווח פותח חלון אישור. */
export function startFeedbackAutoSend(onResult?: (result: FlushResult) => void, appMode = "browser"): () => void {
  const run = () => { if (isOtzariaHost()) return; void flushPendingFeedback({ appMode }).then((result) => { if (result.sent || result.failed) onResult?.(result); }).catch(() => undefined); };
  run();
  window.addEventListener("online", run);
  window.addEventListener("eruvin-feedback-saved", run);
  const timer = window.setInterval(run, FLUSH_INTERVAL_MS);
  return () => { window.removeEventListener("online", run); window.removeEventListener("eruvin-feedback-saved", run); window.clearInterval(timer); };
}
