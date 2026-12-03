import type { DiagramExplanation, DiagramGeometry, DiagramPart } from "../domain/model";
import { containersOf, groupDrawingsByPart, isMultiCard, matchDrawingsToParts, partContentKeys, splitBoardIntoDrawings, type BoardGroup, type BoardLayers, type PlacedPart } from "../domain/multiDrawing";
import { deleteExplanation, loadLibrary, makeOrdinaryCard, saveExplanation, saveMultiCard, type ExplanationInput, type LibraryData, type MovedPart, type MultiPartInput } from "./libraryStorage";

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
 * A board change that goes against a card (D-102): the user chooses what
 * happens; nothing that the user wrote is deleted or dropped without asking.
 * - "erased": a drawing of the card is no longer on the board;
 * - "joined": it was joined to another drawing (`intoTitle`);
 * - "split": it was cut into `pieces` separate pieces;
 * - "partDeleted": its card was deleted in the library while the board was open;
 *   `drawing` is what is left of it on the board;
 * - "cardDeleted": the board's own card was deleted in the library.
 */
export interface BoardConflict {
  kind: "erased" | "joined" | "split" | "partDeleted" | "cardDeleted";
  /** The card it is about ("board" for "cardDeleted"); the key of its answer. */
  key: string;
  title: string;
  intoTitle?: string;
  pieces?: number;
  /** Other multi-drawing cards that hold this card too. */
  alsoIn?: string[];
  drawing?: BoardLayers;
}

/**
 * Answers: "keep" the card apart in the library / "delete" it (erased, joined);
 * keep the pieces "together" as one card / "apart" as separate cards (split);
 * save as a "newCard" (partDeleted, cardDeleted).
 */
export type BoardDecision = "keep" | "delete" | "together" | "apart" | "newCard";
export type BoardDecisions = Readonly<Record<string, BoardDecision>>;

/** A part as the board knew it when it was loaded, to notice it was deleted in the library meanwhile. */
export interface KnownPart extends PlacedPart { title: string }

/**
 * A drawing's card that holds nothing the user wrote: an automatic name
 * („… — ציור 2”), no explanation, notes, tags or collection, and in no other
 * multi-drawing card. Such a card simply follows the board, without a question.
 */
function isUntouchedCard(card: DiagramExplanation | undefined, library: Pick<LibraryData, "explanations" | "notes">, containerId: string | undefined): boolean {
  if (!card) return false;
  return / — ציור \d+$/.test(card.title) && !card.content.trim() && !card.tags.length && !card.collectionId
    && !library.notes.some((note) => note.explanationId === card.id && note.content.trim())
    && containersOf(card.id, library.explanations).every((item) => item.id === containerId);
}

interface BoardAnalysis {
  groups: BoardGroup[];
  conflicts: BoardConflict[];
  /** Part cards to delete after the save (answered "delete", or untouched). */
  deletions: string[];
}

/**
 * Reads the board against its card: which drawing is which part, and which
 * changes go against a card. `decisions` holds the answers given so far.
 */
function analyzeBoard(layers: BoardLayers, current: DiagramExplanation | undefined, library: LibraryData, options: { removed?: readonly DiagramPart[]; decisions?: BoardDecisions; knownParts?: readonly KnownPart[] } = {}): BoardAnalysis {
  const decisions = options.decisions ?? {};
  const drawings = splitBoardIntoDrawings(layers);
  // Parts that are in the card now, then drawings that left it: one comparison, so a drawing brought back
  // (Ctrl+Z, drawn again) goes to its own old card and not to a neighbour that covered it meanwhile (D-101).
  const inCard = placedPartsOf(current, library);
  const matched = matchDrawingsToParts(drawings, [...inCard, ...removedCandidates(current, library, options.removed ?? [])], { shapeCandidates: inCard.length });
  const cardOf = (id: string) => library.explanations.find((item) => item.id === id);
  const conflicts: BoardConflict[] = [];
  const deletions: string[] = [];
  // A drawing cut in pieces: one card, or a card for every piece (the biggest piece keeps the card).
  for (const id of new Set(matched.filter((item): item is string => Boolean(item)))) {
    const pieces = drawings.map((drawing, index) => ({ drawing, index })).filter(({ index }) => matched[index] === id);
    if (pieces.length < 2) continue;
    const decision = decisions[id] ?? (isUntouchedCard(cardOf(id), library, current?.id) ? "together" : undefined);
    if (!decision) { conflicts.push({ kind: "split", key: id, title: cardOf(id)?.title ?? "", pieces: pieces.length }); continue; }
    if (decision !== "apart") continue;
    const biggest = pieces.reduce((best, item) => (item.drawing.contentKeys.size > best.drawing.contentKeys.size ? item : best));
    for (const { index } of pieces) if (index !== biggest.index) matched[index] = undefined;
  }
  const groups = groupDrawingsByPart(drawings, matched);
  const now = new Set(matched.filter(Boolean));
  // A drawing of the card that is no longer on the board: erased, or joined to another drawing.
  for (const part of inCard) {
    if (now.has(part.explanationId)) continue;
    const keys = partContentKeys(part);
    const into = drawings.findIndex((drawing) => [...drawing.contentKeys].some((key) => keys.has(key)));
    const card = cardOf(part.explanationId);
    const alsoIn = containersOf(part.explanationId, library.explanations).filter((item) => item.id !== current?.id).map((item) => item.title);
    const decision = decisions[part.explanationId] ?? (isUntouchedCard(card, library, current?.id) ? "delete" : undefined);
    if (decision === "delete") deletions.push(part.explanationId);
    else if (decision !== "keep") {
      const intoId = into >= 0 ? matched[into] : undefined;
      conflicts.push({
        kind: into >= 0 ? "joined" : "erased", key: part.explanationId, title: card?.title ?? "",
        ...(into >= 0 ? { intoTitle: (intoId && cardOf(intoId)?.title) || "ציור חדש" } : {}),
        ...(alsoIn.length ? { alsoIn } : {}),
      });
    }
  }
  // A drawing whose card was deleted in the library while the board was open.
  for (const known of options.knownParts ?? []) {
    if (cardOf(known.explanationId) || decisions[known.explanationId] === "newCard") continue;
    const keys = partContentKeys(known);
    const left = drawings.filter((drawing, index) => !matched[index] && [...drawing.contentKeys].some((key) => keys.has(key)));
    if (!left.length) continue;
    conflicts.push({
      kind: "partDeleted", key: known.explanationId, title: known.title,
      drawing: { cells: left.flatMap((item) => item.cells), overlayCells: left.flatMap((item) => item.overlayCells), annotations: left.flatMap((item) => item.annotations) },
    });
  }
  return { groups, conflicts, deletions };
}

/** The board's drawings grouped by the part card each belongs to (see `analyzeBoard`). */
export function boardGroups(layers: BoardLayers, current: DiagramExplanation | undefined, library: LibraryData, removed: readonly DiagramPart[] = [], decisions: BoardDecisions = {}): BoardGroup[] {
  return analyzeBoard(layers, current, library, { removed, decisions }).groups;
}

/** The questions the board raises before it can be saved (D-102); empty when there are none. */
export function findBoardConflicts(layers: BoardLayers, currentId: string | undefined, library: LibraryData, options: { removed?: readonly DiagramPart[]; decisions?: BoardDecisions; knownParts?: readonly KnownPart[]; mode?: BoardSaveMode } = {}): BoardConflict[] {
  const current = currentId ? library.explanations.find((item) => item.id === currentId) : undefined;
  if (currentId && !current) return options.decisions?.board === "newCard" ? [] : [{ kind: "cardDeleted", key: "board", title: "" }];
  const analysis = analyzeBoard(layers, current, library, options);
  const isPart = Boolean(current && containersOf(current.id, library.explanations).length);
  return effectiveSaveMode(options.mode, analysis.groups.length, current, isPart) === "multi" ? analysis.conflicts : [];
}

/** Removed drawings whose card still exists as an ordinary card and is not already back in the card. */
function removedCandidates(current: DiagramExplanation | undefined, library: Pick<LibraryData, "explanations" | "geometries">, removed: readonly DiagramPart[]): PlacedPart[] {
  if (!isMultiCard(current) || !removed.length) return [];
  const inCard = new Set((current!.parts ?? []).map((part) => part.explanationId));
  return placedPartsOf({ ...current!, parts: removed.filter((part) => !inCard.has(part.explanationId)) }, library)
    .filter((part) => !isMultiCard(library.explanations.find((item) => item.id === part.explanationId)));
}

/** Lists the board's drawings, with the name and explanation of the part each one already is. */
export function describeBoardDrawings(layers: BoardLayers, currentId: string | undefined, library: LibraryData, removed: readonly DiagramPart[] = [], decisions: BoardDecisions = {}): BoardDrawingSummary[] {
  const current = currentId ? library.explanations.find((item) => item.id === currentId) : undefined;
  return boardGroups(layers, current, library, removed, decisions).map((drawing, index) => {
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
    /** Part cards deleted in this save (answered "delete", or cards that held nothing the user wrote). */
    deleted: Array<{ explanationId: string; title: string }>;
  }
  | { kind: "duplicate"; geometry: DiagramGeometry }
  /** Nothing was saved: the board raises questions (D-102). Save again with their answers in `decisions`. */
  | { kind: "conflicts"; conflicts: BoardConflict[] };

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
  /** Answers to the board's questions (D-102). */
  decisions?: BoardDecisions;
  /** The parts as the board knew them when it was loaded. */
  knownParts?: readonly KnownPart[];
}): Promise<SaveBoardResult> {
  const library = await loadLibrary();
  const current = options.explanationId ? library.explanations.find((item) => item.id === options.explanationId) : undefined;
  // The board's own card was deleted in the library: never bring it back without asking (D-102).
  if (options.explanationId && !current && options.decisions?.board !== "newCard") return { kind: "conflicts", conflicts: [{ kind: "cardDeleted", key: "board", title: options.input.title }] };
  const explanationId = current?.id;
  const analysis = analyzeBoard(options.layers, current, library, { removed: options.removedParts, decisions: options.decisions, knownParts: options.knownParts });
  const drawings = analysis.groups;
  const isPart = Boolean(current && containersOf(current.id, library.explanations).length);
  const mode = effectiveSaveMode(options.mode, drawings.length, current, isPart);
  if (mode === "single") {
    if (isMultiCard(current)) await makeOrdinaryCard(current!.id);
    const result = await saveExplanation(options.layers.cells, options.input, explanationId, explanationId ? options.baseGeometryId : undefined, options.duplicateAction, { overlayCells: options.layers.overlayCells, annotations: options.layers.annotations });
    if (result.kind === "duplicate") return result;
    return { kind: "saved", explanation: result.explanation, geometry: result.geometry, mode, partCount: 0, movedInContainers: result.movedInContainers ?? [], removedParts: [], newlyRemoved: [], restored: [], deleted: [] };
  }
  if (analysis.conflicts.length) return { kind: "conflicts", conflicts: analysis.conflicts };
  const parts: MultiPartInput[] = drawings.map((drawing, index) => ({
    ...(drawing.explanationId ? { explanationId: drawing.explanationId } : {}),
    ...(options.partDetails?.[index] ? { title: options.partDetails[index]!.title, content: options.partDetails[index]!.content } : {}),
    layers: drawing,
    origin: drawing.origin,
  }));
  const saved = await saveMultiCard(options.input, parts, current?.id);
  const deleted = new Set(analysis.deletions);
  for (const id of deleted) await deleteExplanation(id);
  const now = new Set(saved.parts.map((part) => part.id));
  const before = isMultiCard(current) ? current!.parts ?? [] : [];
  const remembered = new Map<string, DiagramPart>();
  for (const part of [...(options.removedParts ?? []), ...before]) if (!now.has(part.explanationId) && !deleted.has(part.explanationId)) remembered.set(part.explanationId, part);
  const title = (id: string) => library.explanations.find((item) => item.id === id)?.title ?? "";
  const named = (id: string) => ({ explanationId: id, title: title(id) });
  return {
    kind: "saved", explanation: saved.container, geometry: saved.geometry, mode, partCount: saved.parts.length, movedInContainers: saved.movedInContainers,
    removedParts: [...remembered.values()],
    newlyRemoved: before.filter((part) => !now.has(part.explanationId) && !deleted.has(part.explanationId)).map((part) => named(part.explanationId)),
    restored: (options.removedParts ?? []).filter((part) => now.has(part.explanationId)).map((part) => named(part.explanationId)),
    deleted: [...deleted].map(named),
  };
}
