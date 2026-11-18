import { describe, expect, it } from "vitest";
import { isTextEntryTarget } from "./keyboard";

describe("keyboard typing targets", () => {
  it("protects editable fields from board shortcuts", () => {
    expect(isTextEntryTarget(document.createElement("input"))).toBe(true);
    expect(isTextEntryTarget(document.createElement("textarea"))).toBe(true);
    expect(isTextEntryTarget(document.createElement("select"))).toBe(true);
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    expect(isTextEntryTarget(editable)).toBe(true);
  });

  it("keeps board shortcuts active outside editable fields", () => {
    expect(isTextEntryTarget(document.createElement("button"))).toBe(false);
    expect(isTextEntryTarget(null)).toBe(false);
  });
});
