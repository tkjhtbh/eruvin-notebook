export interface TextToken { raw: string; word: string; start: number; end: number; }

const MASK_PATTERNS = [
  /(?:עירובין|שבת|ביצה|סוכה|פסחים|ברכות|מגילה|חגיגה|יומא|כתובות|גיטין|קידושין|בבא\s+(?:קמא|מציעא|בתרא))\s+[א-ת]{1,4}[׳״'"״]?\s+[א-ת]{1,4}[׳״'"״]?/g,
  /(?:ס\s*[׳״'"״]?\s*ק|סימן|סי\s*[׳״'"״]?|שו\s*[׳״'"״]\s*ע|מ\s*[׳״'"״]\s*ב|תוד\s*[׳״'"״]\s*ה)\s*[א-ת]{1,5}(?:\s+[א-ת]{1,5})?/g,
  /עומד\s+מרובה|פרוץ\s+מרובה|פרוץ\s+כעומד|ניתר.{0,18}עומד|מותר.{0,18}עומד|יש\s+כאן.{0,24}עומד|סגי.{0,14}עומד|רוב\s+הדופן\s+עומד/g,
  /(?:האי|אותו|אותה)\s+(?:עומד|פרצה|פרוץ).{0,20}/g,
  /(?:יתר|יותר|עד)\s+(?:מ\s*)?[א-ת0-9]{1,5}|פחות\s+(?!משהו)(?:מ\s*)?[א-ת0-9]{1,5}/g,
  /ואח\s*[׳״'"״]?\s*כ|אח\s*[׳״'"״]?\s*כ/g,
  /מצד\s+אחד/g,
];

export function maskNoise(text: string): string {
  let result = text;
  for (const pattern of MASK_PATTERNS) result = result.replace(pattern, (match) => " ".repeat(match.length));
  return result;
}

export function tokenize(text: string): TextToken[] {
  const result: TextToken[] = [];
  const expression = /\d+(?:[.,]\d+|\/\d+)?|[¼½¾]|[א-ת]+(?:[׳״'"״][א-ת]+)?[׳״'"״]?/g;
  for (const match of text.matchAll(expression)) {
    const raw = match[0]; const start = match.index!;
    result.push({ raw, word: raw.normalize("NFKC").replace(/[\u0591-\u05C7]/g, "").replace(/[׳״'"״]/g, ""), start, end: start + raw.length });
  }
  return result;
}

export const LOCATION_PATTERN = /מזה\s+ומזה|מכאן\s+ומכאן|מצד\s+זה\s+ומצד\s+זה|באמצעיתו|באמצע|על\s+הארץ|למעלה|למטה|סמוך\s+(?:לדף|לארץ)|גובה|גבוה(?:ין|ים)?/g;
export const DIRECTION_PATTERN = /(?:ב|ל)?(?:כותל\s+)?(?:ה)?(?:דרום|דרומה|מזרח|מזרחה|צפון|צפונה|מערב|מערבה)|רוח\s+רביעית/g;
export const COURTYARD_PATTERN = /חצר\s+(?:[א-ת]+[׳״'"״]?[א-ת]*|[0-9]+)\s+על\s+(?:[א-ת]+[׳״'"״]?[א-ת]*|[0-9]+)/g;
