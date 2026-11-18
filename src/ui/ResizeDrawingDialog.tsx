import { useState, type FormEvent } from "react";

interface Props {
  currentWidth: number;
  currentHeight: number;
  onClose: () => void;
  onResize: (width: number, height: number) => void;
}

export function ResizeDrawingDialog({ currentWidth, currentHeight, onClose, onResize }: Props) {
  const [width, setWidth] = useState(String(currentWidth));
  const [height, setHeight] = useState(String(currentHeight));
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextWidth = Number(width);
    const nextHeight = Number(height);
    if (!Number.isSafeInteger(nextWidth) || !Number.isSafeInteger(nextHeight) || nextWidth < 1 || nextHeight < 1 || nextWidth * nextHeight > 100_000) {
      setError("יש להזין רוחב וגובה שלמים וחיוביים, עד 100,000 משבצות בסך הכול.");
      return;
    }
    onResize(nextWidth, nextHeight);
  };

  return <div className="modal-overlay" role="presentation">
    <section className="explanation-dialog resize-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="resize-dialog-title">
      <div className="dialog-heading"><div><p className="eyebrow">התאמת הציור</p><h2 id="resize-dialog-title">שינוי גודל הציור</h2></div><button type="button" className="icon-button" aria-label="סגירה" onClick={onClose}>×</button></div>
      <p>הציור הנוכחי הוא {currentWidth}×{currentHeight} משבצות. הגדלה משכפלת משבצות; הקטנה עלולה לפשט קווים דקים. אפשר לבטל את השינוי אחר כך.</p>
      <form onSubmit={submit}>
        <div className="form-grid">
          <label>רוחב במשבצות<input type="number" min="1" max="100000" value={width} onChange={(event) => setWidth(event.target.value)} required /></label>
          <label>גובה במשבצות<input type="number" min="1" max="100000" value={height} onChange={(event) => setHeight(event.target.value)} required /></label>
        </div>
        {error && <p role="alert" className="form-error">{error}</p>}
        <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>ביטול</button><button type="submit" className="primary-button">החל שינוי</button></div>
      </form>
    </section>
  </div>;
}
