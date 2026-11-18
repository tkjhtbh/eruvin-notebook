import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("application smoke test", () => {
  it("renders the Hebrew drawing workspace and its basic tools", () => {
    const page = renderToStaticMarkup(createElement(App));
    expect(page).toContain("מחברת עירובין");
    expect(page).toContain("לוח משבצות");
    expect(page).toContain("החלפה מהירה");
    expect(page).toContain("הוספת חצר");
    expect(page).toContain("שינוי גודל ציור");
    expect(page).toContain("נקה לוח");
    expect(page).toContain("שמור SVG");
    expect(page).toContain("ייצוא ציור");
    expect(page).toContain("canvas");
    expect(page).not.toContain("ראשית הצירים");
    expect(page).not.toContain("בחירת אזור");
    expect(page).not.toContain("מחק אזור");
  });
});
