import type { LibraryBackup } from "../domain/model";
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

interface OtzariaTheme {
  colorScheme?: Record<string, unknown>;
  typography?: { fontFamily?: unknown; fontSize?: unknown; lineHeight?: unknown };
}

function applyThemePayload(payload: unknown): void {
  if (typeof payload !== "object" || payload === null) return;
  const root = document.documentElement;
  const outer = payload as Record<string, unknown>;
  const theme = (outer.theme && typeof outer.theme === "object" ? outer.theme : outer) as OtzariaTheme;
  const colors = theme.colorScheme;
  const colorVariables: Record<string, string> = {
    primary: "--otz-primary",
    onPrimary: "--otz-on-primary",
    secondary: "--otz-secondary",
    onSecondary: "--otz-on-secondary",
    secondaryContainer: "--otz-secondary-container",
    onSecondaryContainer: "--otz-on-secondary-container",
    surface: "--otz-surface",
    onSurface: "--otz-on-surface",
    surfaceContainerHigh: "--otz-surface-high",
    surfaceContainerHighest: "--otz-surface-highest",
    error: "--otz-error",
    outline: "--otz-outline",
  };
  for (const [key, variable] of Object.entries(colorVariables)) {
    const value = colors?.[key];
    if (typeof value === "string" && /^#[\da-f]{6}$/i.test(value)) {
      root.style.setProperty(variable, value);
      const designToken = `--color-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
      root.style.setProperty(designToken, value);
    }
  }
  const typography = theme.typography;
  if (typeof typography?.fontFamily === "string" && typography.fontFamily.trim()) {
    const family = `"${typography.fontFamily.replace(/["\\]/g, "")}"`;
    root.style.setProperty("--otz-font-family", family);
    root.style.setProperty("--font-main", family);
  }
  if (typeof typography?.fontSize === "number" && Number.isFinite(typography.fontSize)) {
    const size = `${Math.min(40, Math.max(12, typography.fontSize))}px`;
    root.style.setProperty("--otz-font-size", size);
    root.style.setProperty("--font-size-base", size);
  }
  if (typeof typography?.lineHeight === "number" && Number.isFinite(typography.lineHeight)) {
    root.style.setProperty("--otz-line-height", String(Math.min(2.5, Math.max(1, typography.lineHeight))));
  }
  root.dataset.otzariaPlugin = "true";
}

export function connectOtzariaTheme(): void {
  const api = window.Otzaria;
  if (!api) return;
  api.on("plugin.boot", applyThemePayload);
  api.on("theme.changed", applyThemePayload);
}
