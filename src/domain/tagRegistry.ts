import { BEAM, DOORFRAME, LECHI } from "./cellTypes";

export const DEFAULT_TAGS = [
  "מבוי",
  "חצר",
  "פסי ביראות",
  "לחי",
  "קורה",
  "צורת הפתח",
  "קורה",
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

/** Drawing a tzurat hapetach or a beam adds its tag when the drawing is saved to the library (D-133). */
export function withDrawingTags(tags: readonly string[], drawing: { cells: ReadonlyArray<{ regions: ReadonlyArray<{ typeId: string }> }>; overlayCells?: ReadonlyArray<{ typeId: string }> }): string[] {
  const has = (typeId: string) => drawing.cells.some((cell) => cell.regions.some((region) => region.typeId === typeId))
    || Boolean(drawing.overlayCells?.some((piece) => piece.typeId === typeId));
  return [...new Set([...tags.map((tag) => tag.trim()).filter(Boolean), ...(has(DOORFRAME) ? ["צורת הפתח"] : []), ...(has(BEAM) ? ["קורה"] : []), ...(has(LECHI) ? ["לחי"] : [])])];
}

export function normalizeTagId(title: string): string {
  return title.trim().toLocaleLowerCase("he");
}
