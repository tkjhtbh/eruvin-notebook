import { useState } from "react";
import { buildDiagramTableHtml, type DiagramTableRow } from "../domain/tableExport";
import type { DiagramMode } from "../domain/vectorSvg";

export function BatchExportDialog({ rows, onClose }: { rows: DiagramTableRow[]; onClose: () => void }) {
  const [includeDetails, setIncludeDetails] = useState(true);
  const [diagramMode, setDiagramMode] = useState<DiagramMode>("cells");
  const [error, setError] = useState("");
  const exportFile = () => {
    try {
      const html = buildDiagramTableHtml(rows, includeDetails, diagramMode);
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "טבלת-ציורים.html";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "יצירת קובץ הייצוא נכשלה.");
    }
  };
  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog batch-export-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="batch-export-title">
    <div className="dialog-heading"><div><p className="eyebrow">ייצוא הספרייה</p><h2 id="batch-export-title">ייצוא {rows.length} ציורים</h2></div><button type="button" className="icon-button" aria-label="סגירת חלון ייצוא" onClick={onClose}>×</button></div>
    <label className="export-caption-option"><input type="checkbox" checked={includeDetails} onChange={(event) => setIncludeDetails(event.target.checked)} /> לכלול כותרת, מקור והסבר בטבלה</label>
    <fieldset className="export-style-options"><legend>אופן הצגת הציורים</legend><label><input type="radio" name="batch-diagram-mode" checked={diagramMode === "cells"} onChange={() => setDiagramMode("cells")} /> משבצות מלאות</label><label><input type="radio" name="batch-diagram-mode" checked={diagramMode === "lines"} onChange={() => setDiagramMode("lines")} /> קווים בלבד ומספרי אורך</label></fieldset>
    <p>הערות אישיות אינן נכללות. הקובץ נפתח ב-Word; שם אפשר לשמור אותו כמסמך Word או להדפיס ל-PDF.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={onClose}>ביטול</button><button type="button" className="primary-button" onClick={exportFile}>הורדת טבלה</button></div>
  </section></div>;
}
