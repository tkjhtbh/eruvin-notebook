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
  "פס",
  "עומד מרובה",
  "עומד מרובה מב' רוחות",
  "עומד כפרוץ",
  "אתי אוירא",
  "פרצה י'",
  "פרצה בקרן זוית",
] as const;

export function normalizeTagId(title: string): string {
  return title.trim().toLocaleLowerCase("he");
}
