import { describe, expect, it } from "vitest";
import { buildPdfPrintHtml, pdfFilename } from "./pdfExport";

describe("PDF print export", () => {
  it("wraps the generated SVG in one centered A4 print page", () => {
    const html = buildPdfPrintHtml("<svg viewBox=\"0 0 2 1\"><path d=\"M0 0h2\"/></svg>", "תרשים לדוגמה");
    expect(html).toContain("@page { size: A4 portrait; margin: 12mm;");
    expect(html).toContain(".print-page { width: 186mm; height: 273mm;");
    expect(html).toContain("<svg viewBox=\"0 0 2 1\">");
    expect(html).toContain("window.print()");
    expect(html).toContain("שמירה כ-PDF");
  });

  it("sanitizes the suggested PDF filename and escapes the page title", () => {
    const html = buildPdfPrintHtml("<svg/>", "א < ב");
    expect(pdfFilename("א/ב")).toBe("א-ב.pdf");
    expect(html).toContain("א &lt; ב");
    expect(html).toContain("א-ב.pdf");
  });
});
