export interface DiagramTableRow {
  title: string;
  source: string;
  explanation: string;
  svg: string;
  outlineSvg?: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

/** Builds a standalone, Word-readable HTML document with vector diagrams in a table. */
export function buildDiagramTableHtml(rows: DiagramTableRow[], includeDetails: boolean, diagramMode: "cells" | "lines" = "cells"): string {
  if (rows.length === 0) throw new Error("לא נבחרו ציורים לייצוא.");
  const body = rows.map((row) => {
    const svg = (diagramMode === "lines" ? row.outlineSvg ?? row.svg : row.svg).replace(/^\s*<\?xml[^>]*\?>\s*/i, "");
    const details = includeDetails
      ? `<td dir="rtl"><h2>${escapeHtml(row.title || "ציור ללא שם")}</h2><p><strong>מקור:</strong> ${escapeHtml(row.source || "לא צוין")}</p><p><strong>הסבר:</strong> ${escapeHtml(row.explanation || "לא צוין")}</p></td>`
      : "";
    return `<tr><td class="diagram-cell">${svg}</td>${details}</tr>`;
  }).join("");
  const columns = includeDetails ? "<colgroup><col style=\"width:50%\"><col style=\"width:50%\"></colgroup>" : "";
  const header = includeDetails ? "<thead><tr><th>ציור</th><th>מקור והסבר</th></tr></thead>" : "";
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>טבלת ציורים — מחברת עירובין</title><style>body{font-family:Arial,sans-serif;margin:20mm;color:#222}h1{font-size:20pt}table{width:100%;border-collapse:collapse;direction:rtl}th,td{border:1px solid #777;padding:10px;vertical-align:middle;text-align:right}th{background:#eee}.diagram-cell{text-align:center}.diagram-cell svg{max-width:100%;height:auto;max-height:100mm}h2{font-size:14pt;margin:0 0 8px}p{white-space:pre-wrap;line-height:1.5;margin:6px 0}tr{page-break-inside:avoid}thead{display:table-header-group}</style></head><body><h1>טבלת ציורים</h1><table>${columns}${header}<tbody>${body}</tbody></table></body></html>`;
}
