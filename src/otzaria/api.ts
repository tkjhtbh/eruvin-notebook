import type { DiagramSourceReference, LibraryBackup } from "../domain/model";
import { validateNotebookBackup } from "../storage/backupStorage";

interface OtzariaResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: { message?: string; code?: string };
}

export interface OtzariaApi {
  call(method: string, params?: Record<string, unknown>): Promise<OtzariaResponse>;
  on(eventName: string, listener: (payload: unknown) => void): void;
}

export interface OtzariaReferenceSuggestion extends DiagramSourceReference {
  id?: number | null;
  isSourceLine?: boolean;
  isUserBook?: boolean;
}

declare global {
  interface Window { Otzaria?: OtzariaApi }
}

const NOTEBOOK_STORAGE_KEY = "eruvin-notebook.backup.v1";

export function isOtzariaHost(): boolean {
  return typeof window !== "undefined" && typeof window.Otzaria?.call === "function";
}

const READY_RETRY_MS = 150;
const READY_TIMEOUT_MS = 15_000;

/**
 * The plugin page may start before Otzaria finished connecting to it; until then every call is refused
 * with "not ready". Without waiting, the first load would fail and nothing would be saved in Otzaria
 * for the rest of the session (D-151).
 */
async function callWhenReady(api: OtzariaApi, method: string, params?: Record<string, unknown>): Promise<OtzariaResponse> {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  for (;;) {
    try { return await (window.Otzaria ?? api).call(method, params); }
    catch (error) {
      if (!(error instanceof Error) || !/not ready/i.test(error.message)) throw error;
      if (Date.now() >= deadline) throw new Error("אוצריא לא התחברה לתוסף בזמן.");
      await new Promise((resolve) => setTimeout(resolve, READY_RETRY_MS));
    }
  }
}

async function callOtzaria(method: string, params?: Record<string, unknown>): Promise<OtzariaResponse> {
  const api = window.Otzaria;
  if (!api) throw new Error("המחברת לא הצליחה להתחבר לאוצריא.");
  const response = await callWhenReady(api, method, params);
  if (!response.success) throw new Error(response.error?.message || `הפעולה ${method} נכשלה באוצריא.`);
  return response;
}

export type OtzariaReportResult = "sent" | "queued" | "cancelled";

/** אוצריא חותכת דיווח ארוך יותר בלי להודיע. */
export const OTZARIA_REPORT_MAX_LENGTH = 5000;

/**
 * D-148: דיווח למפתח דרך אתר אוצריא. אוצריא מציגה חלון אישור שאי אפשר לדלג עליו, ולכן הקריאה ממתינה למשתמש:
 * אין לעטוף אותה במגבלת זמן, ואין לקרוא לה ברקע. בלי רשת אוצריא שומרת בתור משלה ומחזירה "queued".
 */
export async function reportToOtzaria(details: string, reporterEmail?: string): Promise<OtzariaReportResult> {
  const api = window.Otzaria;
  if (!api) throw new Error("המחברת לא הצליחה להתחבר לאוצריא.");
  const response = await api.call("feedback.report", { details, ...(reporterEmail ? { reporterEmail } : {}) });
  if (!response.success) throw new Error([response.error?.code, response.error?.message].filter(Boolean).join(": ") || "הדיווח נכשל באוצריא.");
  if (response.data !== "sent" && response.data !== "queued" && response.data !== "cancelled") throw new Error("התקבלה מאוצריא תשובה לא מוכרת.");
  return response.data;
}

/** האם שמורה באוצריא כתובת לחזרה (היא גוברת על כתובת שהתוסף שולח). בכשל מחזיר false, ואז מציגים את השדה. */
export async function hasOtzariaReporterEmail(): Promise<boolean> {
  try { return (await callOtzaria("feedback.hasReporterEmail")).data === true; } catch { return false; }
}

export async function loadOtzariaBackup(): Promise<LibraryBackup | null> {
  const response = await callOtzaria("storage.get", { key: NOTEBOOK_STORAGE_KEY });
  if (response.data === null || response.data === undefined) return null;
  return validateNotebookBackup(response.data);
}

export async function saveOtzariaBackup(backup: LibraryBackup): Promise<void> {
  await callOtzaria("storage.set", { key: NOTEBOOK_STORAGE_KEY, value: backup as unknown as Record<string, unknown> });
}

export async function resolveOtzariaReference(query: string): Promise<OtzariaReferenceSuggestion[]> {
  if (!isOtzariaHost()) return [];
  const response = await callOtzaria("library.resolveRef", { ref: query.trim(), limit: 8 });
  if (!Array.isArray(response.data)) return [];
  return response.data.filter((value): value is OtzariaReferenceSuggestion => {
    if (typeof value !== "object" || value === null) return false;
    const item = value as Record<string, unknown>;
    return typeof item.bookId === "string" && typeof item.title === "string" && typeof item.reference === "string";
  });
}

export async function openOtzariaReference(reference: DiagramSourceReference): Promise<void> {
  const identity = reference.bookUid
    ? { bookUid: reference.bookUid }
    : { bookId: reference.bookId, ...(reference.type ? { type: reference.type } : {}), ...(reference.source ? { source: reference.source } : {}) };
  const response = await callOtzaria("reader.openBookAtRef", {
    ...identity,
    ref: reference.reference,
    ...(reference.index !== undefined ? { index: reference.index } : {}),
    highlight: true,
  });
  if (response.data === false) throw new Error("אוצריא לא הצליחה לפתוח את מראה המקום שנבחר.");
}

interface OtzariaTheme {
  colorScheme?: Record<string, unknown>;
  surfaces?: { panel?: unknown; card?: unknown; topBar?: unknown };
}

function applyThemePayload(payload: unknown): void {
  if (typeof payload !== "object" || payload === null) return;
  const root = document.documentElement;
  const outer = payload as Record<string, unknown>;
  const theme = (outer.theme && typeof outer.theme === "object" ? outer.theme : outer) as OtzariaTheme;
  const colors = theme.colorScheme;
  const colorRoles = [
    "primary", "onPrimary", "primaryContainer", "onPrimaryContainer",
    "secondary", "onSecondary", "secondaryContainer", "onSecondaryContainer",
    "tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer",
    "surface", "onSurface", "onSurfaceVariant", "surfaceContainerLowest",
    "surfaceContainerLow", "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest",
    "error", "onError", "errorContainer", "onErrorContainer", "outline", "outlineVariant",
    "inverseSurface", "onInverseSurface", "inversePrimary", "shadow", "scrim", "surfaceTint",
  ];
  for (const key of colorRoles) {
    const value = colors?.[key];
    if (typeof value === "string" && /^#[\da-f]{6}$/i.test(value)) {
      const designToken = `--color-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
      root.style.setProperty(designToken, value);
    }
  }
  const surfaces = theme.surfaces;
  const applySurface = (key: "panel" | "card" | "topBar", token: string) => {
    const value = surfaces?.[key];
    if (typeof value === "string" && /^#[\da-f]{6}$/i.test(value)) root.style.setProperty(token, value);
  };
  applySurface("panel", "--surface-panel");
  applySurface("card", "--surface-card");
  applySurface("topBar", "--surface-top-bar");
  root.dataset.otzariaPlugin = "true";
}

export function connectOtzariaTheme(): void {
  const api = window.Otzaria;
  if (!api) return;
  api.on("plugin.boot", applyThemePayload);
  api.on("theme.changed", applyThemePayload);
}

const SEEN_VERSION_KEY = "eruvin-notebook.seen-version.v1";

/** The version whose news were last shown, kept by Otzaria (D-170). */
export async function loadOtzariaSeenVersion(): Promise<string | undefined> {
  const { data } = await callOtzaria("storage.get", { key: SEEN_VERSION_KEY });
  const version = (data as { version?: unknown } | null | undefined)?.version;
  return typeof version === "string" ? version : undefined;
}

export async function saveOtzariaSeenVersion(version: string): Promise<void> {
  await callOtzaria("storage.set", { key: SEEN_VERSION_KEY, value: { version } });
}
