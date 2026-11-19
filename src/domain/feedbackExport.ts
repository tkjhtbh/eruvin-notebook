import type { FeedbackNote } from "./model";

function escapeMarkdown(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/([`*_\[\]])/g, "\\$1");
}

export function buildFeedbackMarkdown(notes: FeedbackNote[], generatedAt = new Date()): string {
  const date = generatedAt.toLocaleString("he-IL");
  const sections = notes.map((note, index) => {
    const context = [note.context.location, note.context.targetLabel, note.context.targetId ? `מזהה: ${note.context.targetId}` : undefined, note.context.details]
      .filter((part): part is string => Boolean(part?.trim()))
      .map(escapeMarkdown)
      .join(" · ");
    return `## הערה ${index + 1} — ${context}\n\nנוצרה: ${escapeMarkdown(new Date(note.createdAt).toLocaleString("he-IL"))}\n\n${note.content.trim()}`;
  });
  return `# משוב על מחברת עירובין\n\nנוצר: ${date}\nמספר הערות: ${notes.length}\n\n${sections.join("\n\n---\n\n")}\n`;
}
