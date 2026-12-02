import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("application smoke test", () => {
  it("renders the Hebrew drawing workspace and its basic tools", () => {
    const page = renderToStaticMarkup(createElement(App));
    expect(page).toContain("מחברת עירובין");
    expect(page).toContain("לוח");
    expect(page).toContain("ספריה");
    expect(page).toContain("בנוי, לא נספר");
    expect(page).toContain("פרוץ, לא נספר");
    expect(page).toContain("החלפה מהירה");
    expect(page).toContain("הוספת חצר");
    expect(page).toContain("aria-label=\"הוסף ציור חדש\"");
    expect(page).toContain("aria-label=\"שם הציור\"");
    expect(page).toContain("הסבר לציור");
    expect(page).toContain("aria-label=\"שמור בספריה\"");
    expect(page).not.toContain("שמור SVG");
    expect(page).toContain("canvas");
    expect(page).not.toContain("ראשית הצירים");
    expect(page).not.toContain("בחירת אזור");
    expect(page).not.toContain("מחק אזור");
  });
});
