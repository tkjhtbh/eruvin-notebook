import { describe, expect, it } from "vitest";
import type { CanvasText } from "../domain/model";
import { canvasTextHitTest } from "./canvasTextHitTest";

const annotation: CanvasText = { id: "note", x: 2, y: 3, text: "הערה ארוכה", fontSize: 16, bold: false, italic: false, underline: false, color: "#123456" };

describe("canvas text hit testing", () => {
  it("selects a click inside the rendered text, not just its origin", () => {
    expect(canvasTextHitTest(annotation, { x: 96, y: 112 }, [150], 32, { x: 30, y: 20 })).toBe(true);
    expect(canvasTextHitTest(annotation, { x: 260, y: 112 }, [150], 32, { x: 30, y: 20 })).toBe(false);
  });

  it("accounts for multiple lines and zoom", () => {
    expect(canvasTextHitTest(annotation, { x: 100, y: 175 }, [40, 60], 48, { x: 0, y: 0 })).toBe(true);
  });
});
