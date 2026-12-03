/**
 * Fonts for text written on the board and for floating notes (D-113).
 * Each text keeps its own font id; a missing id means the default font.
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

/** The family for a font id; a missing or unknown id gives the default font. */
export function textFontFamily(id: string | undefined): string {
  return (TEXT_FONT_OPTIONS.find((option) => option.id === id) ?? TEXT_FONT_OPTIONS[0]).family;
}
