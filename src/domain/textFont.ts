/**
 * The font for text on the board and in the floating notes (D-113).
 * A display setting only: it is kept on this computer and never saved with the drawings.
 */
export interface TextFontOption {
  id: string;
  label: string;
  /** CSS font-family list; the browser uses the first font that is installed. */
  family: string;
}

export const TEXT_FONT_OPTIONS: readonly TextFontOption[] = [
  { id: "arial", label: "Arial", family: "Arial, sans-serif" },
  { id: "david", label: "David", family: "David, Arial, sans-serif" },
  { id: "miriam", label: "Miriam", family: "'Miriam', 'David', Arial, sans-serif" },
  { id: "narkisim", label: "Narkisim", family: "Narkisim, David, Arial, sans-serif" },
  { id: "times", label: "Times New Roman", family: "'Times New Roman', Times, serif" },
  { id: "courier", label: "Courier New", family: "'Courier New', Courier, monospace" },
  { id: "rubik", label: "Rubik", family: "Rubik, system-ui, sans-serif" },
];

export const DEFAULT_TEXT_FONT_ID = "arial";
const STORAGE_KEY = "eruvin-text-font";

/** The family for a font id; unknown or missing ids fall back to the default. */
export function textFontFamily(id: string | undefined): string {
  return (TEXT_FONT_OPTIONS.find((option) => option.id === id) ?? TEXT_FONT_OPTIONS[0]).family;
}

export function loadTextFontId(): string {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    return TEXT_FONT_OPTIONS.some((option) => option.id === stored) ? stored! : DEFAULT_TEXT_FONT_ID;
  } catch {
    return DEFAULT_TEXT_FONT_ID;
  }
}

export function saveTextFontId(id: string): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, id);
  } catch {
    // Storage may be unavailable (private mode); the choice then lasts for this session only.
  }
}
