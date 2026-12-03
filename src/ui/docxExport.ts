import { AlignmentType, BorderStyle, Document, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import type { DiagramMode } from "../domain/vectorSvg";
import type { DiagramTableRow } from "../domain/tableExport";
import { svgToPng } from "./DiagramExportActions";

const borders = {
  top: { style: BorderStyle.SINGLE, size: 5, color: "AAB5BE" },
  bottom: { style: BorderStyle.SINGLE, size: 5, color: "AAB5BE" },
  left: { style: BorderStyle.SINGLE, size: 5, color: "AAB5BE" },
  right: { style: BorderStyle.SINGLE, size: 5, color: "AAB5BE" },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: "D4DCE2" },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: "D4DCE2" },
};

function text(value: string, bold = false): Paragraph {
  return new Paragraph({ bidirectional: true, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: value, bold, size: 22 })], spacing: { after: 100 } });
}

function cell(children: Paragraph[], width: number, fill?: string): TableCell {
  return new TableCell({
    children,
    width: { size: width, type: WidthType.DXA },
    margins: { top: 120, bottom: 120, left: 120, right: 120 },
    verticalAlign: "center",
    ...(fill ? { shading: { fill } } : {}),
  });
}

export async function createDiagramTableDocx(rows: DiagramTableRow[], includeDetails: boolean, diagramMode: DiagramMode): Promise<Blob> {
  if (!rows.length) throw new Error("לא נבחרו ציורים לייצוא.");
  const exportedRows = await Promise.all(rows.map(async (row) => {
    const svg = diagramMode === "lines" ? row.outlineSvg ?? row.svg : row.svg;
    const blob = await svgToPng(svg, "white");
    const data = new Uint8Array(await blob.arrayBuffer());
    const viewBox = svg.match(/\bviewBox="([^"]+)"/)?.[1]?.split(/\s+/).map(Number);
    const ratio = viewBox?.[2] && viewBox?.[3] ? viewBox[2]! / viewBox[3]! : 1.5;
    const width = Math.min(255, Math.max(90, Math.round(200 * Math.min(ratio, 1.5))));
    const height = Math.max(70, Math.round(width / ratio));
    const image = new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ data, transformation: { width, height }, type: "png" })] });
    const diagramContents = [text(row.title || "ציור ללא שם", true), image];
    return includeDetails
      ? new TableRow({ cantSplit: true, children: [cell(diagramContents, 3900), cell([text(row.source || "לא צוין")], 2200), cell((row.explanation || "לא צוין").split("\n").map((line) => text(line)), 3900)] })
      : new TableRow({ cantSplit: true, children: [cell(diagramContents, 10000)] });
  }));

  const headerRow = includeDetails
    ? new TableRow({ tableHeader: true, children: [cell([text("ציור", true)], 3900, "EAF0F4"), cell([text("מקור", true)], 2200, "EAF0F4"), cell([text("הסבר", true)], 3900, "EAF0F4")] })
    : undefined;
  const table = new Table({
    rows: headerRow ? [headerRow, ...exportedRows] : exportedRows,
    width: { size: 10000, type: WidthType.DXA },
    columnWidths: includeDetails ? [3900, 2200, 3900] : [10000],
    layout: "fixed",
    visuallyRightToLeft: true,
    borders,
  });
  const doc = new Document({
    creator: "מחברת עירובין",
    title: "טבלת ציורים",
    sections: [{ properties: { page: { margin: { top: 850, bottom: 850, left: 650, right: 650 } } }, children: [new Paragraph({ text: "טבלת ציורים", heading: "Heading1", bidirectional: true, alignment: AlignmentType.RIGHT, spacing: { after: 240 } }), table] }],
  });
  return Packer.toBlob(doc);
}
