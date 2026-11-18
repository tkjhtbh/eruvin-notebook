import { describe, expect, it } from "vitest";
import { buildDiagramTableHtml } from "./tableExport";

describe("diagram table export", () => {
  const rows = [{ title: "ציור <א>", source: "מקור & נוסף", explanation: "הסבר \"מלא\"", svg: "<?xml version=\"1.0\"?><svg><text>2</text></svg>", outlineSvg: "<svg><line /><text>2</text></svg>" }];

  it("creates a Word-readable table with escaped details and inline SVG", () => {
    const html = buildDiagramTableHtml(rows, true);
    expect(html).toContain("<th>ציור</th><th>מקור והסבר</th>");
    expect(html).toContain("ציור &lt;א&gt;");
    expect(html).toContain("מקור &amp; נוסף");
    expect(html).toContain("<svg><text>2</text></svg>");
    expect(html).not.toContain("<?xml");
  });

  it("omits descriptive text when the user opts for diagrams only", () => {
    const html = buildDiagramTableHtml(rows, false);
    expect(html).toContain("<td class=\"diagram-cell\">");
    expect(html).not.toContain("מקור והסבר");
    expect(html).not.toContain("מקור &amp; נוסף");
  });

  it("selects the outline SVG when exporting without cell fills", () => {
    expect(buildDiagramTableHtml(rows, false, "lines")).toContain("<svg><line /><text>2</text></svg>");
  });

  it("rejects an empty export", () => {
    expect(() => buildDiagramTableHtml([], false)).toThrow();
  });
});
