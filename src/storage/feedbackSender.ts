import type { FeedbackNote } from "../domain/model";
import { listFeedbackNotes, markFeedbackSent } from "./feedbackStorage";

/**
 * D-137: שליחה אוטומטית של הערות משוב למפתח.
 * אין שרת משלנו, לכן משתמשים בשירות העברת טפסים חינמי (FormSubmit) ששולח מייל לכתובת המפתח.
 * הכתובת מוגדרת בקבוע אחד כאן; החלפת שירות = החלפת הקבוע וגוף הבקשה בלבד.
 * ההערה נשמרת תמיד קודם מקומית; השליחה היא שכבה נפרדת שמסמנת `sentAt` רק אחרי אישור מהשרת.
 */
export const FEEDBACK_ENDPOINT = "https://formsubmit.co/ajax/3124498@gmail.com";
export const AUTO_SEND_SETTING_KEY = "eruvin-notebook.feedback.autoSend";
export const FLUSH_INTERVAL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 15_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

export interface FlushResult { sent: number; failed: number; skipped: "offline" | "disabled" | "busy" | undefined }

export function isAutoSendEnabled(): boolean {
  try { return window.localStorage.getItem(AUTO_SEND_SETTING_KEY) !== "off"; } catch { return true; }
}

export function setAutoSendEnabled(enabled: boolean): void {
  try { window.localStorage.setItem(AUTO_SEND_SETTING_KEY, enabled ? "on" : "off"); } catch { /* אחסון חסום: נשארת ברירת המחדל */ }
}

/** גוף הבקשה. נשלחים רק טקסט ההערה והקשרה, בלי ציורים ובלי נתוני מחברת. */
export function buildFeedbackPayload(note: FeedbackNote, appMode: string): Record<string, string> {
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
  };
}

function isConfirmed(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return false;
  const success = (body as { success?: unknown }).success;
  return success === true || success === "true";
}

export async function sendFeedbackNote(note: FeedbackNote, fetchImpl: FetchLike = (input, init) => fetch(input, init), appMode = "browser"): Promise<boolean> {
  const controller = typeof AbortController === "undefined" ? undefined : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : undefined;
  try {
    const response = await fetchImpl(FEEDBACK_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(buildFeedbackPayload(note, appMode)),
      signal: controller?.signal,
    });
    if (!response.ok) return false;
    return isConfirmed(await response.json().catch(() => undefined));
  } catch { return false; } finally { if (timer) clearTimeout(timer); }
}

let flushing = false;

/** שולח את כל ההערות שטרם נשלחו. כשל בהערה אחת לא עוצר את האחרות ולא מוחק דבר. */
export async function flushPendingFeedback(options: { force?: boolean; fetchImpl?: FetchLike; online?: boolean; appMode?: string } = {}): Promise<FlushResult> {
  const online = options.online ?? (typeof navigator === "undefined" || navigator.onLine !== false);
  if (!options.force && !isAutoSendEnabled()) return { sent: 0, failed: 0, skipped: "disabled" };
  if (!online) return { sent: 0, failed: 0, skipped: "offline" };
  if (flushing) return { sent: 0, failed: 0, skipped: "busy" };
  flushing = true;
  try {
    const pending = (await listFeedbackNotes()).filter((note) => !note.sentAt).reverse();
    let sent = 0, failed = 0;
    for (const note of pending) {
      if (await sendFeedbackNote(note, options.fetchImpl, options.appMode)) {
        // אם ההערה נערכה בזמן השליחה, markFeedbackSent משאיר אותה ממתינה.
        await markFeedbackSent(note.id, note.content, new Date().toISOString());
        sent += 1;
      } else failed += 1;
    }
    if (sent && typeof window !== "undefined") window.dispatchEvent(new Event("eruvin-feedback-sent"));
    return { sent, failed, skipped: undefined };
  } finally { flushing = false; }
}

/** מפעיל שליחה בהפעלה, בחזרת החיבור לרשת ומדי כמה דקות. מחזיר פונקציית ניקוי. */
export function startFeedbackAutoSend(onResult?: (result: FlushResult) => void, appMode = "browser"): () => void {
  const run = () => { void flushPendingFeedback({ appMode }).then((result) => { if (result.sent || result.failed) onResult?.(result); }).catch(() => undefined); };
  run();
  window.addEventListener("online", run);
  window.addEventListener("eruvin-feedback-saved", run);
  const timer = window.setInterval(run, FLUSH_INTERVAL_MS);
  return () => { window.removeEventListener("online", run); window.removeEventListener("eruvin-feedback-saved", run); window.clearInterval(timer); };
}
