import { useMemo, useState } from "react";
import type { DiagramTableRow } from "../domain/tableExport";
import type { DiagramMode } from "../domain/vectorSvg";
import { FeedbackButton } from "./FeedbackButton";

/** `buildRows(separately)`: with `separately`, a multi-drawing card gives one row per drawing (D-100). */
export function BatchExportDialog({ buildRows, hasMulti = false, onClose }: { buildRows: (separately: boolean) => DiagramTableRow[]; hasMulti?: boolean; onClose: () => void }) {
  const [separately, setSeparately] = useState(false);
  const rows = useMemo(() => buildRows(separately), [buildRows, separately]);
  const [includeDetails, setIncludeDetails] = useState(true);
  const [diagramMode, setDiagramMode] = useState<DiagramMode>("cells");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const exportFile = async () => {
    setBusy(true);
    try {
      const { createDiagramTableDocx } = await import("./docxExport");
      const blob = await createDiagramTableDocx(rows, includeDetails, diagramMode);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "טבלת-ציורים.docx";
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "יצירת קובץ הייצוא נכשלה.");
    } finally { setBusy(false); }
  };
  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog batch-export-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="batch-export-title">
    <div className="dialog-heading"><div><p className="eyebrow">ייצוא הספריה</p><h2 id="batch-export-title">ייצוא {rows.length} ציורים</h2></div><div className="dialog-heading-actions"><FeedbackButton variant="dialog" label="הערה על ייצוא נבחרים" context={{ location: "חלון ייצוא הספריה", targetLabel: `${rows.length} ציורים נבחרו`, details: `פרטים בטבלה: ${includeDetails ? "כלולים" : "לא כלולים"}; תצוגה: ${diagramMode === "cells" ? "משבצות" : "קווים בלבד"}` }} /><button type="button" className="icon-button" aria-label="סגירת חלון ייצוא" onClick={onClose}>×</button></div></div>
    {hasMulti && <fieldset className="export-style-options"><legend>כרטיס מרובה ציורים</legend><label><input type="radio" name="batch-multi" checked={!separately} onChange={() => setSeparately(false)} /> כל הציורים יחד, כמו בלוח (ההסבר כולל את הסברי הציורים)</label><label><input type="radio" name="batch-multi" checked={separately} onChange={() => setSeparately(true)} /> כל ציור בנפרד, בשורה משלו</label></fieldset>}
    <label className="export-caption-option"><input type="checkbox" checked={includeDetails} onChange={(event) => setIncludeDetails(event.target.checked)} /> לכלול כותרת, מקור והסבר בטבלה</label>
    <fieldset className="export-style-options"><legend>אופן הצגת הציורים</legend><label><input type="radio" name="batch-diagram-mode" checked={diagramMode === "cells"} onChange={() => setDiagramMode("cells")} /> משבצות מלאות</label><label><input type="radio" name="batch-diagram-mode" checked={diagramMode === "lines"} onChange={() => setDiagramMode("lines")} /> קווים בלבד ומספרי אורך</label></fieldset>
    <p>ייווצר מסמך Word אמיתי עם עמודות נפרדות לציור, למקור ולהסבר. הערות אישיות אינן נכללות.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>ביטול</button><button type="button" className="primary-button" disabled={busy} onClick={() => void exportFile()}>{busy ? "מכין מסמך…" : "הורדת מסמך Word"}</button></div>
  </section></div>;
}
