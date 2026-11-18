import { describe, expect, it } from "vitest";
import { numberToHebrewPage, parseHebrewPage } from "./hebrewPage";

describe("Hebrew page numbers", () => {
  it.each([[5, "ה"], [9, "ט"], [15, "ט״ו"], [16, "ט״ז"], [105, "ק״ה"]] as const)("formats %i as %s", (number, expected) => {
    expect(numberToHebrewPage(number)).toBe(expected);
  });

  it.each([["ה", 5], ["טו", 15], ["ט״ז", 16], ["קה", 105], ["105", 105]] as const)("parses %s as %i", (input, expected) => {
    expect(parseHebrewPage(input)).toBe(expected);
  });

  it("rejects empty and noncanonical input", () => {
    expect(parseHebrewPage("")).toBeUndefined();
    expect(parseHebrewPage("יי")).toBeUndefined();
    expect(parseHebrewPage("0")).toBeUndefined();
  });
});
