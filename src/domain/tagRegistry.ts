export const DEFAULT_TAGS = [
  "מבוי",
  "חצר",
  "פסי ביראות",
  "לחי",
  "קורה",
  "צורת הפתח",
  "עירוב חצרות",
  "שיתוף מבואות",
  "רשות היחיד",
  "רשות הרבים",
] as const;

export function normalizeTagId(title: string): string {
  return title.trim().toLocaleLowerCase("he");
}
