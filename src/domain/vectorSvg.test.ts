import { describe, expect, it } from "vitest";
import { fullCell, type CellRecord, type Fraction, type SubCellRegion } from "./model";
import { buildVectorScene } from "./vectorScene";
import { makeSvgFilename, renderVectorSceneToSvg, type SvgExportOptions } from "./vectorSvg";
import { buildPdfPrintHtml } from "./pdfExport";

const f = (n: number, d = 1): Fraction => ({ n, d });
const region = (xStart: Fraction, xEnd: Fraction, yStart: Fraction, yEnd: Fraction, typeId = "built"): SubCellRegion => ({ xStart, xEnd, yStart, yEnd, typeId });

function svgFor(cells: CellRecord[], options: Omit<SvgExportOptions, "cells"> = {}) {
  return renderVectorSceneToSvg(buildVectorScene({ cells }), { cells, ...options });
}

describe("renderVectorSceneToSvg", () => {
  it("creates a valid standalone SVG with margins and negative world coordinates", () => {
    const svg = svgFor([fullCell(-3, 2, "built")], { geometryId: "geom-1", geometryVersion: 1 });
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(document.querySelector("parsererror")).toBeNull();
    const root = document.documentElement;
    expect(root.getAttribute("dir")).toBe("rtl");
    expect(root.getAttribute("viewBox")).toBe("-3.35 1.65 1.7 1.7");
    expect(root.getAttribute("width")).toBe("10.2mm");
    expect(document.querySelector("metadata")?.textContent).toContain("geom-1");
    expect(document.querySelectorAll("polygon")).toHaveLength(1);
  });

  it("preserves semantic cells and uses monochrome hatch by default", () => {
    const cells = [{ x: 0, y: 0, regions: [
      region(f(0), f(1, 2), f(0), f(1), "built"), region(f(1, 2), f(1), f(0), f(1), "open"),
    ] }];
    const svg = svgFor(cells);
    expect(svg).toContain("fill=\"#222222\"");
    expect(svg).toContain("fill=\"url(#open-hatch)\"");
    const metadata = JSON.parse(new DOMParser().parseFromString(svg, "image/svg+xml").querySelector("metadata")!.textContent!) as { cells: CellRecord[] };
    expect(metadata.cells).toEqual(cells);
    expect(metadata.cells[0]!.regions[0]!.xEnd).toEqual(f(1, 2));
  });

  it("renders the color profile and run labels without embedding user notes", () => {
    const cells = [
      ...[0, 1, 2].map((x) => fullCell(x, 0, "built")),
      ...[1, 2].map((y) => fullCell(2, y, "open")),
    ];
    const svg = svgFor(cells, { style: "color", title: "ציור & מבחן" });
    expect(svg).toContain("id=\"open-dots\"");
    expect(svg).toContain("&amp;");
    expect(svg).toContain("dimension-label");
    expect(svg).toContain('font-size="0.56"');
    expect(svg).toContain('font-weight="700"');
    expect(svg).toContain('fill="#ffffff"/>');
    expect(svg).not.toContain("הערה אישית");
    expect(svg).toContain("<title id=\"title\">ציור &amp; מבחן</title>");
  });

  it("renders built runs solid and open runs dashed without drawing the cell grid", () => {
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "open"), fullCell(2, 0, "built")];
    const svg = svgFor(cells, { diagramMode: "lines", showDimensions: false });
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    const lines = [...document.querySelectorAll("#diagram line")];
    expect(document.querySelector("polygon")).toBeNull();
    expect(lines).toHaveLength(3);
    expect(lines.map((line) => line.getAttribute("stroke-dasharray"))).toEqual([null, "0.18 0.12", null]);
    expect(lines.every((line) => line.id.startsWith("centerline-h-"))).toBe(true);
    expect(svg).not.toContain('class="dimension-label"');
  });

  it("reduces a one-cell-thick courtyard outline to three centerlines", () => {
    const cells = [
      ...Array.from({ length: 5 }, (_, x) => fullCell(x, 0, "built")),
      fullCell(0, 1, "built"), fullCell(4, 1, "built"),
      fullCell(0, 2, "built"), fullCell(4, 2, "built"),
    ];
    const svg = svgFor(cells, { diagramMode: "lines", showDimensions: false });
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    const lines = [...document.querySelectorAll("#diagram line")];
    expect(lines).toHaveLength(3);
    expect(lines.map((line) => line.id).sort()).toEqual(["centerline-h-0", "centerline-v-0", "centerline-v-1"]);
  });

  it("keeps a continuous line through a shared corner and darkens it only in cell export", () => {
    const cells = [
      ...Array.from({ length: 4 }, (_, x) => fullCell(x, 0, "built")),
      ...[1, 2, 3].map((y) => fullCell(3, y, "built")),
    ];
    const cellSvg = svgFor(cells);
    expect(cellSvg).toContain('points="3,0 4,0 4,1 3,1" fill="#000000"');
    const lines = new DOMParser().parseFromString(svgFor(cells, { diagramMode: "lines", showDimensions: false }), "image/svg+xml");
    expect(lines.querySelectorAll("#diagram line")).toHaveLength(2);
    expect(lines.querySelector("#centerline-h-0")?.getAttribute("x2")).toBe("3.5");
    expect(lines.querySelector("#centerline-v-0")?.getAttribute("y1")).toBe("0.5");
    expect([...lines.querySelectorAll("#diagram line")].every((line) => line.id.startsWith("centerline-"))).toBe(true);
    expect(lines.querySelector("polygon")).toBeNull();
  });

  it("extends a T-junction branch to the center of its shared tile", () => {
    const cells = [
      ...Array.from({ length: 5 }, (_, x) => fullCell(x, 0, "built")),
      ...[-2, -1].map((y) => fullCell(2, y, "built")),
    ];
    const document = new DOMParser().parseFromString(svgFor(cells, { diagramMode: "lines", showDimensions: false }), "image/svg+xml");
    expect(document.querySelector("#centerline-v-0")?.getAttribute("y2")).toBe("0.5");
    expect(document.querySelector("#centerline-h-0")?.getAttribute("x1")).toBe("0");
    expect(document.querySelector("#centerline-h-0")?.getAttribute("x2")).toBe("5");
  });

  it("joins a mixed built/open L at the shared cell center", () => {
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(1, 1, "open")];
    const document = new DOMParser().parseFromString(svgFor(cells, { diagramMode: "lines", showDimensions: false }), "image/svg+xml");
    const h = document.querySelector("#centerline-h-0");
    const v = [...document.querySelectorAll("#diagram line")].find((line) => line.id.startsWith("centerline-v-") && line.hasAttribute("stroke-dasharray"));
    expect(h).not.toBeNull();
    expect(v).toBeDefined();
    expect(Number(h!.getAttribute("x2"))).toBe(Number(v!.getAttribute("x1")));
    expect(Number(h!.getAttribute("y1"))).toBe(Number(v!.getAttribute("y1")));
  });

  it("can render centerlines and length labels without filled cell polygons", () => {
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built")];
    const svg = svgFor(cells, { diagramMode: "lines" });
    expect(svg).not.toContain("<polygon");
    expect(svg).toContain("<line");
    expect(svg).toContain("dimension-label");
    expect(svg).toContain('stroke-width="0.026"');
    expect(svg).toContain('stroke-linecap="round"');
    expect(svg).toContain('id="centerline-h-0"');
  });

  it("places line-only length labels outside the diagram above the drawing", () => {
    const cells = [
      ...Array.from({ length: 4 }, (_, x) => fullCell(x, 0, "built")),
      ...Array.from({ length: 4 }, (_, x) => fullCell(x, 4, "built")),
    ];
    const document = new DOMParser().parseFromString(svgFor(cells, { diagramMode: "lines" }), "image/svg+xml");
    const labels = [...document.querySelectorAll(".dimension-label text")];
    expect(labels).toHaveLength(2);
    expect(labels.every((label) => Number(label.getAttribute("y")) < 0)).toBe(true);
  });

  it("exports an inline figure with a compact natural size", () => {
    const cells = Array.from({ length: 100 }, (_, x) => fullCell(x, 0, "built"));
    const svg = svgFor(cells, { figureSize: "inline", diagramMode: "lines" });
    expect(svg).toContain('width="48mm"');
    const heightMm = Number(svg.match(/height="([\d.]+)mm"/)?.[1]);
    expect(heightMm).toBeGreaterThan(1.062959);
  });

  it("can omit dimensions when labels are not wanted", () => {
    const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "built")];
    const scene = buildVectorScene({ cells });
    const svg = renderVectorSceneToSvg(scene, { cells, showDimensions: false });
    expect(svg).not.toContain("dimension-label");
  });

  it("exports the diagonal overlay and formatted canvas text in both diagram modes", () => {
    const cells = [fullCell(0, 0, "built")];
    const overlayCells = [{ id: "diagonal-1", x: 1.5, y: 0.5, angle: Math.PI / 4, typeId: "open" }];
    const annotations = [{ id: "note-1", x: 2, y: 1, text: "מבוי", fontSize: 18, bold: true, italic: true, underline: true, color: "#123456" }];
    const scene = buildVectorScene({ cells }, { overlayCells, annotations });
    const svg = renderVectorSceneToSvg(scene, { cells, overlayCells, annotations });
    expect(svg).toContain('id="region-overlay-diagonal-1"');
    expect(svg).toContain('id="annotation-note-1"');
    expect(svg).toContain('font-weight="700"');
    const metadata = JSON.parse(new DOMParser().parseFromString(svg, "image/svg+xml").querySelector("metadata")!.textContent!) as { overlayCells: typeof overlayCells; annotations: typeof annotations };
    expect(metadata.overlayCells).toHaveLength(1);
    expect(metadata.annotations[0]!.text).toBe("מבוי");
    const lineOnly = renderVectorSceneToSvg(scene, { cells, overlayCells, annotations, diagramMode: "lines" });
    expect(lineOnly).not.toContain('id="region-overlay-diagonal-1"');
    expect(lineOnly).toContain('id="overlay-diagonal-1-edge-0"');
    expect(lineOnly).toContain('id="annotation-note-1"');
  });

  it("adds title and source only when a caption is explicitly requested", () => {
    const cells = [fullCell(0, 0, "built")];
    const withoutCaption = svgFor(cells);
    expect(withoutCaption).not.toContain("מסכת עירובין");
    const withCaption = svgFor(cells, { caption: { title: "מסכת עירובין", source: "דף לד" } });
    expect(withCaption).toContain("מסכת עירובין");
    expect(withCaption).toContain("דף לד");
  });

  it("caps the physical long side and refuses an empty scene", () => {
    const cells = Array.from({ length: 100 }, (_, x) => fullCell(x, 0, "built"));
    const svg = svgFor(cells);
    expect(svg).toContain("width=\"160mm\"");
    expect(() => svgFor([])).toThrow("אין ציור לייצא");
  });

  it("sanitizes the downloaded filename", () => {
    expect(makeSvgFilename("ציור/א:ב" )).toBe("ציור-א-ב.svg");
    expect(makeSvgFilename("  ")).toBe("תרשים.svg");
  });

  it("builds the vector scene, SVG, and print page for ten thousand cells", () => {
    const cells = Array.from({ length: 10_000 }, (_, index) => fullCell(index - 5_000, -2, "built"));
    const scene = buildVectorScene({ cells });
    expect(scene.primitives.filter((item) => item.kind === "polygon")).toHaveLength(10_000);
    expect(scene.primitives.filter((item) => item.kind === "line")).toHaveLength(30_001);
    expect(scene.primitives.filter((item) => item.kind === "label")).toEqual([
      expect.objectContaining({ text: "10000", direction: "horizontal" }),
    ]);
    const svg = renderVectorSceneToSvg(scene, { cells });
    expect((svg.match(/<polygon\b/g) ?? [])).toHaveLength(10_000);
    expect(svg.match(/viewBox="([^"]+)"/)?.[1]).toBe("-5000.35 -2.35 10000.7 1.76");
    const printHtml = buildPdfPrintHtml(svg, "תרשים גדול");
    expect(printHtml).toContain("size: A4 portrait");
    expect(printHtml).toContain("<svg xmlns=\"http://www.w3.org/2000/svg\"");
  });
});
