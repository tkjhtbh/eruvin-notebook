import { useState } from "react";
import { buildTextCandidates } from "./candidateBuilder";
import type { ExperimentSegment, TextCandidate } from "./types";
import "./styles.css";

interface Props { onClose: () => void; onDraw: (segments: ExperimentSegment[]) => void; }
const KIND_LABEL: Record<ExperimentSegment["kind"], string> = { built: "עומד", open: "פרוץ" };
const UNIT_LABEL = { amot: "אמה", tefachim: "טפחים", unspecified: "" };
function formatValue(segment: ExperimentSegment): string {
  const value = segment.value.n % segment.value.d === 0 ? String(segment.value.n / segment.value.d) : `${segment.value.n}/${segment.value.d}`;
  const approx = segment.approx === "minus-something" ? "−" : segment.approx === "plus-something" ? "+" : "";
  return `${value}${approx}${segment.unit === "unspecified" ? "" : ` ${UNIT_LABEL[segment.unit]}`}`;
}

function CandidatePreview({ candidate }: { candidate: TextCandidate }) {
  const max = Math.max(1, ...candidate.segments.map((segment) => segment.value.n / segment.value.d));
  return <div className="text-experiment-preview" aria-label="תצוגה מקדימה של הרצף">
    {candidate.segments.map((segment, index) => <span key={`${segment.start}-${index}`} className={`text-experiment-block ${segment.kind}`} style={{ flexGrow: Math.max(0.25, segment.value.n / segment.value.d / max) }} title={`${KIND_LABEL[segment.kind]} ${formatValue(segment)}`} />)}
  </div>;
}

export function TextDiagramPanel({ onClose, onDraw }: Props) {
  const [source, setSource] = useState("");
  const [candidates, setCandidates] = useState<TextCandidate[]>([]);
  const [searched, setSearched] = useState(false);
  return <div className="text-experiment-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="text-experiment-panel" role="dialog" aria-modal="true" aria-labelledby="text-experiment-title" dir="rtl">
      <header className="text-experiment-heading"><div><small>כלי מקומי ניסיוני</small><h2 id="text-experiment-title">ניסוי – ציור מתוך טקסט</h2></div><button type="button" className="text-experiment-close" aria-label="סגירת הניסוי" onClick={onClose}>×</button></header>
      <p className="text-experiment-intro">הדבק תיאור מפורש. הכלי אינו מפרש את הסוגיה ואינו מצייר עד שתלחץ על הכפתור.</p>
      <label className="text-experiment-source">טקסט לבדיקה<textarea value={source} onChange={(event) => setSource(event.target.value)} rows={8} placeholder="למשל: כותל ט״ו, עומד ג׳, פרוץ אמה, עומד ה׳, פרוץ ו׳" /></label>
      <button type="button" className="text-experiment-search" onClick={() => { setCandidates(buildTextCandidates(source)); setSearched(true); }}>מצא רצפים</button>
      {searched && !candidates.length && <p className="text-experiment-empty">לא נמצא רצף מפורש של שלושה מקטעים ומעלה. לא הושלם רצף על סמך ניחוש.</p>}
      <div className="text-experiment-candidates">{candidates.map((candidate) => <article className="text-experiment-candidate" key={candidate.id}>
        <p className="text-experiment-source-quote">{candidate.sourceText}</p>
        {candidate.segments.length > 0 && <CandidatePreview candidate={candidate} />}
        <ol className="text-experiment-segments">{candidate.segments.map((segment, index) => <li key={`${segment.start}-${index}`}><strong>{KIND_LABEL[segment.kind]}</strong> {formatValue(segment)} <small>({segment.start + 1}–{segment.end})</small></li>)}</ol>
        {candidate.totalLength && <p className="text-experiment-total">אורך כולל שנמסר: {candidate.totalLength.n / candidate.totalLength.d}{candidate.totalUnit === "amot" ? " אמות" : candidate.totalUnit === "tefachim" ? " טפחים" : ""}</p>}
        {candidate.warnings.map((warning) => <p className="text-experiment-warning" key={warning}>{warning}</p>)}
        {candidate.needsManual && <p className="text-experiment-manual" role="status">{candidate.manualReason ?? "תיאור מורכב – יש להשלים ידנית"}</p>}
        <button type="button" className="text-experiment-draw" disabled={candidate.needsManual || candidate.segments.length < 3} onClick={() => onDraw(candidate.segments)}>צייר על הלוח</button>
      </article>)}</div>
      <footer className="text-experiment-footer">הטקסט נשאר בדפדפן ואינו נשמר בטיוטה או נשלח לרשת.</footer>
    </aside>
  </div>;
}
