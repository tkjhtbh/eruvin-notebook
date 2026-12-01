import { useMemo, useState } from "react";
import { parseSequenceDescription, type DescribedRun } from "../domain/sequenceDescription";
import { buildSequenceCells } from "../domain/sequenceGeometry";
import { buildCourtyardCells } from "../domain/sequenceCourtyard";
import type { CellRecord } from "../domain/model";

type Mode = "line" | "courtyard";
interface Props { onChange: (cells: CellRecord[]) => void; onFinish: () => void; onOpenTextExperiment?: () => void; }

function parseDimension(value: string): number | undefined {
  const n = Number(value);
  return /^\d+$/.test(value.trim()) && Number.isSafeInteger(n) && n >= 2 ? n : undefined;
}
function formatAmount(n: number, d: number): string {
  return n % d === 0 ? String(n / d) : String(Number((n / d).toFixed(3)));
}

export function SequenceComposer({ onChange, onFinish, onOpenTextExperiment }: Props) {
  const [mode, setMode] = useState<Mode>("line");
  const [length, setLength] = useState("25");
  const [width, setWidth] = useState("25");
  const [height, setHeight] = useState("25");
  const [line, setLine] = useState("");
  const [sides, setSides] = useState({ north: "", east: "", south: "", west: "" });
  const [error, setError] = useState("");
  const parsedLine = useMemo(() => parseSequenceDescription(line), [line]);

  const updateLine = (text: string, limitText: string) => {
    setLine(text);
    if (!text.trim()) { setError(""); onChange([]); return; }
    const parsed = parseSequenceDescription(text);
    const limit = Number(limitText);
    if (!parsed.ok) { setError(parsed.error); return; }
    if (!Number.isSafeInteger(limit) || limit < 1) { setError("הזן אורך כולל בקוביות."); return; }
    if (parsed.total.n > limit * parsed.total.d) { setError("הרצף ארוך מהאורך הכולל שהוגדר."); return; }
    setError("");
    onChange(buildSequenceCells(parsed.runs, "horizontal", { x: 0, y: 0 }));
  };

  const updateSide = (side: keyof typeof sides, text: string, nextSides = { ...sides, [side]: text }, wText = width, hText = height) => {
    setSides(nextSides);
    const w = parseDimension(wText); const h = parseDimension(hText);
    if (!w || !h) { setError("מידות החצר צריכות להיות לפחות 2 קוביות שלמות."); return; }
    const parsed = Object.fromEntries(Object.entries(nextSides).map(([key, value]) => [key, value.trim() ? parseSequenceDescription(value) : { ok: true, runs: [], total: { n: 0, d: 1 } }])) as Record<keyof typeof sides, ReturnType<typeof parseSequenceDescription>>;
    const bad = Object.values(parsed).find((result) => !result.ok);
    if (bad && !Object.values(nextSides).every((value) => !value.trim())) { setError(bad.ok ? "" : bad.error); return; }
    try {
      const runs = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, value.ok ? value.runs : []])) as Record<keyof typeof sides, DescribedRun[]>;
      const cells = buildCourtyardCells({ ...runs, width: w, height: h, origin: { x: 0, y: 0 } });
      setError(""); onChange(cells);
    } catch (e) { setError(e instanceof Error ? e.message : "אי אפשר ליצור את החצר מהקלט הנוכחי."); }
  };

  const setModeAndRefresh = (next: Mode) => {
    setMode(next); setError("");
    if (next === "line") updateLine(line, length);
    else updateSide("north", sides.north, sides, width, height);
  };
  const dimensionsChanged = (nextWidth: string, nextHeight: string) => {
    setWidth(nextWidth); setHeight(nextHeight);
    updateSide("north", sides.north, sides, nextWidth, nextHeight);
  };

  return <section className="sequence-composer" dir="rtl" aria-label="ציור לפי תיאור" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFinish(); }}>
    <div className="sequence-composer-heading"><strong>ציור לפי תיאור</strong><div className="sequence-mode" role="group" aria-label="סוג הציור">
      <button type="button" aria-pressed={mode === "line"} className={mode === "line" ? "active" : ""} onClick={() => setModeAndRefresh("line")}>רוח אחת</button>
      <button type="button" aria-pressed={mode === "courtyard"} className={mode === "courtyard" ? "active" : ""} onClick={() => setModeAndRefresh("courtyard")}>חצר</button>
    </div>{onOpenTextExperiment && <button type="button" className="sequence-text-action" onClick={onOpenTextExperiment}>ציור מתוך טקסט</button>}</div>
    {mode === "line" ? <div className="sequence-line-fields">
      <label>אורך כולל<input type="number" min="1" step="1" value={length} onChange={(e) => { setLength(e.target.value); updateLine(line, e.target.value); }} aria-label="אורך כולל בקוביות" /><span>קוביות</span></label>
      <label className="sequence-main-input">רצף<input value={line} onChange={(e) => updateLine(e.target.value, length)} placeholder="עומד 5, פרוץ 3, עומד 2" aria-label="רצף לבנייה" /></label>
    </div> : <>
      <div className="sequence-dimensions"><label>רוחב<input type="number" min="2" step="1" value={width} onChange={(e) => dimensionsChanged(e.target.value, height)} /></label><label>גובה<input type="number" min="2" step="1" value={height} onChange={(e) => dimensionsChanged(width, e.target.value)} /></label><span>קוביות לכל מידה</span></div>
      <div className="sequence-side-fields">{([ ["north", "צפון"], ["east", "מזרח"], ["south", "דרום"], ["west", "מערב"] ] as const).map(([side, label]) => <label key={side}>{label}<input value={sides[side]} onChange={(e) => updateSide(side, e.target.value)} placeholder="עומד 5, פרוץ 3" /></label>)}</div>
    </>}
    <p className={error ? "sequence-composer-error" : "sequence-composer-hint"} aria-live="polite">{error || (mode === "line" ? parsedLine.ok && line.trim() ? `הציור מתעדכן מיד · ${formatAmount(parsedLine.total.n, parsedLine.total.d)} מתוך ${length} קוביות` : "הקלד תיאור; הציור יופיע מיד על הלוח." : "הקלד כל רוח; פינות זהות משותפות בין הרוחות.")}</p>
  </section>;
}
