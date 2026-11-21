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

async function callOtzaria(method: string, params?: Record<string, unknown>): Promise<OtzariaResponse> {
  const api = window.Otzaria;
  if (!api) throw new Error("המחברת לא הצליחה להתחבר לאוצריא.");
  const response = await api.call(method, params);
  if (!response.success) throw new Error(response.error?.message || `הפעולה ${method} נכשלה באוצריא.`);
  return response;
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
  mode?: "light" | "dark";
  colorScheme?: Record<string, unknown>;
  typography?: { fontFamily?: unknown; uiFontFamily?: unknown; uiFont?: unknown; fontSize?: unknown; lineHeight?: unknown };
  surfaces?: { panel?: unknown; card?: unknown; topBar?: unknown };
  radius?: unknown;
  density?: { topBarHeight?: unknown };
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
  const typography = theme.typography;
  if (typeof typography?.fontFamily === "string" && typography.fontFamily.trim()) {
    root.style.setProperty("--font-main", `'${typography.fontFamily.replace(/[;'"\\]/g, "")}', serif`);
  }
  if (typeof typography?.uiFont === "string" && typography.uiFont.trim()) {
    root.style.setProperty("--font-ui", typography.uiFont.replace(/[;{}<>]/g, ""));
  } else if (typeof typography?.uiFontFamily === "string" && typography.uiFontFamily.trim()) {
    root.style.setProperty("--font-ui", `'${typography.uiFontFamily.replace(/[;'"\\]/g, "")}', system-ui, sans-serif`);
  }
  if (typeof typography?.fontSize === "number" && Number.isFinite(typography.fontSize)) {
    const size = `${Math.min(40, Math.max(12, typography.fontSize))}px`;
    root.style.setProperty("--font-size-base", size);
  }
  if (typeof typography?.lineHeight === "number" && Number.isFinite(typography.lineHeight)) {
    root.style.setProperty("--line-height", String(Math.min(2.5, Math.max(1, typography.lineHeight))));
  }
  const surfaces = theme.surfaces;
  const applySurface = (key: "panel" | "card" | "topBar", token: string) => {
    const value = surfaces?.[key];
    if (typeof value === "string" && /^#[\da-f]{6}$/i.test(value)) root.style.setProperty(token, value);
  };
  applySurface("panel", "--surface-panel");
  applySurface("card", "--surface-card");
  applySurface("topBar", "--surface-top-bar");
  if (typeof theme.radius === "number" && Number.isFinite(theme.radius)) root.style.setProperty("--radius", `${Math.max(4, Math.min(16, theme.radius))}px`);
  if (typeof theme.density?.topBarHeight === "number" && Number.isFinite(theme.density.topBarHeight)) {
    root.style.setProperty("--top-bar-height", `${Math.max(44, Math.min(80, theme.density.topBarHeight))}px`);
  }
  if (theme.mode === "light" || theme.mode === "dark") document.body.classList.toggle("dark-mode", theme.mode === "dark");
  root.dataset.otzariaPlugin = "true";
}

export function connectOtzariaTheme(): void {
  const api = window.Otzaria;
  if (!api) return;
  api.on("plugin.boot", applyThemePayload);
  api.on("theme.changed", applyThemePayload);
}
