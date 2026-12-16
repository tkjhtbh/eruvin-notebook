/** The file is read in the background after the click; revoking too early cancels the download of a large file. */
const REVOKE_DELAY_MS = 60_000;

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

const PRINT_FRAME_ID = "eruvin-print-frame";

/**
 * Prints a document that calls print() on load, from a hidden frame. Otzaria
 * blocks window.open, so a separate print window never opens there (D-150).
 * The frame stays until the next print: removing it while the print window is
 * open would cancel the printing.
 */
export function printHtmlInFrame(html: string): void {
  document.getElementById(PRINT_FRAME_ID)?.remove();
  const frame = document.createElement("iframe");
  frame.id = PRINT_FRAME_ID;
  frame.title = "הדפסת התרשים";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // Off screen and not display:none — a frame that is not laid out prints an empty page.
  frame.style.cssText = "position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;";
  frame.srcdoc = html;
  document.body.append(frame);
}
