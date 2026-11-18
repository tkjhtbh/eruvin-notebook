const UNITS = ["", "א", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט"];
const TENS = ["", "י", "כ", "ל", "מ", "נ", "ס", "ע", "פ", "צ"];
const HUNDREDS = [[400, "ת"], [300, "ש"], [200, "ר"], [100, "ק"]] as const;
const QUOTES = /[׳״'"\s]/g;

export function numberToHebrewPage(value: number): string {
  if (!Number.isSafeInteger(value) || value < 1 || value > 9999) throw new Error("מספר דף חייב להיות מספר שלם בין 1 ל-9999.");
  if (value === 15) return "ט״ו";
  if (value === 16) return "ט״ז";
  let remaining = value;
  let letters = "";
  while (remaining >= 400) { letters += "ת"; remaining -= 400; }
  for (const [amount, letter] of HUNDREDS) {
    if (remaining >= amount) { letters += letter; remaining -= amount; }
  }
  if (remaining > 0) letters += TENS[Math.floor(remaining / 10)] + UNITS[remaining % 10];
  if (letters.length < 2) return letters;
  return `${letters.slice(0, -1)}״${letters.slice(-1)}`;
}

export function parseHebrewPage(input: string): number | undefined {
  const value = input.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) {
    const numeric = Number(value);
    return Number.isSafeInteger(numeric) && numeric >= 1 && numeric <= 9999 ? numeric : undefined;
  }
  const letters = value.replace(QUOTES, "");
  if (!/^[אבגדהוזחטיכלמנסעפצקרשת]+$/.test(letters)) return undefined;
  const values: Record<string, number> = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ל: 30, מ: 40, נ: 50, ס: 60, ע: 70, פ: 80, צ: 90, ק: 100, ר: 200, ש: 300, ת: 400 };
  const total = [...letters].reduce((sum, letter) => sum + values[letter]!, 0);
  if (total > 9999) return undefined;
  return numberToHebrewPage(total).replace(QUOTES, "") === letters ? total : undefined;
}
