import type { CellTypeId } from "./cellTypes";
import type { Fraction } from "./model";

export interface DescribedRun { typeId: CellTypeId; length: Fraction; }
export type SequenceParseResult =
  | { ok: true; runs: DescribedRun[]; total: Fraction }
  | { ok: false; error: string };

const NUMBER_WORDS: Record<string, number> = {
  אחד: 1, אחת: 1, אחדת: 1, שני: 2, שתי: 2, שניים: 2, שתיים: 2, שנים: 2,
  שלוש: 3, שלושה: 3, שלושת: 3, ארבע: 4, ארבעה: 4, ארבעת: 4, חמש: 5, חמישה: 5, חמשת: 5,
  שש: 6, שישה: 6, ששת: 6, שבע: 7, שבעה: 7, שבעת: 7, שמונה: 8, שמונת: 8, תשע: 9, תשעה: 9,
  עשר: 10, עשרה: 10, עשרים: 20, שלושים: 30, ארבעים: 40, חמישים: 50, שישים: 60,
  שבעים: 70, שמונים: 80, תשעים: 90, מאה: 100,
};
const LETTER_NAMES: Record<string, number> = {
  אלף: 1, בית: 2, גימל: 3, דלת: 4, הא: 5, וו: 6, ואו: 6, זין: 7, זיין: 7, חית: 8, טית: 9,
  יוד: 10, כף: 20, למד: 30, מם: 40, נון: 50, סמך: 60, עין: 70, פה: 80, צדי: 90,
  קוף: 100, ריש: 200, שין: 300, תו: 400,
};
const GEMATRIA: Record<string, number> = {
  א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ך: 20,
  ל: 30, מ: 40, ם: 40, נ: 50, ן: 50, ס: 60, ע: 70, פ: 80, ף: 80, צ: 90, ץ: 90,
  ק: 100, ר: 200, ש: 300, ת: 400,
};
const TYPE_WORDS: Record<string, CellTypeId> = {
  עומד: "built", עומדת: "built", עמוד: "built", בנוי: "built", בנויה: "built", בנין: "built",
  פרוץ: "open", פרוצה: "open", פרוצים: "open", פרוצות: "open", פחות: "open",
};
const UNIT_WORDS = new Set(["קוביה", "קובייה", "קוביות", "אמה", "אמות", "עמה"]);

function gcd(a: number, b: number): number {
  let left = Math.abs(a); let right = Math.abs(b);
  while (right) [left, right] = [right, left % right];
  return left || 1;
}
function fraction(n: number, d: number): Fraction {
  const divisor = gcd(n, d);
  return { n: n / divisor, d: d / divisor };
}
function add(left: Fraction, right: Fraction): Fraction {
  return fraction(left.n * right.d + right.n * left.d, left.d * right.d);
}
function validFraction(value: Fraction): boolean {
  return Number.isSafeInteger(value.n) && Number.isSafeInteger(value.d) && value.n > 0 && value.d <= 24 && 24 % value.d === 0;
}
function parseNumericToken(token: string): Fraction | undefined {
  if (/^\d+\/\d+$/.test(token)) {
    const [n, d] = token.split("/").map(Number);
    if (!d) return undefined;
    const value = fraction(n!, d!);
    return validFraction(value) ? value : undefined;
  }
  if (/^\d+[.,]\d+$/.test(token)) {
    const [whole, decimal] = token.replace(",", ".").split(".");
    const denominator = 10 ** decimal!.length;
    const value = fraction(Number(whole) * denominator + Number(decimal), denominator);
    return validFraction(value) ? value : undefined;
  }
  if (/^\d+$/.test(token)) {
    const value = fraction(Number(token), 1);
    return validFraction(value) ? value : undefined;
  }
  if (token === "½") return fraction(1, 2);
  if (token === "¼") return fraction(1, 4);
  if (token === "¾") return fraction(3, 4);
  return undefined;
}
function numberWord(token: string): number | undefined {
  const word = token.replace(/^ו/, "");
  if (NUMBER_WORDS[word] !== undefined) return NUMBER_WORDS[word];
  if (LETTER_NAMES[word] !== undefined) return LETTER_NAMES[word];
  if (word && [...word].every((letter) => GEMATRIA[letter] !== undefined)) {
    return [...word].reduce((sum, letter) => sum + GEMATRIA[letter]!, 0);
  }
  return undefined;
}
function fractionWord(token: string): Fraction | undefined {
  const word = token.replace(/^(?:ו|ב|ל|כ|ה)+/, "");
  if (["חצי", "חציה", "חציו", "חצייה", "חציים", "חציתן", "חציהם", "מחצי", "מחצית", "מחציתה", "מחציתו"].includes(word)) return fraction(1, 2);
  if (["רבע", "רביעית"].includes(word)) return fraction(1, 4);
  if (["שליש", "שלישית"].includes(word)) return fraction(1, 3);
  if (word === "שמינית") return fraction(1, 8);
  return undefined;
}
function tokenize(text: string): string[] {
  const normalized = text.replace(/½/g, " 1/2 ").replace(/¼/g, " 1/4 ").replace(/¾/g, " 3/4 ")
    .normalize("NFKC").replace(/[\u0591-\u05C7]/g, "").replace(/[״׳']/g, "")
    .replace(/[–—-]/g, " ").replace(/[,;:!?()\[\]{}]/g, " ").toLowerCase();
  return normalized.match(/\d+(?:[.,]\d+|\/\d+)?|[¼½¾]|[א-ת]+/g) ?? [];
}
function parseLength(tokens: string[], index: number): { value: Fraction; next: number } | undefined {
  let value = parseNumericToken(tokens[index]!);
  let next = index + 1;
  if (!value) {
    const partialOnly = fractionWord(tokens[index]!);
    if (partialOnly) value = partialOnly;
  }
  if (!value) {
    const first = numberWord(tokens[index]!);
    if (first === undefined) return undefined;
    let whole = first;
    const second = tokens[next];
    const secondValue = second ? numberWord(second) : undefined;
    if (secondValue !== undefined && (second!.startsWith("ו") || ((second === "עשרה" || second === "עשר") && first < 10))) {
      whole += secondValue;
      next++;
    }
    value = fraction(whole, 1);
  }
  const partial = tokens[next] ? fractionWord(tokens[next]!) : undefined;
  if (partial) {
    value = add(value, partial);
    next++;
  } else if (tokens[next]?.includes("/")) {
    const mixedFraction = parseNumericToken(tokens[next]!);
    if (mixedFraction) { value = add(value, mixedFraction); next++; }
  } else if (tokens[next] && ["½", "¼", "¾"].includes(tokens[next]!)) {
    value = add(value, parseNumericToken(tokens[next]!)!);
    next++;
  }
  return validFraction(value) ? { value, next } : undefined;
}

/** Deterministically parses a sequence description without network access or AI interpretation. */
export function parseSequenceDescription(text: string): SequenceParseResult {
  if (!text.trim()) return { ok: false, error: "כתוב רצף, למשל: עומד 5, פרוץ 3, עומד 2." };
  if (text.includes("חצר")) return { ok: false, error: "כרגע אפשר לתאר רוח אחת. תיאור חצר בארבע רוחות יתווסף בהמשך." };
  const tokens = tokenize(text);
  const runs: DescribedRun[] = [];
  let currentType: CellTypeId | undefined;
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index]!;
    if (UNIT_WORDS.has(token)) { index++; continue; }
    const type = TYPE_WORDS[token] ?? TYPE_WORDS[token.replace(/^ו/, "")];
    if (type) {
      currentType = type;
      index++;
      continue;
    }
    const parsed = parseLength(tokens, index);
    if (!parsed) {
      const namedValue = numberWord(token) !== undefined || parseNumericToken(token) !== undefined || fractionWord(token) !== undefined || /^\d/.test(token);
      return { ok: false, error: namedValue ? "השבר הזה לא נתמך עדיין. השתמש בחצי, רבע, שליש, שמינית, או במספר שאפשר לחלק ל-24." : "לא הבנתי את „" + token + "”. כתוב סוג (עומד/בנוי או פרוץ) ואורך." };
    }
    if (!currentType) return { ok: false, error: "צריך לציין בתחילת הרצף אם הוא עומד/בנוי או פרוץ." };
    const previous = runs.at(-1);
    if (previous?.typeId === currentType) previous.length = add(previous.length, parsed.value);
    else runs.push({ typeId: currentType, length: parsed.value });
    currentType = currentType === "built" ? "open" : "built";
    index = parsed.next;
  }
  if (!runs.length) return { ok: false, error: "לא נמצא רצף לציור." };
  const total = runs.reduce((sum, run) => add(sum, run.length), { n: 0, d: 1 });
  return { ok: true, runs, total };
}
