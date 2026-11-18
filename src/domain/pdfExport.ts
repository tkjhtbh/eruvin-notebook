import { makeSvgFilename } from "./vectorSvg";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

export function pdfFilename(title?: string): string {
  return makeSvgFilename(title).replace(/\.svg$/i, ".pdf");
}

/** Builds a print-only document around the generated vector SVG. */
export function buildPdfPrintHtml(svg: string, title?: string): string {
  const safeTitle = escapeHtml(title?.trim() || "תרשים עירובין");
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(pdfFilename(title))}</title><style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; font-family: Arial, sans-serif; color: #222; }
    body { display: grid; place-items: center; min-height: 273mm; }
    .print-page { width: 186mm; height: 273mm; display: grid; place-items: center; overflow: hidden; }
    svg { display: block; max-width: 160mm; max-height: 160mm; }
    .screen-title { display: none; }
    @media screen { body { min-height: 100vh; background: #edf1f4; } .print-page { margin: 12mm auto; background: #fff; box-shadow: 0 4px 24px #14233122; } .screen-title { display: block; position: fixed; top: 12px; inset-inline: 12px; text-align: center; font-size: 14px; } }
    @media print { .screen-title { display: none; } }
  </style></head><body><h1 class="screen-title">${safeTitle} — בחלון ההדפסה בחרו „שמירה כ-PDF”</h1><main class="print-page">${svg}</main><script>window.addEventListener("load",()=>setTimeout(()=>{window.focus();window.print()},250));</script></body></html>`;
}
