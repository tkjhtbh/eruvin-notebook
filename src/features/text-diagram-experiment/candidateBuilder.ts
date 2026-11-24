import { isLengthCue, isNumberCountNoun, normalizeHebrewWord, segmentKind, MIN_SEGMENTS, MAX_WORD_GAP } from "./lexicon";
import { parseNumberAt, type ParsedNumber } from "./numberParser";
import { COURTYARD_PATTERN, DIRECTION_PATTERN, LOCATION_PATTERN, maskNoise, tokenize } from "./noiseFilters";
import type { ExperimentSegment, MeasureUnit, TextCandidate } from "./types";

interface Cue { index: number; kind: "built" | "open"; imperative?: boolean; }
const MAX_DRAW_LENGTH = 1000;

function allMatches(pattern: RegExp, text: string): RegExpExecArray[] {
  pattern.lastIndex = 0; const matches: RegExpExecArray[] = []; let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) { matches.push(match); if (!match[0].length) pattern.lastIndex++; }
  return matches;
}

function cuesFor(words: string[]): Cue[] {
  const cues: Cue[] = []; const hiddenNouns = new Set<number>();
  words.forEach((word, index) => {
    const normalized = normalizeHebrewWord(word).replace(/^ו/, "");
    if (normalized === "עשה" || normalized === "עשו") {
      const next = normalizeHebrewWord(words[index + 1] ?? "").replace(/^ו/, "");
      if (["פס", "כותל", "מחיצה"].includes(next)) { cues.push({ index, kind: "built", imperative: true }); hiddenNouns.add(index + 1); }
      return;
    }
    if (normalized === "הניח") {
      const hasGeometryBefore = cues.some((cue) => cue.index < index && index - cue.index <= 12);
      if (hasGeometryBefore) cues.push({ index, kind: "open" });
      return;
    }
    const kind = segmentKind(word);
    if (kind && !hiddenNouns.has(index)) cues.push({ index, kind });
  });
  return cues;
}

function numbersFor(tokens: ReturnType<typeof tokenize>, words: string[], cues: Cue[]): ParsedNumber[] {
  const results: ParsedNumber[] = []; let occupiedUntil = -1;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    if (token.start < occupiedUntil) continue;
    const normalized = normalizeHebrewWord(token.raw);
    const nearbyType = cues.some((cue) => Math.abs(cue.index - index) - 1 <= MAX_WORD_GAP);
    const nearbyLength = words.some((word, wordIndex) => isLengthCue(word) && Math.abs(wordIndex - index) <= 2);
    const precedingWallLabel = index > 0 && normalizeHebrewWord(words[index - 1]!) === "כותל";
    const allowUnpunctuatedGematria = normalized.length > 1 && (nearbyType || nearbyLength || precedingWallLabel);
    const parsed = parseNumberAt(tokens, index, allowUnpunctuatedGematria);
    if (!parsed) continue;
    const after = normalizeHebrewWord(tokens[index + 1]?.raw ?? "");
    if (isNumberCountNoun(after)) continue;
    results.push(parsed); occupiedUntil = parsed.end;
  }
  return results;
}

export function extractExplicitSegments(source: string): ExperimentSegment[] {
  const masked = maskNoise(source);
  const tokens = tokenize(masked);
  const words = tokens.map((token) => token.word);
  const cues = cuesFor(words);
  const numbers = numbersFor(tokens, words, cues);
  const total = totalLengthFor(words, numbers);
  const excludedTotals = new Set(total ? [total.number.tokenIndex] : []);
  const segments: ExperimentSegment[] = [];
  const usedCues = new Set<number>();
  for (const number of numbers) {
    if (excludedTotals.has(number.tokenIndex) || isVerticalYudTet(number, words)) continue;
    const nearby = cues.map((cue) => ({ cue, gap: cue.index < number.tokenIndex ? number.tokenIndex - cue.index - 1 : cue.index - number.tokenIndex - 1, before: cue.index < number.tokenIndex }))
      .filter(({ cue, gap }) => gap >= 0 && gap <= MAX_WORD_GAP && !usedCues.has(cue.index))
      .sort((left, right) => left.gap - right.gap);
    const preceding = nearby.filter((item) => item.before).sort((left, right) => Number(right.cue.imperative) - Number(left.cue.imperative) || left.gap - right.gap)[0];
    const following = nearby.find((item) => !item.before);
    const matched = preceding && (!following || preceding.cue.imperative || preceding.gap <= following.gap + 1) ? preceding : following ?? preceding;
    if (!matched) continue;
    const nextWord = normalizeHebrewWord(tokens[number.tokenIndex + 1]?.raw ?? "");
    if (nextWord === "כשר" || nextWord === "כשרה") continue;
    usedCues.add(matched.cue.index);
    const start = Math.min(number.start, tokens[matched.cue.index]!.start);
    const end = Math.max(number.end, tokens[matched.cue.index]!.end);
    segments.push({ kind: matched.cue.kind, value: number.value, unit: number.unit, ...(number.approx ? { approx: number.approx } : {}), start, end, sourceText: source.slice(start, end).trim() });
  }
  return segments.sort((left, right) => left.start - right.start);
}

function totalLengthFor(words: string[], numbers: ParsedNumber[]): { number: ParsedNumber; unit: MeasureUnit } | undefined {
  for (let index = 0; index < words.length; index++) {
    const current = normalizeHebrewWord(words[index]!);
    if (current === "כותל") {
      const number = numbers.find((item) => item.tokenIndex === index + 1);
      if (number) return { number, unit: number.unit === "unspecified" ? "amot" : number.unit };
    }
    if (isLengthCue(current)) {
      const number = numbers.find((item) => item.tokenIndex > index && item.tokenIndex <= index + 2);
      if (number) return { number, unit: number.unit === "unspecified" ? "amot" : number.unit };
    }
  }
  return undefined;
}

function isVerticalYudTet(number: ParsedNumber, words: string[]): boolean {
  const index = number.tokenIndex;
  const context = words.slice(Math.max(0, index - 5), Math.min(words.length, index + 5)).map(normalizeHebrewWord).join(" ");
  return number.value.n === 19 && /(?:גובה|גבוה|טפח)/.test(context);
}

export function buildTextCandidates(source: string): TextCandidate[] {
  const masked = maskNoise(source);
  const tokens = tokenize(masked);
  const words = tokens.map((token) => token.word);
  const segments = extractExplicitSegments(source);
  const initialCues = cuesFor(words);
  const numbers = numbersFor(tokens, words, initialCues);

  const locations = allMatches(LOCATION_PATTERN, source);
  const directions = allMatches(DIRECTION_PATTERN, source);
  const courtyards = allMatches(COURTYARD_PATTERN, source);
  if (directions.length > 1) {
    return directions.map((direction, index) => {
      const rangeStart = index === 0 ? 0 : direction.index!;
      const rangeEnd = directions[index + 1]?.index ?? source.length;
      const localSegments = segments.filter((segment) => segment.start >= rangeStart && segment.end <= rangeEnd);
      return {
        id: `${rangeStart}-${rangeEnd}-${index}`,
        sourceText: source.slice(rangeStart, rangeEnd).trim(), start: rangeStart, end: rangeEnd,
        segments: localSegments,
        needsManual: true,
        manualReason: "כמה כתלים או כיוונים – יש להפריד ולבדוק ידנית",
        warnings: ["הופרד לפי אזכור כיוון; בדוק שהמקטעים משויכים לכותל הנכון."],
      };
    });
  }
  const hasManualMarker = locations.length > 0 || directions.length > 1 || courtyards.length > 0;
  if (!hasManualMarker && segments.length < MIN_SEGMENTS) return [];

  const start = hasManualMarker ? Math.min(...[...locations, ...directions, ...courtyards].map((match) => match.index!)) : segments[0]?.start ?? 0;
  const end = hasManualMarker ? Math.max(...[...locations, ...directions, ...courtyards].map((match) => match.index! + match[0].length), segments.at(-1)?.end ?? 0) : segments.at(-1)?.end ?? source.length;
  const total = totalLengthFor(words, numbers);
  const warnings: string[] = [];
  if (numbers.some((number) => isVerticalYudTet(number, words))) warnings.push("י״ט בהקשר גובה/טפחים פורש כ-10 טפחים; התיאור אנכי ומחייב השלמה ידנית.");
  if (total && segments.length) {
    const compatible = segments.every((segment) => segment.unit === "unspecified" || segment.unit === total.unit);
    if (compatible) {
      const sum = segments.reduce((acc, segment) => acc + segment.value.n / segment.value.d, 0);
      const given = total.number.value.n / total.number.value.d;
      if (Math.abs(sum - given) > 0.000001) warnings.push(`נמסר אורך ${given}, הרצף שזוהה מסתכם ב-${Number(sum.toFixed(3))}`);
    } else warnings.push("יחידות מידה שונות; לא ניתן להשוות בבטחה לאורך הכולל.");
  }
  const knownUnits = new Set(segments.map((segment) => segment.unit).filter((unit) => unit !== "unspecified"));
  const mixedUnits = knownUnits.size > 1;
  if (mixedUnits) warnings.push("הרצף משלב אמות וטפחים; אין המרה אוטומטית ויש להשלים ידנית.");
  const unsupportedLength = segments.some((segment) => !Number.isSafeInteger(segment.value.n) || !Number.isSafeInteger(segment.value.d) || segment.value.n <= 0 || segment.value.d <= 0 || segment.value.d > 24 || 24 % segment.value.d !== 0);
  if (unsupportedLength) warnings.push("חלק מהשברים אינם נתמכים בדיוק במנוע הציור; יש להשלים ידנית.");
  const overLimit = segments.reduce((sum, segment) => sum + segment.value.n / segment.value.d, 0) > MAX_DRAW_LENGTH;
  if (overLimit) warnings.push(`הרצף ארוך מ-${MAX_DRAW_LENGTH} יחידות ניסוי; יש להשלים ידנית.`);
  if (directions.length > 1) warnings.push("מופיעים כמה כתלים או כיוונים; יש להפריד ולבדוק כל רצף ידנית.");
  const nonAlternating = segments.some((segment, index) => index > 0 && segments[index - 1]!.kind === segment.kind);
  if (nonAlternating) warnings.push("הרצף אינו מתחלף בין עומד לפרוץ; הציור נחסם עד לתיקון הטקסט.");
  const needsManual = hasManualMarker || segments.length < MIN_SEGMENTS || mixedUnits || unsupportedLength || overLimit || nonAlternating;
  const manualReason = locations.length ? "תיאור מיקום מורכב – יש להשלים ידנית" : directions.length > 1 ? "כמה כתלים או כיוונים – יש להפריד ידנית" : courtyards.length ? "תיאור חצר דו-ממדי – יש להשלים ידנית" : nonAlternating ? "הרצף חייב להתחלף בין עומד לפרוץ" : mixedUnits ? "יחידות המידה אינן אחידות – יש להשלים ידנית" : unsupportedLength ? "השבר אינו נתמך במנוע הציור הקיים – יש להשלים ידנית" : overLimit ? "הרצף ארוך מדי לציור בטוח – יש להשלים ידנית" : segments.length < MIN_SEGMENTS ? "נמצאו פחות משלושה מקטעים מפורשים" : undefined;
  return [{
    id: `${start}-${end}-${segments.length}`,
    sourceText: source.slice(start, end).trim() || source.trim(), start, end, segments,
    ...(total ? { totalLength: total.number.value, totalUnit: total.unit } : {}),
    needsManual, ...(manualReason ? { manualReason } : {}), warnings,
  }];
}
