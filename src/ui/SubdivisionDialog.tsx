import { useState } from "react";
import type { BuiltPosition, SplitAxis } from "../domain/subdivision";

interface Props {
  cellX: number;
  cellY: number;
  onClose: () => void;
  onApply: (parts: number, builtParts: number, axis: SplitAxis, position: BuiltPosition) => void;
}

const SCALE = 24;

function gcd(a: number, b: number): number { return b ? gcd(b, a % b) : a; }

export function SubdivisionDialog({ cellX, cellY, onClose, onApply }: Props) {
  const [builtParts, setBuiltParts] = useState(12);
  const builtRatio = builtParts / SCALE;
  const divisor = gcd(SCALE, builtParts);
  const submit = () => onApply(SCALE, builtParts, "horizontal", "start");

  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog subdivision-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="subdivision-dialog-title">
    <div className="dialog-heading"><div><p className="eyebrow">משבצת ({cellX}, {cellY})</p><h2 id="subdivision-dialog-title">כמה מהמשבצת בנוי?</h2></div><button type="button" className="icon-button" aria-label="סגירה" onClick={onClose}>×</button></div>
    <div className="fraction-picker">
      <div className="fraction-preview" aria-label={`${builtParts} מתוך 24 חלקים בנויים, היתר פרוץ`}>
        <div className="fraction-preview-built" style={{ height: `${builtRatio * 100}%` }} />
        <div className="fraction-preview-open" style={{ height: `${(1 - builtRatio) * 100}%` }} />
      </div>
      <div className="fraction-slider-area">
        <output className="fraction-value" htmlFor="built-fraction-slider">{builtParts / divisor}/{SCALE / divisor} בנוי · {(SCALE - builtParts) / divisor}/{SCALE / divisor} פרוץ</output>
        <input id="built-fraction-slider" className="fraction-slider" type="range" min={1} max={SCALE - 1} step={1} value={builtParts} onChange={(event) => setBuiltParts(Number(event.target.value))} aria-label="יחס בנוי לפרוץ" aria-valuetext={`${builtParts} מתוך ${SCALE} בנוי`} />
        <div className="fraction-scale-labels"><span>הכול פרוץ</span><span>הכול בנוי</span></div>
      </div>
    </div>
    <p className="fraction-hint">גרור את הסמן למעלה או למטה. החלק העליון יהיה בנוי, והחלק התחתון פרוץ.</p>
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>ביטול</button><button type="button" className="primary-button" onClick={submit}>החל חלוקה</button></div>
  </section></div>;
}
