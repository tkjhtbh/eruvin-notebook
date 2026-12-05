import type { DiagramExplanation, DiagramGeometry } from "../domain/model";
import { isMultiCard, matchDrawingsToParts, splitBoardIntoDrawings, type BoardDrawing, type BoardLayers, type PlacedPart } from "../domain/multiDrawing";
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

export function effectiveSaveMode(mode: BoardSaveMode | undefined, drawingCount: number, current: DiagramExplanation | undefined): BoardSaveMode {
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

function boardDrawings(layers: BoardLayers, current: DiagramExplanation | undefined, library: Pick<LibraryData, "explanations" | "geometries">): { drawings: BoardDrawing[]; matched: Array<string | undefined> } {
  const drawings = splitBoardIntoDrawings(layers);
  return { drawings, matched: matchDrawingsToParts(drawings, placedPartsOf(current, library)) };
}

/** Lists the board's drawings, with the name and explanation of the part each one already is. */
export function describeBoardDrawings(layers: BoardLayers, currentId: string | undefined, library: Pick<LibraryData, "explanations" | "geometries">): BoardDrawingSummary[] {
  const current = currentId ? library.explanations.find((item) => item.id === currentId) : undefined;
  const { drawings, matched } = boardDrawings(layers, current, library);
  return drawings.map((drawing, index) => {
    const part = matched[index] ? library.explanations.find((item) => item.id === matched[index]) : undefined;
    return {
      ...(part ? { explanationId: part.id } : {}),
      title: part?.title ?? "",
      content: part?.content ?? "",
      preview: { id: `board-drawing-${index}`, geometryVersion: 2, fingerprint: "", createdAt: "", cells: drawing.cells, overlayCells: drawing.overlayCells, annotations: drawing.annotations },
    };
  });
}

export type SaveBoardResult =
  | { kind: "saved"; explanation: DiagramExplanation; geometry: DiagramGeometry; mode: BoardSaveMode; partCount: number; movedInContainers: MovedPart[] }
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
}): Promise<SaveBoardResult> {
  const library = await loadLibrary();
  const current = options.explanationId ? library.explanations.find((item) => item.id === options.explanationId) : undefined;
  const { drawings, matched } = boardDrawings(options.layers, current, library);
  const mode = effectiveSaveMode(options.mode, drawings.length, current);
  if (mode === "single") {
    if (isMultiCard(current)) await makeOrdinaryCard(current!.id);
    // A board may still point at a card that was deleted from the library: it is then saved as a new card (D-134).
    const result = await saveExplanation(options.layers.cells, options.input, current?.id, options.baseGeometryId, options.duplicateAction, { overlayCells: options.layers.overlayCells, annotations: options.layers.annotations, strokes: options.layers.strokes });
    if (result.kind === "duplicate") return result;
    return { kind: "saved", explanation: result.explanation, geometry: result.geometry, mode, partCount: 0, movedInContainers: result.movedInContainers ?? [] };
  }
  const parts: MultiPartInput[] = drawings.map((drawing, index) => ({
    ...(matched[index] ? { explanationId: matched[index] } : {}),
    ...(options.partDetails?.[index] ? { title: options.partDetails[index]!.title, content: options.partDetails[index]!.content } : {}),
    layers: drawing,
    origin: drawing.origin,
  }));
  const saved = await saveMultiCard(options.input, parts, current?.id);
  return { kind: "saved", explanation: saved.container, geometry: saved.geometry, mode, partCount: saved.parts.length, movedInContainers: saved.movedInContainers };
}
