import { DOORFRAME } from "./cellTypes";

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

/** Drawing a tzurat hapetach adds its tag when the drawing is saved to the library (D-133). */
export function withDrawingTags(tags: readonly string[], drawing: { cells: ReadonlyArray<{ regions: ReadonlyArray<{ typeId: string }> }>; overlayCells?: ReadonlyArray<{ typeId: string }> }): string[] {
  const has = drawing.cells.some((cell) => cell.regions.some((region) => region.typeId === DOORFRAME))
    || Boolean(drawing.overlayCells?.some((piece) => piece.typeId === DOORFRAME));
  return [...new Set([...tags.map((tag) => tag.trim()).filter(Boolean), ...(has ? ["צורת הפתח"] : [])])];
}

export function normalizeTagId(title: string): string {
  return title.trim().toLocaleLowerCase("he");
}
