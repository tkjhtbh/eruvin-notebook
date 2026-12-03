import type { DiagramExplanation, DiagramGeometry, DiagramPart } from "../domain/model";
import { containersOf, groupDrawingsByPart, isMultiCard, matchDrawingsToParts, splitBoardIntoDrawings, type BoardGroup, type BoardLayers, type PlacedPart } from "../domain/multiDrawing";
import { loadLibrary, makeOrdinaryCard, saveExplanation, saveMultiCard, type ExplanationInput, type LibraryData, type MovedPart, type MultiPartInput } from "./libraryStorage";

/**
 * How a board is saved to the library (D-096):
 * - "multi": every separate drawing is its own card, gathered in a multi-drawing card;
 * - "single": the whole board is one ordinary card (the behaviour before D-094).
 * Absent = automatic: "multi" when the board has two or more drawings or the
 * board is already a multi-drawing card.
 */
export type BoardSaveMode = "multi" | "single";

/** One drawing of the board as the save window shows it. */
export interface BoardDrawingSummary {
  /** The part card this drawing updates, when it already has one. */
  explanationId?: string;
  title: string;
  content: string;
  /** A temporary geometry for the small preview. */
  preview: DiagramGeometry;
}

export interface PartDetails { title: string; content: string }

/**
 * A card that is a drawing of a multi-drawing card is always saved as one card:
 * a multi-drawing card inside another one is not allowed (D-101).
 */
export function effectiveSaveMode(mode: BoardSaveMode | undefined, drawingCount: number, current: DiagramExplanation | undefined, isPart = false): BoardSaveMode {
  if (isPart && !isMultiCard(current)) return "single";
  if (mode) return mode;
  return drawingCount >= 2 || isMultiCard(current) ? "multi" : "single";
}

/** The parts of a multi-drawing card, placed where they are on its board. */
export function placedPartsOf(container: DiagramExplanation | undefined, library: Pick<LibraryData, "explanations" | "geometries">): PlacedPart[] {
  if (!isMultiCard(container)) return [];
  return (container!.parts ?? []).flatMap((part) => {
    const explanation = library.explanations.find((item) => item.id === part.explanationId);
    const geometry = explanation && library.geometries.find((item) => item.id === explanation.geometryId);
    return geometry ? [{ ...part, geometry }] : [];
  });
}

/**
 * The board's drawings grouped by the part card each belongs to (a cut drawing
 * stays one card). `removed` are drawings that left the multi-drawing card
 * while this board was open (erased, or joined to another drawing): a drawing
 * drawn again on the same place, or brought back with Ctrl+Z, gets its old
 * card back, with its name, explanation and notes (D-101).
 */
export function boardGroups(layers: BoardLayers, current: DiagramExplanation | undefined, library: Pick<LibraryData, "explanations" | "geometries">, removed: readonly DiagramPart[] = []): BoardGroup[] {
  const drawings = splitBoardIntoDrawings(layers);
  // Parts that are in the card now, then drawings that left it: one comparison, so a drawing brought back
  // (Ctrl+Z, drawn again) goes to its own old card and not to a neighbour that covered it meanwhile.
  const inCard = placedPartsOf(current, library);
  const matched = matchDrawingsToParts(drawings, [...inCard, ...removedCandidates(current, library, removed)], { shapeCandidates: inCard.length });
  return groupDrawingsByPart(drawings, matched);
}

/** Removed drawings whose card still exists as an ordinary card and is not already back in the card. */
function removedCandidates(current: DiagramExplanation | undefined, library: Pick<LibraryData, "explanations" | "geometries">, removed: readonly DiagramPart[]): PlacedPart[] {
  if (!isMultiCard(current) || !removed.length) return [];
  const inCard = new Set((current!.parts ?? []).map((part) => part.explanationId));
  return placedPartsOf({ ...current!, parts: removed.filter((part) => !inCard.has(part.explanationId)) }, library)
    .filter((part) => !isMultiCard(library.explanations.find((item) => item.id === part.explanationId)));
}

/** Lists the board's drawings, with the name and explanation of the part each one already is. */
export function describeBoardDrawings(layers: BoardLayers, currentId: string | undefined, library: Pick<LibraryData, "explanations" | "geometries">, removed: readonly DiagramPart[] = []): BoardDrawingSummary[] {
  const current = currentId ? library.explanations.find((item) => item.id === currentId) : undefined;
  return boardGroups(layers, current, library, removed).map((drawing, index) => {
    const part = drawing.explanationId ? library.explanations.find((item) => item.id === drawing.explanationId) : undefined;
    return {
      ...(part ? { explanationId: part.id } : {}),
      title: part?.title ?? "",
      content: part?.content ?? "",
      preview: { id: `board-drawing-${index}`, geometryVersion: 2, fingerprint: "", createdAt: "", cells: drawing.cells, overlayCells: drawing.overlayCells, annotations: drawing.annotations },
    };
  });
}

export type SaveBoardResult =
  | {
    kind: "saved"; explanation: DiagramExplanation; geometry: DiagramGeometry; mode: BoardSaveMode; partCount: number; movedInContainers: MovedPart[];
    /** Drawings that are out of the card now (to remember on the board); `newlyRemoved` left it in this save. */
    removedParts: DiagramPart[]; newlyRemoved: Array<{ explanationId: string; title: string }>; restored: Array<{ explanationId: string; title: string }>;
  }
  | { kind: "duplicate"; geometry: DiagramGeometry };

/**
 * Saves the board. In "multi" mode every drawing updates the card it came from
 * (matched by shared cells) or creates a new one; `partDetails[i]` holds the
 * name and explanation typed for drawing i (undefined = keep). In "single" mode
 * the whole board is one ordinary card; a multi-drawing card saved this way
 * turns into an ordinary card and its drawings stay in the library.
 */
export async function saveBoard(options: {
  layers: BoardLayers;
  input: ExplanationInput;
  explanationId?: string;
  baseGeometryId?: string;
  mode?: BoardSaveMode;
  partDetails?: Array<PartDetails | undefined>;
  duplicateAction?: "attach";
  /** Drawings that left the card earlier while this board was open. */
  removedParts?: readonly DiagramPart[];
}): Promise<SaveBoardResult> {
  const library = await loadLibrary();
  const current = options.explanationId ? library.explanations.find((item) => item.id === options.explanationId) : undefined;
  const drawings = boardGroups(options.layers, current, library, options.removedParts);
  const isPart = Boolean(current && containersOf(current.id, library.explanations).length);
  const mode = effectiveSaveMode(options.mode, drawings.length, current, isPart);
  if (mode === "single") {
    if (isMultiCard(current)) await makeOrdinaryCard(current!.id);
    const result = await saveExplanation(options.layers.cells, options.input, options.explanationId, options.baseGeometryId, options.duplicateAction, { overlayCells: options.layers.overlayCells, annotations: options.layers.annotations });
    if (result.kind === "duplicate") return result;
    return { kind: "saved", explanation: result.explanation, geometry: result.geometry, mode, partCount: 0, movedInContainers: result.movedInContainers ?? [], removedParts: [], newlyRemoved: [], restored: [] };
  }
  const parts: MultiPartInput[] = drawings.map((drawing, index) => ({
    ...(drawing.explanationId ? { explanationId: drawing.explanationId } : {}),
    ...(options.partDetails?.[index] ? { title: options.partDetails[index]!.title, content: options.partDetails[index]!.content } : {}),
    layers: drawing,
    origin: drawing.origin,
  }));
  const saved = await saveMultiCard(options.input, parts, current?.id);
  const now = new Set(saved.parts.map((part) => part.id));
  const before = isMultiCard(current) ? current!.parts ?? [] : [];
  const remembered = new Map<string, DiagramPart>();
  for (const part of [...(options.removedParts ?? []), ...before]) if (!now.has(part.explanationId)) remembered.set(part.explanationId, part);
  const title = (id: string) => library.explanations.find((item) => item.id === id)?.title ?? "";
  return {
    kind: "saved", explanation: saved.container, geometry: saved.geometry, mode, partCount: saved.parts.length, movedInContainers: saved.movedInContainers,
    removedParts: [...remembered.values()],
    newlyRemoved: before.filter((part) => !now.has(part.explanationId)).map((part) => ({ explanationId: part.explanationId, title: title(part.explanationId) })),
    restored: (options.removedParts ?? []).filter((part) => now.has(part.explanationId)).map((part) => ({ explanationId: part.explanationId, title: title(part.explanationId) })),
  };
}
