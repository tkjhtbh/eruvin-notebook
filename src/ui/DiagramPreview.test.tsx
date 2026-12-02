import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fullCell } from "../domain/model";
import type { DiagramGeometry } from "../domain/model";
import { DiagramPreview } from "./DiagramPreview";

describe("diagram preview", () => {
  it("renders structured geometry as vector shapes with an accessible label", () => {
    const geometry: DiagramGeometry = {
      id: "preview-test", geometryVersion: 1, fingerprint: "test",
      cells: [fullCell(-2, 3, "built"), fullCell(-1, 3, "open")], createdAt: "2026-01-01T00:00:00.000Z",
    };
    const markup = renderToStaticMarkup(createElement(DiagramPreview, { geometry }));
    expect(markup).toContain("<svg");
    expect(markup).toContain("תצוגה מקדימה של תרשים בן 2 משבצות");
    expect(markup).toContain("pattern");
    expect(markup).toContain("#536579");
  });

  it("adds automatic run numbers only when the viewer requests them", () => {
    const geometry: DiagramGeometry = {
      id: "numbered-preview", geometryVersion: 1, fingerprint: "test",
      cells: [fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(2, 0, "built")], createdAt: "2026-01-01T00:00:00.000Z",
    };
    const withoutNumbers = renderToStaticMarkup(createElement(DiagramPreview, { geometry }));
    const withNumbers = renderToStaticMarkup(createElement(DiagramPreview, { geometry, showNumbers: true }));
    expect(withoutNumbers).not.toContain("run-label");
    expect(withNumbers).toContain("aria-hidden=\"true\"");
    expect(withNumbers).toContain(">3</text>");
  });

  it("marks an open shared corner with an X while keeping the open-cell pattern on the other cells", () => {
    const geometry: DiagramGeometry = {
      id: "corner-preview", geometryVersion: 1, fingerprint: "test",
      cells: [fullCell(0, 0, "open"), fullCell(1, 0, "open"), fullCell(1, 1, "open")], createdAt: "2026-01-01T00:00:00.000Z",
    };
    const markup = renderToStaticMarkup(createElement(DiagramPreview, { geometry }));
    expect(markup).toContain('M 1.25 0.25 L 1.75 0.75');
    expect(markup).not.toContain('fill="#25292d"');
    expect(markup.match(/url\(#dots-corner-preview\)/g)).toHaveLength(3);
  });
});
