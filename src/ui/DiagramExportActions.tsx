import type { FreeStroke } from "../domain/freeStrokes";
import { useEffect, useMemo, useState } from "react";
import { buildVectorScene } from "../domain/vectorScene";
import { paintPngBackground, pngDimensionsForViewBox, setPng300DpiMetadata, type PngBackground } from "../domain/pngExport";
import { makeSvgFilename, renderVectorSceneToSvg, type DiagramMode, type ExportFigureSize, type SvgStyle } from "../domain/vectorSvg";
import { buildPdfPrintHtml } from "../domain/pdfExport";
import type { CanvasText, CellRecord, OverlayCell } from "../domain/model";
import { ToolbarIconButton } from "./ToolbarIconButton";
import { FeedbackButton } from "./FeedbackButton";

/** One drawing of a multi-drawing card, for "כל ציור בנפרד" (D-100). */
export interface ExportPart {
  title: string;
  source?: string;
  cells: CellRecord[];
  overlayCells?: OverlayCell[];
  annotations?: CanvasText[];
  strokes?: FreeStroke[];
  geometryId?: string;
  geometryVersion?: number;
}

interface Props {
  /** When set (two or more), the dialog offers "כל ציור בנפרד". */
  parts?: ExportPart[];
  cells: CellRecord[];
  title?: string;
  source?: string;
  geometryId?: string;
  geometryVersion?: number;
  overlayCells?: OverlayCell[];
  annotations?: CanvasText[];
  strokes?: FreeStroke[];
}

function viewBoxSize(svg: string): { width: number; height: number } {
  const value = svg.match(/\bviewBox="([^"]+)"/)?.[1];
  if (!value) throw new Error("לא ניתן לקרוא את גבולות התרשים.");
  const values = value.split(/\s+/).map(Number);
  return { width: values[2]!, height: values[3]! };
}

export function svgToPng(svg: string, background: PngBackground = "white"): Promise<Blob> {
  const { width, height } = viewBoxSize(svg);
  const physicalMm = [...svg.matchAll(/\b(?:width|height)="([\d.]+)mm"/g)].map((match) => Number(match[1]));
  const targetLongEdge = physicalMm.length ? Math.max(...physicalMm) : 150;
  const dimensions = pngDimensionsForViewBox(width, height, targetLongEdge);
  const svgUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(svgUrl);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = dimensions.width;
        canvas.height = dimensions.height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("הדפדפן לא הצליח להכין תמונת PNG.");
        paintPngBackground(context, canvas.width, canvas.height, background);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (!blob) { reject(new Error("יצירת תמונת PNG נכשלה.")); return; }
          void blob.arrayBuffer().then((buffer) => {
            const png = setPng300DpiMetadata(new Uint8Array(buffer));
            const pngBuffer = new ArrayBuffer(png.byteLength);
            new Uint8Array(pngBuffer).set(png);
            resolve(new Blob([pngBuffer], { type: "image/png" }));
          }, reject).catch(reject);
        }, "image/png");
      } catch (error) { reject(error); }
    };
    image.onerror = () => { URL.revokeObjectURL(svgUrl); reject(new Error("התרשים לא נטען לצורך יצירת PNG.")); };
    image.src = svgUrl;
  });
}

function downloadPng(blob: Blob, title?: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = makeSvgFilename(title).replace(/\.svg$/i, ".png");
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ExportDialog({ cells, title, source, geometryId, geometryVersion, overlayCells = [], annotations = [], strokes = [], parts = [], onClose }: Props & { onClose: () => void }) {
  const canSplit = parts.length >= 2;
  const [separately, setSeparately] = useState(false);
  const [style, setStyle] = useState<SvgStyle>("monochrome");
  const [diagramMode, setDiagramMode] = useState<DiagramMode>("cells");
  const [figureSize, setFigureSize] = useState<ExportFigureSize>("inline");
  const [showDimensions, setShowDimensions] = useState(true);
  const [includeCaption, setIncludeCaption] = useState(false);
  const [pngBackground, setPngBackground] = useState<PngBackground>("white");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [includeStrokes, setIncludeStrokes] = useState(true);
  const exportedStrokes = includeStrokes ? strokes : [];
  const scene = useMemo(() => buildVectorScene({ cells }, { overlayCells, annotations, strokes: exportedStrokes }), [cells, overlayCells, annotations, exportedStrokes]);
  const svg = useMemo(() => renderVectorSceneToSvg(scene, {
    cells, overlayCells, annotations, style, diagramMode, figureSize, showDimensions, geometryId, geometryVersion,
    ...(includeCaption ? { caption: { title, source } } : {}),
  }), [scene, cells, overlayCells, annotations, style, diagramMode, figureSize, showDimensions, geometryId, geometryVersion, includeCaption, title, source]);
  const partSvgs = useMemo(() => !separately ? [] : parts.map((part) => ({
    title: part.title,
    svg: renderVectorSceneToSvg(buildVectorScene({ cells: part.cells }, { overlayCells: part.overlayCells ?? [], annotations: part.annotations ?? [] }), {
      cells: part.cells, overlayCells: part.overlayCells ?? [], annotations: part.annotations ?? [], style, diagramMode, figureSize, showDimensions,
      geometryId: part.geometryId, geometryVersion: part.geometryVersion,
      ...(includeCaption ? { caption: { title: part.title, source: part.source ?? source } } : {}),
    }),
  })), [separately, parts, style, diagramMode, figureSize, showDimensions, includeCaption, source]);
  // Everything that is exported: the whole drawing, or each drawing of a multi-drawing card.
  const outputs = useMemo(() => separately && partSvgs.length ? partSvgs : [{ title: title ?? "", svg }], [separately, partSvgs, title, svg]);
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);

  useEffect(() => {
    const urls = outputs.map((output) => URL.createObjectURL(new Blob([output.svg], { type: "image/svg+xml;charset=utf-8" })));
    setPreviewUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [outputs]);

  const copyToWord = async () => {
    setBusy(true);
    setStatus("מכין תמונה להדבקה…");
    try {
      const png = await svgToPng(svg, "white");
      try {
        if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("הלוח אינו זמין בדפדפן הזה.");
        await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
        setStatus("התרשים הועתק. אפשר להדביק אותו במסמך Word.");
      } catch {
        downloadPng(png, title);
        setStatus("הדפדפן חסם העתקה ללוח; הורדתי את התמונה כקובץ PNG. אפשר להוסיף אותה ב-Word דרך הוספה > תמונות.");
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "הכנת התמונה נכשלה.");
    } finally { setBusy(false); }
  };

  const savePng = async () => {
    setBusy(true);
    setStatus("מכין קובץ PNG…");
    try {
      for (const output of outputs) downloadPng(await svgToPng(output.svg, pngBackground), output.title);
      setStatus(`${outputs.length > 1 ? `${outputs.length} קובצי PNG הורדו` : "קובץ PNG הורד"} עם ${pngBackground === "white" ? "רקע לבן" : "רקע שקוף"}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "שמירת PNG נכשלה.");
    } finally { setBusy(false); }
  };

  const saveSvg = () => {
    for (const output of outputs) {
      const url = URL.createObjectURL(new Blob([output.svg], { type: "image/svg+xml;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = makeSvgFilename(output.title);
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };

  const copySvg = async () => {
    setBusy(true);
    setStatus("מעתיק תרשים וקטורי…");
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") throw new Error("לוח הדפדפן אינו תומך בהעתקת SVG.");
      const vector = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      await navigator.clipboard.write([new ClipboardItem({ "image/svg+xml": vector })]);
      setStatus("התרשים הועתק כ-SVG וקטורי. ההדבקה כצורות ניתנות לעריכה תלויה בתמיכת היישום המקבל.");
    } catch {
      saveSvg();
      setStatus("הדפדפן לא אפשר העתקת SVG ללוח; הורדתי את התרשים כקובץ SVG וקטורי.");
    } finally { setBusy(false); }
  };

  const savePdf = () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setStatus("הדפדפן חסם את חלון ההדפסה. אפשר לאפשר חלונות קופצים לאתר המקומי ולנסות שוב.");
      return;
    }
    try {
      printWindow.document.open();
      printWindow.document.write(buildPdfPrintHtml(outputs.map((output) => output.svg), title));
      printWindow.document.close();
      setStatus("נפתח חלון הדפסה עם התרשים. כדי לשמור קובץ, בחרו „שמירה כ-PDF”.");
    } catch {
      printWindow.close();
      setStatus("פתיחת חלון ה-PDF נכשלה. נסו שוב מתוך לחיצה על הכפתור.");
    }
  };

  return <div className="modal-overlay" role="presentation"><section className="explanation-dialog diagram-export-dialog" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="diagram-export-title">
    <div className="dialog-heading"><div><p className="eyebrow">ייצוא תרשים</p><h2 id="diagram-export-title">{title || "ציור מהלוח"}</h2></div><div className="dialog-heading-actions"><FeedbackButton variant="dialog" label="הערה על חלון הייצוא" context={{ location: "חלון ייצוא של ציור", targetId: geometryId, targetLabel: title || "ציור מהלוח", details: `סגנון: ${style === "monochrome" ? "שחור־לבן" : "צבעוני"}; תצוגה: ${diagramMode === "cells" ? "משבצות" : "קווים"}; מספרים: ${showDimensions ? "מוצגים" : "מוסתרים"}; כותרת ומקור: ${includeCaption ? "כלולים" : "לא כלולים"}` }} /><button type="button" className="icon-button" aria-label="סגור חלון ייצוא" onClick={onClose}>×</button></div></div>
    <div className={`diagram-export-preview ${pngBackground === "transparent" ? "transparent-preview" : ""} ${previewUrls.length > 1 ? "multi-preview" : ""}`}>{previewUrls.map((url, index) => <img key={url} src={url} alt={previewUrls.length > 1 ? `תצוגה מקדימה: ${outputs[index]?.title ?? ""}` : "תצוגה מקדימה של התרשים לייצוא"} />)}</div>
    <div className="export-options-grid">
      <div className="export-options-column">
        {canSplit && <fieldset className="export-style-options"><legend>כרטיס מרובה ציורים</legend>
          <label><input type="radio" name="export-split" checked={!separately} onChange={() => setSeparately(false)} /> כל הציורים יחד, כמו בלוח</label>
          <label><input type="radio" name="export-split" checked={separately} onChange={() => setSeparately(true)} /> כל ציור בנפרד ({parts.length} קבצים)</label>
        </fieldset>}
        <fieldset className="export-style-options"><legend>סגנון התרשים</legend>
          <label><input type="radio" name="export-style" checked={style === "monochrome"} onChange={() => setStyle("monochrome")} /> שחור־לבן לדפוס</label>
          <label><input type="radio" name="export-style" checked={style === "color"} onChange={() => setStyle("color")} /> צבעוני ללימוד</label>
        </fieldset>
        <fieldset className="export-style-options"><legend>אופן הצגת הציור</legend>
          <label><input type="radio" name="diagram-mode" checked={diagramMode === "cells"} onChange={() => setDiagramMode("cells")} /> משבצות מלאות</label>
          <label><input type="radio" name="diagram-mode" checked={diagramMode === "lines"} onChange={() => setDiagramMode("lines")} /> קווים בלבד ומספרי אורך</label>
        </fieldset>
        <fieldset className="export-style-options"><legend>גודל טבעי לשמירה/הדבקה</legend>
          <label><input type="radio" name="figure-size" checked={figureSize === "inline"} onChange={() => setFigureSize("inline")} /> בתוך טקסט (עד 48 מ״מ)</label>
          <label><input type="radio" name="figure-size" checked={figureSize === "column"} onChange={() => setFigureSize("column")} /> רוחב עמודה (עד 90 מ״מ)</label>
          <label><input type="radio" name="figure-size" checked={figureSize === "page"} onChange={() => setFigureSize("page")} /> גדול (עד 160 מ״מ)</label>
        </fieldset>
      </div>
      <div className="export-options-column">
        <fieldset className="export-style-options"><legend>תוכן התרשים</legend>
          <label><input type="checkbox" checked={showDimensions} onChange={(event) => setShowDimensions(event.target.checked)} /> להציג מספרי אורך מחוץ לקווים</label>
          <label><input type="checkbox" checked={includeCaption} onChange={(event) => setIncludeCaption(event.target.checked)} /> לכלול שם ומקור מתחת לתרשים</label>
          {strokes.length > 0 && <label><input type="checkbox" checked={includeStrokes} onChange={(event) => setIncludeStrokes(event.target.checked)} /> לכלול ציור חופשי</label>}
        </fieldset>
        <fieldset className="export-style-options"><legend>רקע לקובץ PNG</legend>
          <label><input type="radio" name="export-background" checked={pngBackground === "white"} onChange={() => setPngBackground("white")} /> לבן (מומלץ ל-Word ולהדפסה)</label>
          <label><input type="radio" name="export-background" checked={pngBackground === "transparent"} onChange={() => setPngBackground("transparent")} /> שקוף</label>
        </fieldset>
      </div>
    </div>
    <p className="diagram-export-note">SVG נשאר חד בשינוי גודל ומתאים ליישומים שתומכים בגרפיקה וקטורית. PNG מוכן באיכות 300 DPI לפי הגודל הטבעי שנבחר. להפקת PDF לחצו „ייצוא PDF”, ובחלון ההדפסה בחרו „שמירה כ-PDF”. „העתק ל-Word” מעתיק PNG; „העתק SVG” מעתיק את הגרסה הווקטורית.</p>
    {status && <p className="diagram-export-status" role="status" aria-live="polite">{status}</p>}
    <div className="dialog-actions"><button type="button" className="secondary-button" onClick={() => void copySvg()} disabled={busy || outputs.length > 1} title={outputs.length > 1 ? "העתקה ללוח אפשרית לציור אחד בכל פעם" : undefined}>{busy ? "מכין…" : "העתק SVG"}</button><button type="button" className="secondary-button" onClick={saveSvg} disabled={busy}>שמור SVG</button><button type="button" className="secondary-button" onClick={() => void savePng()} disabled={busy}>{busy ? "מכין…" : "שמור PNG"}</button><button type="button" className="primary-button" onClick={savePdf} disabled={busy}>ייצוא PDF</button><button type="button" className="secondary-button" onClick={onClose} disabled={busy}>סגור</button><button type="button" className="secondary-button" onClick={() => void copyToWord()} disabled={busy || outputs.length > 1} title={outputs.length > 1 ? "העתקה ללוח אפשרית לציור אחד בכל פעם" : undefined}>{busy ? "מכין…" : "העתק ל-Word"}</button></div>
  </section></div>;
}

export function DiagramExportActions(props: Props) {
  const [open, setOpen] = useState(false);
  const hasDiagram = props.cells.length > 0 || Boolean(props.overlayCells?.length || props.annotations?.length);
  return <>
    <ToolbarIconButton icon="export" label="ייצוא ציור" onClick={() => setOpen(true)} disabled={!hasDiagram} />
    {open && <ExportDialog {...props} onClose={() => setOpen(false)} />}
  </>;
}
