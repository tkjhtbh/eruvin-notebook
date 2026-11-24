import type { SegmentKind } from "./types";

export const MIN_SEGMENTS = 3;
export const MAX_WORD_GAP = 3;

const BUILT_WORDS = new Set([
  "עומד", "עומדת", "עומדים", "עומדות", "עומדין", "עמוד", "בנוי", "בנויה", "בנויים", "בנין",
  "פס", "פסים", "פסין", "נשתייר", "נשתיירו", "נשאר", "נשארו", "נותר", "נותרו", "גדר", "גדור", "גדורה", "העמיד",
]);
const OPEN_WORDS = new Set([
  "פרוץ", "פרוצה", "פרוצים", "פרוצות", "פרצה", "פרצת", "פרצות", "נפרץ", "נפרצה", "פרץ", "הרחיק", "הרחיקו", "הרחקה", "אויר", "אוויר", "רווח", "רווחים",
]);

export function normalizeHebrewWord(value: string): string {
  return value.normalize("NFKC").replace(/[\u0591-\u05C7]/g, "").replace(/[׳״'".,:;!?()[\]{}]/g, "").toLowerCase();
}

export function segmentKind(word: string): SegmentKind | undefined {
  let normalized = normalizeHebrewWord(word);
  if (normalized.startsWith("ו") && normalized.length > 1) normalized = normalized.slice(1);
  if (BUILT_WORDS.has(normalized)) return "built";
  if (OPEN_WORDS.has(normalized)) return "open";
  return undefined;
}

export function isNumberCountNoun(word: string): boolean {
  const normalized = normalizeHebrewWord(word).replace(/^[ובכלמש]/, "");
  return new Set(["רוחות", "רוח", "מחיצות", "מחיצה", "פרצות", "דפנות", "צדדים", "פסים", "עומדים"]).has(normalized);
}

export function isUnitWord(word: string): "amot" | "tefachim" | undefined {
  const normalized = normalizeHebrewWord(word).replace(/^ו/, "");
  if (["אמה", "אמות", "אמת"].includes(normalized)) return "amot";
  if (["טפח", "טפחים", "טפחי"].includes(normalized)) return "tefachim";
  return undefined;
}

export function isLengthCue(word: string): boolean {
  const normalized = normalizeHebrewWord(word).replace(/^ו/, "");
  return ["רחב", "רוחב", "אורך", "ארכו", "ארכה"].includes(normalized);
}
