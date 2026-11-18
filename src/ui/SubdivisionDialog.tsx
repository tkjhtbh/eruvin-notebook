import { useState, type FormEvent } from "react";
import type { BuiltPosition, SplitAxis } from "../domain/subdivision";

interface Props {
  cellX: number;
  cellY: number;
  onClose: () => void;
  onApply: (parts: number, builtParts: number, axis: SplitAxis, position: BuiltPosition) => void;
}

const PART_OPTIONS = [2, 3, 4, 6, 8, 12, 24];

export function SubdivisionDialog({ cellX, cellY, onClose, onApply }: Props) {
  const [parts, setParts] = useState(2);
  const [builtParts, setBuiltParts] = useState(1);
  const [axis, setAxis] = useState<SplitAxis>("vertical");
  const [position, setPosition] = useState<BuiltPosition>("start");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onApply(parts, builtParts, axis, position);
  };

  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog subdivision-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="subdivision-dialog-title">
    <div className="dialog-heading"><div><p className="eyebrow">משבצת ({cellX}, {cellY})</p><h2 id="subdivision-dialog-title">חלוקת משבצת</h2></div><button type="button" className="icon-button" aria-label="סגירה" onClick={onClose}>×</button></div>
    <p>בחר כמה חלקים שווים יהיו בנויים. שאר החלקים יהיו פרוצים. הפעולה אינה משנה משבצות אחרות.</p>
    <form onSubmit={submit}>
      <div className="form-grid">
        <label>מספר חלקים<select value={parts} onChange={(event) => { const next = Number(event.target.value); setParts(next); setBuiltParts((current) => Math.min(current, next - 1)); }}>{PART_OPTIONS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <label>חלקים בנויים<select value={builtParts} onChange={(event) => setBuiltParts(Number(event.target.value))}>{Array.from({ length: parts - 1 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      </div>
      <fieldset className="subdivision-options"><legend>כיוון הרצועות</legend><label><input type="radio" name="split-axis" checked={axis === "vertical"} onChange={() => setAxis("vertical")} /> זו לצד זו</label><label><input type="radio" name="split-axis" checked={axis === "horizontal"} onChange={() => setAxis("horizontal")} /> זו מעל זו</label></fieldset>
      <fieldset className="subdivision-options"><legend>מיקום החלקים הבנויים</legend><label><input type="radio" name="built-position" checked={position === "start"} onChange={() => setPosition("start")} /> בתחילת החלוקה</label><label><input type="radio" name="built-position" checked={position === "end"} onChange={() => setPosition("end")} /> בסוף החלוקה</label></fieldset>
      <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>ביטול</button><button type="submit" className="primary-button">החל חלוקה</button></div>
    </form>
  </section></div>;
}
