import { isUnitWord, normalizeHebrewWord } from "./lexicon";
import type { Approximation, MeasureUnit } from "./types";
import type { TextToken } from "./noiseFilters";

export interface ParsedNumber { value: { n: number; d: number }; unit: MeasureUnit; approx?: Approximation; start: number; end: number; tokenIndex: number; }
const WORD_NUMBERS: Record<string, number> = {
  אחד: 1, אחת: 1, אחדת: 1, אחדים: 1, ראשון: 1, ראשונה: 1,
  שני: 2, שתי: 2, שניים: 2, שתיים: 2, שנים: 2, שניהם: 2,
  שלוש: 3, שלושה: 3, שלושת: 3, ארבע: 4, ארבעה: 4, ארבעת: 4, חמש: 5, חמישה: 5, חמשת: 5,
  שש: 6, שישה: 6, ששת: 6, שבע: 7, שבעה: 7, שבעת: 7, שמונה: 8, שמונת: 8,
  תשע: 9, תשעה: 9, עשר: 10, עשרה: 10, אחדעשר: 11, אחדעשרה: 11, שניםעשר: 12, שניםעשרה: 12,
  שלושהעשר: 13, שלושעשרה: 13, ארבעהעשר: 14, ארבעהעשרה: 14, חמישהעשר: 15, חמשהעשר: 15,
  שישהעשר: 16, ששהעשר: 16, שבעהעשר: 17, שמונהעשר: 18, תשעהעשר: 19, עשרים: 20,
  שלושים: 30, ארבעים: 40, חמישים: 50, שישים: 60, שבעים: 70, שמונים: 80, תשעים: 90, מאה: 100,
  אלף: 1000,
};
const GEMATRIA: Record<string, number> = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ך: 20, ל: 30, מ: 40, ם: 40, נ: 50, ן: 50, ס: 60, ע: 70, פ: 80, ף: 80, צ: 90, ץ: 90, ק: 100, ר: 200, ש: 300, ת: 400 };

function parseAtom(token: TextToken, allowUnpunctuatedGematria: boolean): { value: { n: number; d: number }; unit: MeasureUnit } | undefined {
  const raw = token.raw.normalize("NFKC").replace(/[\u0591-\u05C7]/g, "");
  const compact = raw.replace(/[׳״'"״\s]/g, "");
  if (["דא", "ד׳א"].includes(compact)) return { value: { n: 4, d: 1 }, unit: "amot" };
  if (["בט", "ב׳ט"].includes(compact)) return { value: { n: 2, d: 1 }, unit: "tefachim" };
  if (["גט", "ג׳ט"].includes(compact)) return { value: { n: 3, d: 1 }, unit: "tefachim" };
  if (["דט", "ד׳ט"].includes(compact)) return { value: { n: 4, d: 1 }, unit: "tefachim" };
  if (["או״מ", "אומ"].includes(compact)) return { value: { n: 1, d: 1 }, unit: "amot" };
  const unit = isUnitWord(compact);
  if (unit) return { value: { n: 1, d: 1 }, unit };
  const numeric = /^(\d+)(?:[.,](\d+)|\/(\d+))?$/.exec(compact);
  if (numeric) {
    const whole = Number(numeric[1]);
    if (!Number.isSafeInteger(whole) || whole < 0) return undefined;
    if (numeric[3]) { const d = Number(numeric[3]); if (!Number.isSafeInteger(d) || !d || d > 1000) return undefined; return { value: reduce(whole, d), unit: "unspecified" }; }
    if (numeric[2]) { if (numeric[2].length > 6) return undefined; const d = 10 ** numeric[2].length; return { value: reduce(whole * d + Number(numeric[2]), d), unit: "unspecified" }; }
    return { value: { n: whole, d: 1 }, unit: "unspecified" };
  }
  const fractionGlyphs: Record<string, { n: number; d: number }> = { "½": { n: 1, d: 2 }, "¼": { n: 1, d: 4 }, "¾": { n: 3, d: 4 } };
  if (fractionGlyphs[compact]) return { value: fractionGlyphs[compact], unit: "unspecified" };
  let word = normalizeHebrewWord(compact);
  if (WORD_NUMBERS[word] !== undefined) return { value: { n: WORD_NUMBERS[word]!, d: 1 }, unit: "unspecified" };
  const endsWithQuotation = /[׳״'"״]$/.test(raw);
  if (endsWithQuotation && /^[ובכלמש]/.test(word) && word.length > 1) word = word.slice(1);
  if (WORD_NUMBERS[word] !== undefined) return { value: { n: WORD_NUMBERS[word]!, d: 1 }, unit: "unspecified" };
  const hasPunctuation = [...raw].some((character) => "׳״'\"".includes(character));
  if (!hasPunctuation && word.length > 1 && !allowUnpunctuatedGematria) return undefined;
  if (word && [...word].every((letter) => GEMATRIA[letter] !== undefined)) {
    const value = [...word].reduce((sum, letter) => sum + GEMATRIA[letter]!, 0);
    if (!hasPunctuation && word.length > 1 && canonicalGematria(value) !== word.replace(/[ךםןףץ]/g, (letter) => ({ ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" })[letter]!)) return undefined;
    return { value: { n: value, d: 1 }, unit: "unspecified" };
  }
  return undefined;
}

function canonicalGematria(value: number): string | undefined {
  if (!Number.isInteger(value) || value < 1 || value > 999) return undefined;
  let remaining = value; let result = "";
  while (remaining >= 400) { result += "ת"; remaining -= 400; }
  for (const [amount, letter] of [[300, "ש"], [200, "ר"], [100, "ק"]] as const) {
    if (remaining >= amount) { result += letter; remaining -= amount; break; }
  }
  if (remaining === 15) return `${result}טו`;
  if (remaining === 16) return `${result}טז`;
  for (const [amount, letter] of [[90, "צ"], [80, "פ"], [70, "ע"], [60, "ס"], [50, "נ"], [40, "מ"], [30, "ל"], [20, "כ"], [10, "י"]] as const) {
    if (remaining >= amount) { result += letter; remaining -= amount; break; }
  }
  const units = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט"];
  return result + units[remaining];
}

function reduce(n: number, d: number): { n: number; d: number } { let a = n; let b = d; while (b) [a, b] = [b, a % b]; return { n: n / (a || 1), d: d / (a || 1) }; }

export function parseNumberAt(tokens: TextToken[], index: number, allowUnpunctuatedGematria = false): ParsedNumber | undefined {
  const atom = parseAtom(tokens[index]!, allowUnpunctuatedGematria);
  if (!atom) return undefined;
  let value = atom.value; let unit = atom.unit; let end = tokens[index]!.end;
  let next = index + 1;
  const nextWord = tokens[next] ? normalizeHebrewWord(tokens[next]!.raw) : "";
  if (["ועשרה", "ועשר", "עשרה", "עשר"].includes(nextWord) && value.d === 1 && value.n < 10) {
    value = { n: value.n + 10, d: 1 }; end = tokens[next]!.end; next++;
  }
  const nextUnit = tokens[next] ? isUnitWord(tokens[next]!.raw) : undefined;
  if (nextUnit) { unit = nextUnit; end = tokens[next]!.end; next++; }
  if (["ומשהו", "משהו"].includes(normalizeHebrewWord(tokens[next]?.raw ?? ""))) { value = { ...value }; end = tokens[next]!.end; next++; return { value, unit, approx: "plus-something", start: tokens[index]!.start, end, tokenIndex: index }; }
  const modifier = normalizeHebrewWord(tokens[next]?.raw ?? "");
  if (["פמ", "פחותמשהו", "פחות"].includes(modifier) && (modifier !== "פחות" || normalizeHebrewWord(tokens[next + 1]?.raw ?? "") === "משהו")) {
    const count = modifier === "פחות" ? 2 : 1; end = tokens[next + count - 1]!.end; return { value, unit, approx: "minus-something", start: tokens[index]!.start, end, tokenIndex: index };
  }
  return { value, unit, start: tokens[index]!.start, end, tokenIndex: index };
}
