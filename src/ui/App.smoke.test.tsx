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
    for (const tab of ["בית", "תצוגה", "ציור לפי תיאור"]) expect(page).toContain(`>${tab}</button>`);
    expect(page).not.toContain(`>קובץ</button>`);
    expect(page).toContain("aria-label=\"גזור (Ctrl+X)\"");
    expect(page).toContain("aria-label=\"הוסף ציור חדש\"");
    expect(page).toContain("aria-label=\"שם הציור\"");
    expect(page).toContain("הסבר לציור");
    expect(page).not.toContain("שמור SVG");
    expect(page).toContain("canvas");
    expect(page).not.toContain("ראשית הצירים");
    expect(page).not.toContain("בחירת אזור");
    expect(page).not.toContain("מחק אזור");
  });
});
