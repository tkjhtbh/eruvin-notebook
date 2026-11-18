import { buildVectorScene } from "../domain/vectorScene";
import { makeSvgFilename, renderVectorSceneToSvg } from "../domain/vectorSvg";
import type { CellRecord } from "../domain/model";

interface Props {
  cells: CellRecord[];
  title?: string;
  geometryId?: string;
  geometryVersion?: number;
  onStatus?: (message: string) => void;
  className?: string;
}

export function SvgExportButton({ cells, title, geometryId, geometryVersion, onStatus, className = "secondary-button" }: Props) {
  const download = () => {
    try {
      const svg = renderVectorSceneToSvg(buildVectorScene({ cells }), { cells, geometryId, geometryVersion });
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = makeSvgFilename(title);
      anchor.hidden = true;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onStatus?.("קובץ SVG נשמר");
    } catch (error) {
      onStatus?.(error instanceof Error ? error.message : "שמירת SVG נכשלה.");
    }
  };

  return <button type="button" className={className} onClick={download} disabled={cells.length === 0} title={cells.length === 0 ? "אין ציור לייצא" : "שמירת התרשים כקובץ SVG וקטורי"}>שמור SVG</button>;
}
