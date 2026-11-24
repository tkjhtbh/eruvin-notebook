import { describe, expect, it } from "vitest";
import { buildTextCandidates, extractExplicitSegments } from "./textParser";
import { parseSequenceDescription } from "../../domain/sequenceDescription";

function compact(text: string): string[] {
  return extractExplicitSegments(text).map((segment) => `${segment.kind === "built" ? "B" : "O"}${segment.value.n / segment.value.d}${segment.approx === "minus-something" ? "−" : segment.approx === "plus-something" ? "+" : ""}`);
}

describe("text diagram experiment — explicit segment extraction", () => {
  it("parses the south-wall example once per measurement", () => {
    expect(compact(`נפרץ כותל דרום ב' אמות ואח"כ נשאר ב' אמות עומד, ואח"כ נפרץ ב' אמות, ואח"כ עומד ב' אמות, ונפרץ ב' אמות, ועומד ה' אמות`))
      .toEqual(["O2", "B2", "O2", "B2", "O2", "B5"]);
  });
  it("parses ordered wall segments from short explicit Hebrew cues", () => {
    expect(compact("ועומד י' ופרוץ ג' ועומד ב' ופרוץ ב', ועומד ו' ופרוץ ב' ועומד ב' ופרוץ ג'"))
      .toEqual(["B10", "O3", "B2", "O2", "B6", "O2", "B2", "O3"]);
  });
  it.each([
    ["כותל ט״ו, עומד ג׳, פרוץ אמה, עומד ה׳, פרוץ ו׳", ["B3", "O1", "B5", "O6"]],
    ["עומד ג׳, פרוץ אמה, עומד ה׳, פרוץ ז׳, עומד ה׳, פרוץ אמה, עומד ג׳", ["B3", "O1", "B5", "O7", "B5", "O1", "B3"]],
    ["עומד ג׳, פרוץ אמה, עומד ה׳, פרוץ ו׳, עומד ז׳", ["B3", "O1", "B5", "O6", "B7"]],
    ["מבוי רחב ל״ב, עשה פס ג׳, והרחיק ח׳, ועשה פס ד׳, והרחיק ג׳, ועשה פס ד׳", ["B3", "O8", "B4", "O3", "B4"]],
    ["מבוי רחב ל״א, עשה פס ג׳, והרחיק ז׳, ועשה פס ד׳, והרחיק ג׳, ועשה פס ד׳", ["B3", "O7", "B4", "O3", "B4"]],
    ["מבוי רחב ל״ד, עשה פס ג׳, הרחיק ז׳, עשה פס ז׳, הרחיק ג׳, עשה פס ד׳", ["B3", "O7", "B7", "O3", "B4"]],
    ["פרוץ ג׳ פ״מ, עומד ג׳ ומשהו, פרוץ ו׳ פ״מ, עומד ג׳ ומשהו, פרוץ ג׳ פ״מ", ["O3−", "B3+", "O6−", "B3+", "O3−"]],
    ["גדר ה׳ אמות והניח ד״א ועשה כותל עובי אמה", ["B5", "O4", "B1"]],
  ])("extracts supported example: %s", (input, expected) => {
    expect(compact(input)).toEqual(expected);
  });

  it("pairs a cue and a measure with intervening words", () => {
    expect(compact("נפרץ כותל דרום ב׳ אמות")).toEqual(["O2"]);
  });
  it("supports number words and prefixed Hebrew gematria", () => {
    expect(compact("והעמיד שלושה אמות, והרחיק בג׳ אמות, ונשתייר אחד עשר אמות"))
      .toEqual(["B3", "O3", "B11"]);
  });
  it("parses unpunctuated canonical Hebrew numerals in a measurement context", () => {
    const candidate = buildTextCandidates("כותל טו, עומד ג׳, פרוץ אמה, עומד ה׳, פרוץ ו׳")[0]!;
    expect(candidate.totalLength).toEqual({ n: 15, d: 1 });
    expect(compact("עומד טו, פרוץ ב׳, עומד ג׳, פרוץ ד׳")).toEqual(["B15", "O2", "B3", "O4"]);
    expect(buildTextCandidates("טוב בין זאת")).toEqual([]);
  });

  it.each([
    "פרוץ מרובה על העומד", "יש כאן ט״ז אמה עומד", "ס״ק מ״ה", "עירובין י׳ ב׳", "מ״ב סי׳ שס״ב",
    "בג׳ רוחות", "ב׳ פרצות", "יתר מי׳", "האי עומד ז׳ מתיר את פרצת ו׳", "פס י״ט כשר",
  ])("does not infer an automatic line from noise: %s", (input) => {
    expect(buildTextCandidates(input)).toEqual([]);
  });

  it.each([
    "עומד ג׳ וחצי מזה ומזה וה׳ פרוץ באמצע",
    "נשתייר ג״ט על הארץ וב״ט למעלה",
    "חצר ט״ו על ט״ו",
    "במערב ובצפון",
  ])("flags complex description for manual completion: %s", (input) => {
    const candidates = buildTextCandidates(input);
    expect(candidates.length).toBeGreaterThanOrEqual(1);
    expect(candidates.every((candidate) => candidate.needsManual)).toBe(true);
    if (input === "במערב ובצפון") expect(candidates).toHaveLength(2);
  });

  it("does not auto-draw fewer than three explicit segments", () => {
    expect(buildTextCandidates("עומד ג׳, פרוץ ה׳")).toEqual([]);
  });
  it.each([
    "עומד ג׳, בנוי ב׳, פרוץ ד׳",
    "פרוץ ג׳, נפרץ ב׳, עומד ד׳",
  ])("blocks drawing a sequence with adjacent equal types: %s", (input) => {
    const candidate = buildTextCandidates(input)[0]!;
    expect(candidate.needsManual).toBe(true);
    expect(candidate.manualReason).toContain("חייב להתחלף");
    expect(candidate.warnings).toContain("הרצף אינו מתחלף בין עומד לפרוץ; הציור נחסם עד לתיקון הטקסט.");
  });
  it("allows a sequence to start with either type as long as every segment alternates", () => {
    for (const input of ["עומד א׳, פרוץ ב׳, עומד ג׳", "פרוץ א׳, עומד ב׳, פרוץ ג׳"]) {
      expect(buildTextCandidates(input)[0]!.needsManual).toBe(false);
    }
  });
  it("does not offer an exact drawing when a parsed fraction is unsupported by the existing grid engine", () => {
    const candidates = buildTextCandidates("עומד 3.1, פרוץ 2, עומד 1");
    expect(candidates[0]!.needsManual).toBe(true);
    expect(candidates[0]!.warnings[0]).toContain("שברים אינם נתמכים");
  });
  it("does not misread the phrase מצד אחד as a one-unit run", () => {
    expect(compact("עומד מצד אחד, פרוץ ג׳, עומד ה׳")).toEqual(["O3", "B5"]);
  });
  it("filters thresholds such as less than three before pairing a nearby measure", () => {
    expect(compact("עומד פחות מ ג׳")).toEqual([]);
  });
  it("reports a total-length mismatch without adding a missing segment", () => {
    const candidates = buildTextCandidates("מבוי רחב ל״ב, עשה פס ג׳, והרחיק ח׳, ועשה פס ד׳, והרחיק ג׳, ועשה פס ד׳");
    expect(candidates[0]!.warnings).toContain("נמסר אורך 32, הרצף שזוהה מסתכם ב-22");
    expect(compact("עשה פס ג׳, והרחיק ח׳, ועשה פס ד׳, והרחיק ג׳, ועשה פס ד׳")).toEqual(["B3", "O8", "B4", "O3", "B4"]);
  });
  it("does not turn yud-tet in a height expression into a horizontal 19-unit run", () => {
    expect(buildTextCandidates("גבוהין המחיצות י״ט טפחים")[0]?.needsManual).toBe(true);
    expect(buildTextCandidates("גבוהין המחיצות י״ט טפחים")[0]?.warnings).toContain("י״ט בהקשר גובה/טפחים פורש כ-10 טפחים; התיאור אנכי ומחייב השלמה ידנית.");
    expect(compact("פס י״ט כשר")).toEqual([]);
  });
  it("leaves the existing abbreviated sequence parser unchanged", () => {
    const result = parseSequenceDescription("פרוץ חמש שש שבע שמונה");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.runs.map((run) => [run.typeId, run.length.n / run.length.d]))
      .toEqual([["open", 5], ["built", 6], ["open", 7], ["built", 8]]);
  });
});
