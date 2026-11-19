import { describe, expect, it } from "vitest";
import { buildFeedbackMarkdown } from "./feedbackExport";

describe("buildFeedbackMarkdown", () => {
  it("exports each note with its screen and item context", () => {
    const result = buildFeedbackMarkdown([{
      id: "feedback-1",
      context: { location: "חלון הייצוא", targetLabel: "ציור מבוי", targetId: "geometry-1", details: "קווים בלבד" },
      content: "המספרים קטנים מדי",
      createdAt: "2026-11-19T12:00:00.000Z",
    }], new Date("2026-11-19T12:30:00.000Z"));

    expect(result).toContain("חלון הייצוא · ציור מבוי · מזהה: geometry-1 · קווים בלבד");
    expect(result).toContain("המספרים קטנים מדי");
    expect(result).toContain("מספר הערות: 1");
  });

  it("produces an empty but valid document when there are no notes", () => {
    expect(buildFeedbackMarkdown([], new Date("2026-11-19T12:30:00.000Z"))).toContain("מספר הערות: 0");
  });
});
