import type { DiagramExplanation, DiagramGeometry } from "./model";
import { isMultiCard } from "./multiDrawing";

/** One drawing to export: its text and its stored geometry. */
export interface ExportEntry {
  id: string;
  title: string;
  source: string;
  explanation: string;
  geometry: DiagramGeometry;
}

/** The drawings of a multi-drawing card, in order, with their own cards. */
export function partCards(container: DiagramExplanation, explanations: readonly DiagramExplanation[]): DiagramExplanation[] {
  return (container.parts ?? []).flatMap((part) => {
    const card = explanations.find((item) => item.id === part.explanationId);
    return card ? [card] : [];
  });
}

/**
 * The explanation text of a multi-drawing card for Word (D-100): its own
 * explanation, then every drawing's name and explanation.
 */
export function multiCardExplanationText(container: DiagramExplanation, explanations: readonly DiagramExplanation[]): string {
  const parts = partCards(container, explanations).map((card, index) => `${index + 1}. ${card.title}${card.content.trim() ? `: ${card.content.trim()}` : ""}`);
  return [container.content.trim(), ...parts].filter(Boolean).join("\n");
}

/**
 * What to export for the chosen cards. A multi-drawing card is one drawing as
 * on its board (default), or with `separately` every drawing on its own row.
 * A drawing that is chosen both alone and through its multi-drawing card is
 * exported once.
 */
export function exportEntries(selectedIds: ReadonlySet<string>, explanations: readonly DiagramExplanation[], geometries: readonly DiagramGeometry[], separately: boolean): ExportEntry[] {
  const geometryOf = (card: DiagramExplanation) => geometries.find((item) => item.id === card.geometryId);
  const result: ExportEntry[] = [];
  const seen = new Set<string>();
  const add = (card: DiagramExplanation, explanation: string) => {
    const geometry = geometryOf(card);
    if (!geometry || seen.has(card.id)) return;
    seen.add(card.id);
    result.push({ id: card.id, title: card.title, source: card.source, explanation, geometry });
  };
  for (const card of explanations) {
    if (!selectedIds.has(card.id)) continue;
    if (!isMultiCard(card)) add(card, card.content);
    else if (!separately) add(card, multiCardExplanationText(card, explanations));
    else for (const part of partCards(card, explanations)) add(part, part.content);
  }
  return result;
}
