import { useMemo, useState } from "react";
import { CELL_TYPES } from "../domain/cellTypes";
import { parseSequenceDescription, type DescribedRun } from "../domain/sequenceDescription";

interface Props {
  onClose: () => void;
  onApply: (runs: DescribedRun[], axis: "horizontal" | "vertical") => void;
}

function formatLength(n: number, d: number): string {
  if (n % d === 0) return String(n / d);
  const whole = Math.floor(n / d);
  return whole ? whole + " " + (n % d) + "/" + d : n + "/" + d;
}

export function SequenceDrawingDialog({ onClose, onApply }: Props) {
  const [description, setDescription] = useState("עומד 5, פרוץ 3, עומד 2, פרוץ 4");
  const [axis, setAxis] = useState<"horizontal" | "vertical">("horizontal");
  const parsed = useMemo(() => parseSequenceDescription(description), [description]);
  const typeLabels = new Map(CELL_TYPES.map((type) => [type.id, type.label]));

  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog sequence-drawing-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="sequence-drawing-title">
    <div className="dialog-heading"><div><p className="eyebrow">יצירה מתוך טקסט</p><h2 id="sequence-drawing-title">תאר רצף לציור</h2></div><button type="button" className="icon-button" aria-label="סגירה" onClick={onClose}>×</button></div>
    <p className="sequence-help">כתוב סוג ואורך, למשל: עומד 5, פרוץ 3, עומד 2. אפשר גם לכתוב „בנוי”, מספרים במילים, זין, או חצי.</p>
    <label className="sequence-description-label">תיאור הרצף<textarea autoFocus rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="עומד שבע וחצי, פרוץ שלוש, עומד זין" /></label>
    <label className="sequence-axis-label">כיוון הקו<select value={axis} onChange={(event) => setAxis(event.target.value as typeof axis)}><option value="horizontal">אופקי, מתחיל מימין</option><option value="vertical">אנכי, מתחיל מלמעלה</option></select></label>
    {parsed.ok ? <section className="sequence-preview" aria-label="תצוגה מקדימה של הפענוח">
      <div className={"sequence-preview-track " + (axis === "vertical" ? "sequence-preview-track-vertical" : "")} dir="rtl">{parsed.runs.map((run, index) => <div key={index} className={"sequence-preview-segment sequence-preview-" + run.typeId} style={{ flexGrow: run.length.n / run.length.d }}><strong>{typeLabels.get(run.typeId)}</strong><span>{formatLength(run.length.n, run.length.d)}</span></div>)}</div>
      <p>אורך כולל: {formatLength(parsed.total.n, parsed.total.d)} קוביות · {parsed.runs.length} מקטעים</p>
    </section> : <p className="form-error sequence-parse-error" role="alert">{parsed.error}</p>}
    <p className="sequence-placement-note">הציור יתווסף לשטח פנוי בלוח, וניתן יהיה לבטל אותו בפעולת ביטול אחת. חצי משבצת יישמר במדויק.</p>
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>ביטול</button><button type="button" className="primary-button" disabled={!parsed.ok} onClick={() => { if (parsed.ok) onApply(parsed.runs, axis); }}>הוסף ציור ללוח</button></div>
  </section></div>;
}
