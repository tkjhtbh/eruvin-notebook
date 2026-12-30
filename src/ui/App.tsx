import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type WheelEvent } from "react";
import { BEAM, CELL_TYPES, DOORFRAME, LECHI, LECHI_THICKNESS, nextQuickType, type CellValue } from "../domain/cellTypes";
import { BEAM_COLOR, BEAM_WIDTH, beamLines, doorframeShapes, FRAME_LINE_WIDTH, FRAME_POST_RADIUS, postTargetAt, togglePost, type PostTarget } from "../domain/tzuratHapetach";
import { cellKey, chooseDragDirection, constrainCellToDragDirection, screenToWorld, type Camera, type DragDirection, type Point } from "../domain/coordinates";
import { computeRuns, cornerCellKeys, excludedCellKeys, isFullRegion, openCornerCellKeys, rectanglePerimeter } from "../domain/geometry";
import { fullCell, type CanvasText, type CellRecord, type CountMode, type OverlayCell } from "../domain/model";
import type { DiagramExplanation, DiagramGeometry } from "../domain/model";
import { DEFAULT_TAGS } from "../domain/tagRegistry";
import type { ExplanationDefaults } from "./ExplanationDialog";
import { ExplanationDialog } from "./ExplanationDialog";
import { LibraryScreen } from "./LibraryScreen";
import { EMPTY_HISTORY, recordAction, redo, undo, type CanvasLayerState, type CellChange, type HistoryState } from "../domain/history";
import { activateDraftSnapshot, deleteDraftSnapshot, loadActiveDraft, loadDraftSnapshots, requestPersistentStorage, saveActiveDraft, saveDraftSnapshot, type DraftContext, type StoredDraft } from "../storage/draftStorage";
import { addCustomTag, detachPart, loadLibrary, updateExplanationDetails, type ExplanationInput } from "../storage/libraryStorage";
import { describeBoardDrawings, effectiveSaveMode, placedPartsOf, saveBoard, type SaveBoardResult } from "../storage/boardSave";
import { automaticPartTitle, composeParts, containersOf, isMultiCard, matchDrawingsToParts, resolvePartCollisions, splitBoardIntoDrawings, type PlacedPart } from "../domain/multiDrawing";
import { PartDetailsDialog } from "./PartDetailsDialog";
import type { BoardSaveChoice } from "./ExplanationDialog";
import { layoutRunLabels, placeBoardLabels } from "./runLabels";
import { findRectangleOutlines } from "../domain/rectangleOutlines";
import { summarizeDrawings } from "../domain/drawingSummary";
import { commentIconSize, commentOwnership } from "../domain/commentNotes";
import { analyzeDiagonals, buildDiagonalStroke, drawingAtPoint, pieceCorners, pieceThickness, piecesOfStrokes, strokesOfDrawings, upgradeLegacyDiagonals, jointIsBuiltCorner, jointPolygon, pieceContains, pieceLength, snapCellTo45, withoutDiagonalPiece } from "../domain/diagonals";
import { buildSequenceCells } from "../domain/sequenceGeometry";
import { ENABLE_TEXT_DIAGRAM_EXPERIMENT } from "../features/text-diagram-experiment/featureFlag";
import type { ExperimentSegment } from "../features/text-diagram-experiment/types";
import { canvasTextHitTest } from "./canvasTextHitTest";
import { BackupDialog } from "./BackupDialog";
import { createNotebookBackup, importNotebookBackup, replaceNotebookWithBackup, validateNotebookBackup } from "../storage/backupStorage";
import { chooseLocalDataFolder, FolderConflictError, getLocalDataFolder, readDataCopy, readSharedFolderBackup, saveDataCopy, writeSharedFolderBackup, type LocalDataFolder } from "../storage/localFolderData";
import { hasNotebookContent, reconcileWithFolder, rememberFolderSync, storedNotebookBackup } from "../storage/folderSync";
import { isTextEntryTarget } from "./keyboard";
import { formatBackupDate, getBackupReminderStatus, markBackupCompleted } from "../storage/backupReminder";
import { copyDrawingAsPicture, DiagramExportActions } from "./DiagramExportActions";
import { FeedbackButton } from "./FeedbackButton";
import { findLechiPlacement, LECHI_COLOR, orphanLechis, upgradeLechis } from "../domain/lechi";
import { drawDrawingAid, drawFreeStroke, drawShapeGuide, drawStrokeHandles, strokeHandleAt, strokeHandleCursor, strokeHandles, type DrawingAid, type StrokeHandle } from "./freeStrokeCanvas";
import { cornerAngle, insertStrokePoint, isHandDrawn, lockAngle, moveStrokePoint, nearestSide, removeStrokePoint, resizeStroke, sideMeasure, snapDrawingPoint, straightenStroke } from "../domain/strokeEditing";
import { textFontFamily } from "../domain/textFont";
import { FREE_STROKE_COLORS, FREE_STROKE_FILL_COLORS, FREE_STROKE_MAX_COUNT, FREE_STROKE_MAX_POINTS, FREE_STROKE_WIDTHS, findStrokeAt, strokeBounds, translateStroke, type FreeStroke, type FreeStrokeKind } from "../domain/freeStrokes";
import { formatLength, TEFACHIM_IN_AMAH } from "../domain/lengthFormat";
import { extendTefachStroke, paintTefachim, tefachStrokeRects, typeAtTefach, type TefachStroke } from "../domain/tefach";
import { SubdivisionDialog } from "./SubdivisionDialog";
import { SequenceComposer } from "./SequenceComposer";
import { createSplitCell, type BuiltPosition, type SplitAxis } from "../domain/subdivision";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { ToolbarIconButton } from "./ToolbarIconButton";
import { RecentDraftsDialog } from "./RecentDraftsDialog";
import { FolderSettingsDialog } from "./FolderSettingsDialog";
import { CanvasTextDialog } from "./CanvasTextDialog";
import { downloadBlob } from "./fileOutput";
import { isOtzariaHost, loadOtzariaBackup, saveOtzariaBackup } from "../otzaria/api";
import { startFeedbackAutoSend } from "../storage/feedbackSender";

const LazyTextDiagramPanel = lazy(() => import("../features/text-diagram-experiment/TextDiagramPanel").then((module) => ({ default: module.TextDiagramPanel })));

type Tool = "quick" | "erase" | "doorframe" | "beam" | "lechi" | "courtyard" | "diagonal" | "text" | "paste" | "select" | "free";
type Drag =
  | { kind: "stroke"; stroke: FreeStroke }
  | { kind: "strokeMove"; id: string; startWorld: { x: number; y: number }; dx: number; dy: number }
  | { kind: "strokeEdit"; original: FreeStroke; current: FreeStroke; handle: StrokeHandle; start: Point; moved: boolean }
  | { kind: "paint"; target: CellValue; lastCell: Point; startCell: Point; startPoint: Point; lastPoint: Point; direction?: DragDirection; changes: Map<string, CellChange>; capToggle?: string }
  | { kind: "tefach"; base: Map<string, CellRecord>; stroke: TefachStroke; startPoint: Point; target: CellValue }
  | { kind: "courtyard"; startCell: Point; currentCell: Point }
  | { kind: "diagonal"; start: Point; current: Point; typeId: string; exact45?: boolean }
  | { kind: "overlayMove"; ids: Set<string>; startWorld: Point; currentOverlayCells: OverlayCell[]; layersBefore: CanvasLayerState; moved: boolean }
  | { kind: "textMove"; annotation: CanvasText; currentAnnotation: CanvasText; startWorld: Point; startPoint: Point; moved: boolean; layersBefore: CanvasLayerState }
  | { kind: "selection"; startCell: Point; currentCell: Point }
  | { kind: "shapeMove"; sourceCells: CellRecord[]; beforeCells: Map<string, CellRecord>; startWorld: Point; layersBefore: CanvasLayerState; currentLayers: CanvasLayerState; overlayIds: Set<string>; annotationIds: Set<string>; strokeIds: string[]; currentDelta: Point; moved: boolean; blocked: boolean }
  | { kind: "pan"; start: Point; offset: Point };

const KEPT_COPY_MESSAGE = "בדפדפן הזה היו נתונים שונים מאלה שבתיקייה. נטענו נתוני התיקייה, והאחרים נשמרו ב„תיקיית נתונים” ברשימת העותקים הקודמים.";
const DEFAULT_CELL_SIZE = 32;
const MIN_CELL_SIZE = 16;
const MAX_CELL_SIZE = 128;
/** Tefachim mode opens at least this large, so a single tefach is easy to click (D-173). */
const TEFACH_MODE_CELL_SIZE = 64;
const CELL_SIZE_STEP = 4;
const CANVAS_CLIPBOARD_KEY = "eruvin-notebook.canvas-clipboard.v1";

interface CanvasClipboardData { cells: CellRecord[]; overlayCells: OverlayCell[]; annotations: CanvasText[] }

function readCanvasClipboard(): CanvasClipboardData | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(CANVAS_CLIPBOARD_KEY) ?? "null");
    if (!value || typeof value !== "object" || !Array.isArray((value as { cells?: unknown }).cells)) return undefined;
    const data = value as Partial<CanvasClipboardData>;
    const cells = data.cells!;
    if (!cells.every((cell) => !!cell && typeof cell === "object" && Number.isInteger(cell.x) && Number.isInteger(cell.y) && Array.isArray(cell.regions))) return undefined;
    if (data.overlayCells !== undefined && !Array.isArray(data.overlayCells)) return undefined;
    if (data.annotations !== undefined && !Array.isArray(data.annotations)) return undefined;
    return { cells, overlayCells: data.overlayCells ?? [], annotations: data.annotations ?? [] };
  } catch { return undefined; }
}

function typeAtCell(cell: CellRecord | undefined): CellValue {
  const region = cell?.regions.length === 1 ? cell.regions[0] : undefined;
  return region && isFullRegion(region) ? region.typeId : null;
}

function fractionValue(value: { n: number; d: number }): number {
  return value.n / value.d;
}

/** Tefachim mode (D-173): a frame around every square and 6×6 thin lines inside it, over the drawing too. */
function drawTefachGrid(context: CanvasRenderingContext2D, size: { width: number; height: number }, cellSize: number, offset: Point): void {
  const lines = (step: number, color: string, width: number, skipFrames: boolean) => {
    context.beginPath();
    for (const [length, start, horizontal] of [[size.width, offset.x, false], [size.height, offset.y, true]] as const) {
      for (let index = Math.floor(-start / step); index * step + start <= length; index++) {
        if (skipFrames && index % TEFACHIM_IN_AMAH === 0) continue;
        const at = Math.round(index * step + start) + (width % 2) / 2;
        if (horizontal) { context.moveTo(0, at); context.lineTo(size.width, at); }
        else { context.moveTo(at, 0); context.lineTo(at, size.height); }
      }
    }
    context.strokeStyle = color; context.lineWidth = width; context.stroke();
  };
  context.save();
  if (cellSize >= 24) lines(cellSize / TEFACHIM_IN_AMAH, "rgba(140, 158, 174, .42)", 1, true);
  lines(cellSize, "rgba(116, 136, 154, .95)", 2, false);
  context.restore();
}

/** Status-bar numbers in the requested form "34 – 20\14": total, then built (dark blue), open (grey) and, when there is any, tzurat hapetach (D-133). */
function SummaryNumbers({ value }: { value: { total: number; built: number; open: number; doorframe?: number; beam?: number } }) {
  return <span className="summary-numbers"><b>{formatLength(value.total)}</b> – <span className="summary-pair"><i className="summary-built" title="עומד">{formatLength(value.built)}</i>\<i className="summary-open" title="פרוץ">{formatLength(value.open)}</i>{value.doorframe ? <>\<i className="summary-doorframe" title="צורת הפתח">{formatLength(value.doorframe)}</i></> : null}{value.beam ? <>\<i className="summary-beam" title="קורה">{formatLength(value.beam)}</i></> : null}</span></span>;
}

/** Cells of a diagonal dragged from grid cell `start` towards grid cell `end`; Shift keeps it at exactly 45° (D-126). */
function diagonalForDrag(start: Point, end: Point, typeId: string, exact45: boolean): OverlayCell[] {
  return buildDiagonalStroke(start, exact45 ? snapCellTo45(start, end) : end, typeId);
}

/** The diagonal stroke whose drawn cell is under the pointer (corner caps hidden at a joint are not hit). */
function overlayStrokeAtPoint(cells: OverlayCell[], visible: OverlayCell[], point: Point): OverlayCell[] {
  const hit = [...visible].reverse().find((item) => pieceContains(item, point));
  return hit ? (hit.strokeId ? cells.filter((item) => item.strokeId === hit.strokeId) : [hit]) : [];
}

/** The single diagonal cell under the pointer, so one cell can change type like a straight cell. */
function overlayCellAtPoint(visible: OverlayCell[], point: Point): OverlayCell | undefined {
  return [...visible].reverse().find((item) => pieceContains(item, point));
}

/** True when grid cell `cell` is the start or end point of a diagonal: a new diagonal may start there. */
function isDiagonalEndCell(cells: OverlayCell[], cell: Point): boolean {
  return cells.some((item) => item.cap && Math.floor(item.x) === cell.x && Math.floor(item.y) === cell.y);
}

function drawRunLabel(context: CanvasRenderingContext2D, text: string, centerX: number, centerY: number): void {
  context.save();
  context.font = "700 12px Arial, sans-serif";
  const width = Math.max(18, context.measureText(text).width + 8);
  const height = 14;
  const y = centerY;
  context.fillStyle = "rgba(255,255,255,.96)";
  context.strokeStyle = "rgba(74,91,105,.40)";
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(centerX - width / 2, y - height / 2, width, height, 5);
  context.fill();
  context.stroke();
  context.fillStyle = "#263b4b";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, centerX, y + 0.5);
  context.restore();
}

function drawDimensionLine(context: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, text: string, labelX: number, labelY: number): void {
  const horizontal = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
  context.save();
  context.strokeStyle = "rgba(65, 82, 95, .78)"; context.fillStyle = context.strokeStyle; context.lineWidth = 1.2;
  context.beginPath(); context.moveTo(x1, y1); context.lineTo(x2, y2); context.stroke();
  const arrow = 4;
  for (const [x, y, direction] of [[x1, y1, 1], [x2, y2, -1]] as const) {
    context.beginPath();
    if (horizontal) { context.moveTo(x, y); context.lineTo(x + arrow * direction, y - arrow * .65); context.lineTo(x + arrow * direction, y + arrow * .65); }
    else { context.moveTo(x, y); context.lineTo(x - arrow * .65, y + arrow * direction); context.lineTo(x + arrow * .65, y + arrow * direction); }
    context.closePath(); context.fill();
  }
  context.restore();
  drawRunLabel(context, text, labelX, labelY);
}

function findCanvasTextAtPoint(
  context: CanvasRenderingContext2D,
  annotations: CanvasText[],
  point: Point,
  cellSize: number,
  offset: Point,
): CanvasText | undefined {
  for (const annotation of [...annotations].reverse()) {
    context.save();
    context.font = `${annotation.italic ? "italic " : ""}${annotation.bold ? "700 " : "400 "}${annotation.fontSize * cellSize / DEFAULT_CELL_SIZE}px ${textFontFamily(annotation.fontId)}`;
    const lineWidths = annotation.text.split("\n").map((line) => context.measureText(line).width);
    context.restore();
    if (canvasTextHitTest(annotation, point, lineWidths, cellSize, offset)) return annotation;
  }
  return undefined;
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const spaceRef = useRef(false);
  const cellsRef = useRef(new Map<string, CellRecord>());
  const historyRef = useRef<HistoryState>(EMPTY_HISTORY);
  const sequenceSessionRef = useRef<{ before: Map<string, CellRecord>; base: Map<string, CellRecord>; origin: Point } | null>(null);
  const sequenceGroupRef = useRef<{ keys: Set<string>; origin: Point } | null>(null);
  const folderRevisionRef = useRef<string | null>(null);
  const replacingFolderDataRef = useRef(false);
  const folderReadyRef = useRef(false);
  const pluginStorageReadyRef = useRef(false);
  const folderWriteTimerRef = useRef<number | undefined>(undefined);
  /** Folder saves run one after another: two at once would look like a change from another browser. */
  const folderWriteChainRef = useRef<Promise<void>>(Promise.resolve());
  const autoSaveSignatureRef = useRef("");
  const autoSaveInFlightRef = useRef<Promise<unknown> | null>(null);
  /** Grows whenever another drawing takes over the board, so a slow automatic save cannot link it to the previous card (D-151). */
  const boardSessionRef = useRef(0);
  /** The stored draft could not be read: an empty board must not be written over it. */
  const draftLoadFailedRef = useRef(false);
  const autoSaveTimerRef = useRef<number | undefined>(undefined);
  const initializedCameraRef = useRef(false);
  const [cells, setCells] = useState(() => new Map<string, CellRecord>());
  const [selectedArea, setSelectedArea] = useState<CellRecord[] | undefined>();
  /** Diagonals selected directly: a drawing made of diagonals only has no wall cells to select (D-126). */
  const [loneStrokeIds, setLoneStrokeIds] = useState<string[]>([]);
  const [selectionPreview, setSelectionPreview] = useState<{ startCell: Point; currentCell: Point }>();
  const [hasCanvasClipboard, setHasCanvasClipboard] = useState(() => Boolean(readCanvasClipboard()));
  const [courtyardBounds, setCourtyardBounds] = useState<{ startCell: Point; currentCell: Point }>();
  const [diagonalPreview, setDiagonalPreview] = useState<OverlayCell[]>([]);
  const [textDialog, setTextDialog] = useState<{ annotation: CanvasText; isNew: boolean }>();
  const [hoveredTextId, setHoveredTextId] = useState<string>();
  const [hoveredNoteId, setHoveredNoteId] = useState<string>();
  // Multi-drawing cards (D-097): the card on the board, the multi-drawing cards it is part of, and its parts.
  const [cardContext, setCardContext] = useState<{ current?: DiagramExplanation; containers: DiagramExplanation[]; parts: PlacedPart[]; titles: Map<string, string> }>({ containers: [], parts: [], titles: new Map() });
  const [cardContextVersion, setCardContextVersion] = useState(0);
  const [hoveredPartId, setHoveredPartId] = useState<string>();
  const [partDetails, setPartDetails] = useState<{ card: DiagramExplanation; containerTitle: string }>();
  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<"loading" | "saved" | "saving" | "error">("loading");
  const [draftContext, setDraftContext] = useState<DraftContext>({});
  /** The newest board details, also for code that started before the last render. */
  const draftContextRef = useRef(draftContext);
  draftContextRef.current = draftContext;
  const [showLibrary, setShowLibrary] = useState(false);
  const [showBackupDialog, setShowBackupDialog] = useState(false);
  const [showFolderSettings, setShowFolderSettings] = useState(false);
  const [dataFolder, setDataFolder] = useState<LocalDataFolder>();
  const [folderSyncStatus, setFolderSyncStatus] = useState("נתוני המחברת מסונכרנים עם התיקייה המקומית.");
  const [folderSyncError, setFolderSyncError] = useState("");
  /** A visible message about the data folder; `untilSaved` goes away by itself once a save succeeds (D-171). */
  const [folderNotice, setFolderNotice] = useState<{ text: string; untilSaved?: boolean }>();
  const [backupStatus, setBackupStatus] = useState(getBackupReminderStatus);
  const [showExplanationDialog, setShowExplanationDialog] = useState(false);
  const [cellContextMenu, setCellContextMenu] = useState<{ cell: Point; point: Point; left: number; top: number; stroke?: { id: string; point?: number } }>();
  const [subdivisionCell, setSubdivisionCell] = useState<Point>();
  const [explanationDefaults, setExplanationDefaults] = useState<ExplanationDefaults>();
  const [availableTags, setAvailableTags] = useState<string[]>([...DEFAULT_TAGS]);
  const [duplicateGeometry, setDuplicateGeometry] = useState<DiagramGeometry>();
  const [tool, setTool] = useState<Tool>("quick");
  /** Tefachim mode (D-173): drawing and erasing stop at any sixth of a square. A way of drawing only; what was drawn stays. */
  const [tefachMode, setTefachMode] = useState(false);
  const [commentMode, setCommentMode] = useState(false);
  const [showCanvasExplanation, setShowCanvasExplanation] = useState(false);
  const [activeRibbonTab, setActiveRibbonTab] = useState<"home" | "free" | "view" | "file" | "description">("home");
  // Free drawing (note 3, D-101): style for new strokes, the stroke being drawn, the selected stroke and a move in progress.
  // The fill starts as the same color as the outline; the two can be changed separately afterwards.
  const [freeStyle, setFreeStyle] = useState<{ kind: FreeStrokeKind; color: string; width: number; fill?: string; dashed?: boolean }>({ kind: "pen", color: FREE_STROKE_COLORS[0], width: FREE_STROKE_WIDTHS[0], fill: FREE_STROKE_COLORS[0] });
  useEffect(() => { setWidthText(String(freeStyle.width)); }, [freeStyle.width]);
  const [liveStroke, setLiveStroke] = useState<FreeStroke>();
  // Freehand follows the mouse; straight keeps only the start and end points (D-105); polygon is a freeform shape clicked point by point.
  const [freeShape, setFreeShape] = useState<"freehand" | "straight" | "arrow" | "polygon">("freehand");
  // Where the mouse is while a freeform shape is being clicked out (board units), for the guide line.
  const [polygonCursor, setPolygonCursor] = useState<{ x: number; y: number }>();
  /** Board point under the mouse while the lechi tool is on: the lechi follows it (D-163). */
  const [lechiPointer, setLechiPointer] = useState<{ x: number; y: number }>();
  // On: a click on the first point closes the shape. Off: the shape stays a line that follows the clicked corners.
  const [polygonCloses, setPolygonCloses] = useState(true);
  // The width box: kept as text while typing, so "2." or an empty box does not fight the user.
  const [widthText, setWidthText] = useState(String(FREE_STROKE_WIDTHS[0]));
  const [selectedStrokeId, setSelectedStrokeId] = useState<string>();
  // Correcting a finished shape (D-168): the shape as it looks during a drag, the corner touched last, and the aids shown at the pointer.
  const [strokeEdit, setStrokeEdit] = useState<FreeStroke>();
  const [activePoint, setActivePoint] = useState<number>();
  const [drawingAid, setDrawingAid] = useState<DrawingAid>();
  const lastPolygonClickRef = useRef<{ time: number; x: number; y: number }>(undefined);
  useEffect(() => { setActivePoint(undefined); }, [selectedStrokeId]);
  const [strokeMove, setStrokeMove] = useState<{ id: string; dx: number; dy: number }>();
  // Every free-stroke change is one undo step (D-103): the strokes before and after are recorded.
  const changeStrokes = (label: string, update: (current: FreeStroke[]) => FreeStroke[]) => {
    const before = draftContext.strokes ?? [];
    const after = update(before);
    const layers = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
    commitAction(label, [], { before: { ...layers, strokes: before }, after: { ...layers, strokes: after } });
    setDraftContext((current) => ({ ...current, strokes: after }));
  };
  const selectedStroke = (draftContext.strokes ?? []).find((item) => item.id === selectedStrokeId);
  // Handles show where shapes are picked: the selection tool and the freeform shape tool, never while a shape is being clicked out.
  const canEditShapes = !liveStroke && (tool === "select" || (tool === "free" && freeShape === "polygon"));
  /** Snaps a point of a shape; `own` are its other points, `skipId` is the shape itself. */
  const snapShapePoint = (point: { x: number; y: number }, own: FreeStroke["points"], skipId: string | undefined, off: boolean) => {
    if (off) return { point, guides: [] };
    const others = (draftContext.strokes ?? []).filter((item) => item.id !== skipId && !isHandDrawn(item)).flatMap((item) => item.points);
    return snapDrawingPoint(point, own, others, Math.min(0.35, 9 / cellSize));
  };
  /** Replaces one finished shape, as one undo step. */
  const replaceStroke = (label: string, next: FreeStroke) => changeStrokes(label, (current) => current.map((item) => item.id === next.id ? next : item));
  const deleteStrokePoint = (stroke: FreeStroke, index: number) => {
    const next = removeStrokePoint(stroke, index);
    if (next === stroke) { setStatus("לקו צריכות להישאר לפחות שתי נקודות."); return; }
    replaceStroke("מחיקת נקודה", next);
    setActivePoint(undefined); setStatus("הנקודה נמחקה.");
  };
  const straightenShape = (stroke: FreeStroke) => {
    const next = straightenStroke(stroke, true);
    if (JSON.stringify(next.points) === JSON.stringify(stroke.points)) { setStatus("הצורה כבר ישרה."); return; }
    replaceStroke("יישור צורה", next);
    setStatus("הצורה יושרה. Ctrl+Z מחזיר למה שהיה.");
  };
  /** The last clicked point of the shape in progress is taken back; the first one takes the whole shape with it. */
  const dropLastPolygonPoint = () => {
    if (!liveStroke) return;
    setDrawingAid(undefined);
    if (liveStroke.points.length > 1) { setLiveStroke({ ...liveStroke, points: liveStroke.points.slice(0, -1) }); setStatus("הנקודה האחרונה בוטלה."); }
    else { setLiveStroke(undefined); setPolygonCursor(undefined); setStatus("הצורה בוטלה."); }
  };
  /** Changes the kind, color or width of the new-stroke style and of the selected stroke. */
  const restyleSelected = (patch: Partial<{ kind: FreeStrokeKind; color: string; width: number; fill: string | undefined; dashed: boolean | undefined }>) => {
    // While the fill is the same color as the outline (the default), it follows the outline. A different fill stays as chosen.
    const linked = patch.color !== undefined && freeStyle.fill !== undefined && freeStyle.fill === freeStyle.color ? { fill: patch.color } : {};
    const full = { ...patch, ...linked };
    setFreeStyle((style) => ({ ...style, ...full }));
    if (selectedStrokeId) { const id = selectedStrokeId; changeStrokes("ציור חופשי", (current) => current.map((item) => item.id === id ? { ...item, ...full } : item)); }
  };
  // Freeform shape (Office "צורה חופשית"): each click adds a point. A click on the first point, or Enter / a double click, ends it;
  // a click on the first point closes it (it can then be filled). Shapes with fewer than 2 points are dropped.
  const finishPolygon = (close: boolean) => {
    const stroke = liveStroke;
    setLiveStroke(undefined); setPolygonCursor(undefined); setDrawingAid(undefined);
    if (!stroke) return;
    let points = stroke.points.filter((point, index, all) => index === 0 || Math.hypot(point.x - all[index - 1].x, point.y - all[index - 1].y) > 1e-9);
    // Closing by a double click on the first point: the clicks that landed on it are not corners, so drop them.
    if (close) {
      const first = points[0];
      while (points.length > 1 && Math.hypot(points[points.length - 1].x - first.x, points[points.length - 1].y - first.y) <= 10 / cellSize) points = points.slice(0, -1);
    }
    if (points.length < 2) { setStatus("צורה חופשית: נדרשות לפחות שתי נקודות."); return; }
    if ((draftContext.strokes ?? []).length >= FREE_STROKE_MAX_COUNT) { setStatus("הלוח מלא בציורים חופשיים. מחקו קווים כדי להמשיך."); return; }
    const closed = close && points.length >= 3;
    const shape: FreeStroke = { id: stroke.id, kind: stroke.kind, color: stroke.color, width: stroke.width, points, ...(stroke.dashed ? { dashed: true } : {}), ...(closed ? { closed: true } : {}), ...(closed && stroke.fill !== undefined ? { fill: stroke.fill } : {}) };
    changeStrokes("צורה חופשית", (current) => [...current, shape]);
    setSelectedStrokeId(shape.id);
    setStatus(`${closed ? "הצורה נסגרה" : "הקו הפתוח נשמר"}. אפשר לתקן: גררו עיגול כדי להזיז פינה, עיגול קטן כדי להוסיף פינה, ריבוע כדי לשנות גודל.`);
  };
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => { const on = Boolean(document.fullscreenElement); setIsFullscreen(on); if (on) setActiveRibbonTab("home"); };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  // Note 2: full-screen board. Some hosts refuse it; then we only say so.
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setStatus("מסך מלא אינו זמין בחלון הזה.");
    }
  };
  const [showRunNumbers, setShowRunNumbers] = useState(true);
  /** A short visible answer to a copy; it goes away by itself. */
  const [copyNotice, setCopyNotice] = useState<string>();
  useEffect(() => {
    if (!copyNotice) return;
    const timer = window.setTimeout(() => setCopyNotice(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [copyNotice]);
  const [showTextDiagramExperiment, setShowTextDiagramExperiment] = useState(false);
  const [showRecentDrafts, setShowRecentDrafts] = useState(false);
  const [recentDrafts, setRecentDrafts] = useState<StoredDraft[]>([]);
  const [previousDraftSaved, setPreviousDraftSaved] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [cellSize, setCellSize] = useState(DEFAULT_CELL_SIZE);
  const shownHandles = canEditShapes && selectedStroke ? strokeHandles(strokeEdit ?? selectedStroke, cellSize, offset) : [];
  const [status, setStatus] = useState("לחצו על משבצת כדי להתחיל לצייר");
  // Ribbon "חלוקת משבצת": the next click on a drawing cell opens the subdivision dialog (note 12).
  const [subdividePicking, setSubdividePicking] = useState(false);
  // Manual counting editor for one cell of the grabbed drawing (D-091).
  const [countEditMode, setCountEditMode] = useState(false);
  const [countEditor, setCountEditor] = useState<{ cell: Point; left: number; top: number }>();
  const keyActionsRef = useRef<{ moveSelectedArea: (dx: number, dy: number) => void }>({ moveSelectedArea: () => undefined });

  useEffect(() => {
    const refreshBackupStatus = () => setBackupStatus(getBackupReminderStatus());
    window.addEventListener("notebook-backup-status-change", refreshBackupStatus);
    return () => window.removeEventListener("notebook-backup-status-change", refreshBackupStatus);
  }, []);

  const camera: Camera = { offsetX: offset.x, offsetY: offset.y, cellSize };
  const cellList = useMemo(() => [...cells.values()], [cells]);
  // Diagonals (D-126): where a diagonal meets a wall the wall cell is a corner, so counting uses `countedCells`.
  const boardOverlays = useMemo(() => [...(draftContext.overlayCells ?? []), ...diagonalPreview], [draftContext.overlayCells, diagonalPreview]);
  const diagonalAnalysis = useMemo(() => analyzeDiagonals(cellList, boardOverlays), [cellList, boardOverlays]);
  const countedCells = diagonalAnalysis.effectiveCells;
  const horizontalRuns = useMemo(() => computeRuns(countedCells, "horizontal"), [countedCells]);
  const verticalRuns = useMemo(() => computeRuns(countedCells, "vertical"), [countedCells]);
  const runLabels = useMemo(() => layoutRunLabels(horizontalRuns, verticalRuns, countedCells), [countedCells, horizontalRuns, verticalRuns]);
  useEffect(() => { if (!selectedArea) setLoneStrokeIds([]); }, [selectedArea]);
  // Diagonals saved before D-126 are rebuilt once as strokes between cell centres, so they join walls like new ones.
  useEffect(() => {
    const overlays = draftContext.overlayCells;
    if (!overlays?.length) return;
    const upgraded = upgradeLegacyDiagonals(cellList, overlays);
    if (upgraded.length !== overlays.length || upgraded.some((piece, index) => piece !== overlays[index])) setDraftContext((current) => ({ ...current, overlayCells: upgraded }));
  }, [cellList, draftContext.overlayCells]);
  // Lechis from before D-167 (a whole cell, or standing on the narrow end) are laid on their wall.
  useEffect(() => {
    if (dragRef.current) return;
    const upgrade = upgradeLechis(cellsRef.current, diagonalAnalysis, () => crypto.randomUUID());
    if (!upgrade.cellKeys.length && !upgrade.pieceIds.size) return;
    if (upgrade.cellKeys.length) {
      const next = new Map(cellsRef.current);
      for (const key of upgrade.cellKeys) next.delete(key);
      updateCells(next);
    }
    setDraftContext((current) => ({ ...current, overlayCells: [...(current.overlayCells ?? []).filter((item) => !upgrade.pieceIds.has(item.id)), ...upgrade.pieces] }));
  }, [cellList, draftContext.overlayCells]);
  /** The diagonals of the selected drawing(s): those joined to the selected walls, and those selected directly. */
  const selectedStrokeIds = useMemo(() => selectedArea ? [...new Set([...strokesOfDrawings(cellList, draftContext.overlayCells ?? [], selectedArea), ...loneStrokeIds])] : [], [cellList, draftContext.overlayCells, loneStrokeIds, selectedArea]);
  const selectedPieceIds = useMemo(() => new Set(piecesOfStrokes(draftContext.overlayCells ?? [], selectedStrokeIds).map((piece) => piece.id)), [draftContext.overlayCells, selectedStrokeIds]);
  const drawingSummary = useMemo(() => summarizeDrawings(selectedArea ?? [], draftContext.overlayCells ?? [], cellList, loneStrokeIds), [selectedArea, draftContext.overlayCells, cellList, loneStrokeIds]);
  const noteOwnership = useMemo(() => commentOwnership(cellList, draftContext.annotations ?? []), [cellList, draftContext.annotations]);
  /** Which part of the multi-drawing card on the board every cell belongs to (matched by shared cells). */
  const partByCell = useMemo(() => {
    const result = new Map<string, { explanationId: string; index: number; total: number; title: string }>();
    if (!cardContext.parts.length) return result;
    const drawings = splitBoardIntoDrawings({ cells: cellList, overlayCells: draftContext.overlayCells ?? [], annotations: [] });
    const matched = matchDrawingsToParts(drawings, cardContext.parts);
    drawings.forEach((drawing, drawingIndex) => {
      const explanationId = matched[drawingIndex];
      if (!explanationId) return;
      const info = { explanationId, index: cardContext.parts.findIndex((part) => part.explanationId === explanationId), total: cardContext.parts.length, title: cardContext.titles.get(explanationId) ?? "" };
      for (const key of drawing.cellKeys) result.set(key, info);
    });
    return result;
  }, [cardContext, cellList, draftContext.overlayCells]);
  const selectedOverrides = selectedArea?.filter((cell) => cell.count).length ?? 0;
  const cornerKeys = useMemo(() => cornerCellKeys(countedCells), [countedCells]);
  const openCornerKeys = useMemo(() => openCornerCellKeys(countedCells), [countedCells]);
  const rectangleOutlines = useMemo(() => findRectangleOutlines(cellList), [cellList]);
  const canvasScrollRange = useMemo(() => {
    const points = [
      ...cellList.map(({ x, y }) => ({ x, y })),
      ...(draftContext.overlayCells ?? []).map(({ x, y }) => ({ x: Math.floor(x), y: Math.floor(y) })),
      ...(draftContext.annotations ?? []).map(({ x, y }) => ({ x: Math.floor(x), y: Math.floor(y) })),
    ];
    const viewWidth = canvasSize.width / cellSize; const viewHeight = canvasSize.height / cellSize;
    if (!points.length) {
      const centerX = -offset.x / cellSize; const centerY = -offset.y / cellSize;
      const halfWidth = Math.max(20, viewWidth / 2); const halfHeight = Math.max(20, viewHeight / 2);
      return { minX: centerX - halfWidth, maxX: centerX + halfWidth, minY: centerY - halfHeight, maxY: centerY + halfHeight, x: centerX, y: centerY };
    }
    const minCellX = Math.min(...points.map((point) => point.x)); const maxCellX = Math.max(...points.map((point) => point.x));
    const minCellY = Math.min(...points.map((point) => point.y)); const maxCellY = Math.max(...points.map((point) => point.y));
    const edgeX1 = minCellX - 2; const edgeX2 = maxCellX + 1 - viewWidth + 2;
    const edgeY1 = minCellY - 2; const edgeY2 = maxCellY + 1 - viewHeight + 2;
    const centerX = -offset.x / cellSize; const centerY = -offset.y / cellSize;
    const minX = Math.min(edgeX1, edgeX2, centerX - viewWidth / 2 - 20); const maxX = Math.max(edgeX1, edgeX2, centerX + viewWidth / 2 + 20);
    const minY = Math.min(edgeY1, edgeY2, centerY - viewHeight / 2 - 20); const maxY = Math.max(edgeY1, edgeY2, centerY + viewHeight / 2 + 20);
    return { minX, maxX, minY, maxY, x: Math.max(minX, Math.min(maxX, -offset.x / cellSize)), y: Math.max(minY, Math.min(maxY, -offset.y / cellSize)) };
  }, [canvasSize.height, canvasSize.width, cellList, cellSize, draftContext.annotations, draftContext.overlayCells, offset.x, offset.y]);

  const updateCells = useCallback((next: Map<string, CellRecord>) => {
    cellsRef.current = next;
    setCells(next);
  }, []);

  /** The diagonals and texts as last rendered, for actions that change only cells. */
  const layersRef = useRef<CanvasLayerState>({ overlayCells: [], annotations: [] });
  layersRef.current = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
  const commitAction = useCallback((label: string, cellChanges: CellChange[], layers?: { before: CanvasLayerState; after: CanvasLayerState }) => {
    let changes = cellChanges;
    let layerChange = layers;
    // There is no lechi without an omed: one left alone goes in the same undo step (D-164).
    const after = layers?.after ?? layersRef.current;
    const orphans = orphanLechis(cellsRef.current, after.overlayCells);
    if (orphans.cellKeys.length) {
      const remaining = new Map(cellsRef.current);
      const merged = new Map(changes.map((change) => [change.key, change]));
      for (const key of orphans.cellKeys) {
        const before = merged.has(key) ? merged.get(key)!.before : remaining.get(key);
        merged.set(key, { key, before, after: undefined });
        remaining.delete(key);
      }
      changes = [...merged.values()];
      updateCells(remaining);
    }
    if (orphans.overlayIds.size) {
      const kept = (items: OverlayCell[]) => items.filter((item) => !orphans.overlayIds.has(item.id));
      layerChange = { before: layers?.before ?? layersRef.current, after: { ...after, overlayCells: kept(after.overlayCells) } };
      setDraftContext((current) => ({ ...current, overlayCells: kept(current.overlayCells ?? []) }));
    }
    const next = recordAction(historyRef.current, { label, changes, ...(layerChange ? { layersBefore: layerChange.before, layersAfter: layerChange.after } : {}) });
    historyRef.current = next;
    setHistory(next);
  }, [updateCells]);

  /** Must be called whenever a different drawing takes over the board. */
  const beginBoard = useCallback(() => {
    boardSessionRef.current += 1;
    sequenceSessionRef.current = null;
    sequenceGroupRef.current = null;
    historyRef.current = EMPTY_HISTORY;
    setHistory(EMPTY_HISTORY);
    setSelectedArea(undefined);
    setSelectedStrokeId(undefined);
  }, []);

  const applyHistory = useCallback((direction: "undo" | "redo") => {
    if ((direction === "undo" ? historyRef.current.past : historyRef.current.future).length === 0) {
      setStatus(direction === "undo" ? "אין פעולה לבטל" : "אין פעולה לשחזר");
      return;
    }
    const result = direction === "undo"
      ? undo(historyRef.current, cellsRef.current, { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [], strokes: draftContext.strokes ?? [] })
      : redo(historyRef.current, cellsRef.current, { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [], strokes: draftContext.strokes ?? [] });
    historyRef.current = result.history;
    setHistory(result.history);
    updateCells(result.cells);
    if (result.layers) setDraftContext((current) => ({ ...current, ...result.layers }));
    setSelectedArea(undefined);
    setStatus(direction === "undo" ? "הפעולה בוטלה" : "הפעולה שוחזרה");
  }, [draftContext.annotations, draftContext.overlayCells, draftContext.strokes, updateCells]);

  /**
   * What goes with a drawing besides its wall cells: its diagonals, whole (D-126), and the texts inside the
   * frame around it. `strokeIds` default to the diagonals joined to the given walls.
   */
  const drawingLayers = useCallback((area: readonly CellRecord[], strokeIds?: readonly string[]) => {
    const overlays = draftContext.overlayCells ?? [];
    const strokes = strokeIds ?? strokesOfDrawings([...cellsRef.current.values()], overlays, area);
    const pieces = piecesOfStrokes(overlays, strokes);
    const boxes = [...area.map((item) => ({ x: item.x, y: item.y })), ...pieces.map((item) => ({ x: Math.floor(item.x), y: Math.floor(item.y) }))];
    const minX = Math.min(...boxes.map((item) => item.x)); const maxX = Math.max(...boxes.map((item) => item.x + 1));
    const minY = Math.min(...boxes.map((item) => item.y)); const maxY = Math.max(...boxes.map((item) => item.y + 1));
    const annotations = (draftContext.annotations ?? []).filter((item) => item.x >= minX && item.x <= maxX && item.y >= minY && item.y <= maxY);
    return { strokeIds: [...strokes], pieceIds: new Set(pieces.map((item) => item.id)), pieces, annotationIds: new Set(annotations.map((item) => item.id)), annotations };
  }, [draftContext.annotations, draftContext.overlayCells]);

  const deleteSelectedArea = useCallback((area: CellRecord[] | undefined = selectedArea, strokeIds: readonly string[] | undefined = area === selectedArea ? selectedStrokeIds : undefined) => {
    if (!area) return;
    const next = new Map(cellsRef.current);
    const changes: CellChange[] = [];
    for (const selectedCell of area) {
      const key = cellKey({ x: selectedCell.x, y: selectedCell.y });
      const before = next.get(key);
      if (!before) continue;
      changes.push({ key, before });
      next.delete(key);
    }
    const layers = drawingLayers(area, strokeIds);
    const layersBefore = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
    const layersAfter = {
      overlayCells: layersBefore.overlayCells.filter((item) => !layers.pieceIds.has(item.id)),
      annotations: layersBefore.annotations.filter((item) => !layers.annotationIds.has(item.id)),
    };
    const layersChanged = layersBefore.overlayCells.length !== layersAfter.overlayCells.length || layersBefore.annotations.length !== layersAfter.annotations.length;
    if (changes.length > 0 || layersChanged) {
      updateCells(next);
      if (layersChanged) setDraftContext((current) => ({ ...current, ...layersAfter }));
      commitAction("מחיקת שטח", changes, layersChanged ? { before: layersBefore, after: layersAfter } : undefined);
    }
    setSelectedArea(undefined);
    setStatus(layers.strokeIds.length ? `הציור נמחק (${changes.length} משבצות ו-${layers.strokeIds.length} אלכסונים)` : `השטח נמחק (${changes.length} משבצות)`);
  }, [commitAction, draftContext.annotations, draftContext.overlayCells, drawingLayers, selectedArea, selectedStrokeIds, updateCells]);

  const copySelectedArea = useCallback((sourceCells: CellRecord[] | undefined = selectedArea, strokeIds: readonly string[] | undefined = sourceCells === selectedArea ? selectedStrokeIds : undefined) => {
    if (!sourceCells) return;
    const layers = drawingLayers(sourceCells, strokeIds);
    if (!sourceCells.length && !layers.pieces.length) return;
    try {
      localStorage.setItem(CANVAS_CLIPBOARD_KEY, JSON.stringify({ cells: sourceCells, overlayCells: layers.pieces, annotations: layers.annotations } satisfies CanvasClipboardData));
      setHasCanvasClipboard(true);
      setStatus(`הועתק ציור עם ${sourceCells.length} משבצות, ${layers.strokeIds.length} אלכסונים ו-${layers.annotations.length} תוויות. אפשר לעבור לציור אחר ולהדביק.`);
    } catch { setStatus("העתקת הציור נכשלה בדפדפן הזה."); }
  }, [drawingLayers, selectedArea, selectedStrokeIds]);

  const cutSelectedArea = useCallback((area: CellRecord[] | undefined = selectedArea, strokeIds: readonly string[] | undefined = area === selectedArea ? selectedStrokeIds : undefined) => {
    if (!area) return;
    copySelectedArea(area, strokeIds);
    deleteSelectedArea(area, strokeIds);
    setStatus("השטח הועבר ללוח המקומי. בחרו מקום והדביקו אותו.");
  }, [copySelectedArea, deleteSelectedArea, selectedArea, selectedStrokeIds]);

  /**
   * The chosen drawings, or the whole board when nothing is chosen, as a picture for Word and other programs (D-172).
   * `alongside`: part of an ordinary copy, which also works inside the notebook, so nothing is downloaded if the browser refuses.
   */
  const copyPicture = async (area: CellRecord[] | undefined = selectedArea, strokeIds: readonly string[] = area === selectedArea ? selectedStrokeIds : [], alongside = false) => {
    const board = { cells: cellList, overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [], strokes: draftContext.strokes ?? [] };
    let drawing = board;
    if (area) {
      const layers = drawingLayers(area, strokeIds);
      const keys = new Set(area.map(cellKey));
      // Free drawing is not part of a selection, but what is drawn on the chosen drawing belongs in its picture.
      const strokes = splitBoardIntoDrawings(board).filter((item) => item.cells.some((cell) => keys.has(cellKey(cell))) || item.overlayCells.some((piece) => layers.pieceIds.has(piece.id))).flatMap((item) => item.strokes ?? []);
      drawing = { cells: area, overlayCells: layers.pieces, annotations: layers.annotations, strokes };
    }
    if (!drawing.cells.length && !drawing.overlayCells.length && !drawing.annotations.length && !drawing.strokes.length) { setCopyNotice("הלוח ריק, אין מה להעתיק."); return; }
    try {
      const result = await copyDrawingAsPicture({ ...drawing, title: draftContext.title, showDimensions: showRunNumbers, downloadIfBlocked: !alongside });
      if (alongside) setCopyNotice(result === "copied" ? "הציור הועתק. אפשר להדביק אותו כאן בלוח, או כתמונה ב-Word." : "הציור הועתק להדבקה כאן בלוח. הדפדפן לא אפשר להעתיק אותו כתמונה.");
      else setCopyNotice(result === "copied" ? `${area ? "הציור שנבחר הועתק" : "כל הלוח הועתק"} כתמונה. אפשר להדביק ב-Word.` : "הדפדפן חסם את ההעתקה, ולכן התמונה ירדה כקובץ PNG.");
    } catch (error) { setCopyNotice(error instanceof Error ? error.message : "העתקת התמונה נכשלה."); }
  };
  const copyBoth = (area: CellRecord[] | undefined = selectedArea, strokeIds: readonly string[] = selectedStrokeIds) => {
    copySelectedArea(area, strokeIds);
    void copyPicture(area, strokeIds, true);
  };

  useEffect(() => startFeedbackAutoSend(undefined, isOtzariaHost() ? "otzaria" : "browser"), []);

  useEffect(() => {
    let active = true;
    void (async () => {
      let draft = await loadActiveDraft();
      if (isOtzariaHost()) {
        try {
          const localBackup = await createNotebookBackup(draft?.cells ?? [], { explanationId: draft?.explanationId, baseGeometryId: draft?.baseGeometryId, title: draft?.title, explanation: draft?.explanation, overlayCells: draft?.overlayCells, annotations: draft?.annotations, saveMode: draft?.saveMode, strokes: draft?.strokes });
          const localDrafts = localBackup.drafts ?? [];
          const activeDraftIndex = localDrafts.findIndex((item) => item.id === "active-board");
          if (activeDraftIndex >= 0 && draft) localDrafts[activeDraftIndex] = { ...localDrafts[activeDraftIndex]!, updatedAt: draft.updatedAt };
          localBackup.drafts = localDrafts;
          const hostBackup = await loadOtzariaBackup();
          const hostDrafts = hostBackup?.drafts ?? [];
          const hasLocalContent = localBackup.geometries.length > 0 || localBackup.explanations.length > 0 || localBackup.collections.length > 0 || localDrafts.some((item) => item.id !== "active-board" || item.cells.length > 0 || Boolean(item.title?.trim() || item.explanation?.trim() || item.overlayCells?.length || item.annotations?.length || item.strokes?.length));
          const latestLocalChange = Math.max(0, ...localDrafts.map((item) => Date.parse(item.updatedAt) || 0), ...localBackup.explanations.map((item) => Date.parse(item.updatedAt) || 0), ...localBackup.collections.map((item) => Date.parse(item.updatedAt) || 0));
          const latestHostChange = hostBackup ? Math.max(0, ...hostDrafts.map((item) => Date.parse(item.updatedAt) || 0), ...hostBackup.explanations.map((item) => Date.parse(item.updatedAt) || 0), ...hostBackup.collections.map((item) => Date.parse(item.updatedAt) || 0)) : 0;
          if (hostBackup && hasLocalContent && latestLocalChange > latestHostChange) {
            await saveOtzariaBackup(localBackup);
            setFolderSyncStatus("נשמרו הנתונים המקומיים הקיימים באחסון אוצריא.");
          } else if (hostBackup) {
            replacingFolderDataRef.current = true;
            try { await replaceNotebookWithBackup(hostBackup); }
            finally { replacingFolderDataRef.current = false; }
            draft = await loadActiveDraft();
            setFolderSyncStatus("הנתונים נטענו מאוצריא.");
          } else {
            await saveOtzariaBackup(localBackup);
            setFolderSyncStatus("הנתונים נשמרו באחסון הפרטי של אוצריא.");
          }
          pluginStorageReadyRef.current = true;
          setFolderSyncError("");
        } catch (error) {
          pluginStorageReadyRef.current = false;
          setFolderSyncError(error instanceof Error ? error.message : "שמירה באוצריא נכשלה.");
          setFolderSyncStatus("הטיוטה המקומית נשארה זמינה, אך הגיבוי באוצריא לא הסתנכרן.");
          setStatus("לא הצלחנו להתחבר לאחסון של אוצריא. הציורים נשמרים במחשב הזה; כדאי לרענן את התוסף או לייצא גיבוי.");
        }
      } else {
        try {
          const settings = await getLocalDataFolder();
          if (!active) return;
          setDataFolder(settings);
          const folder = await reconcileWithFolder();
          if (folder.take) {
            replacingFolderDataRef.current = true;
            try { await replaceNotebookWithBackup(folder.take); }
            finally { replacingFolderDataRef.current = false; }
            draft = await loadActiveDraft();
            await rememberFolderSync(folder.revision, await storedNotebookBackup());
          }
          folderRevisionRef.current = folder.revision;
          setFolderSyncStatus(folder.take ? "הנתונים נטענו מתיקיית המחברת." : "הנתונים נשמרו בתיקיית המחברת.");
          if (folder.kept) setFolderNotice({ text: KEPT_COPY_MESSAGE });
          else if (folder.pushed) setStatus("ציורים שלא הספיקו להישמר בתיקייה נשמרו בה עכשיו.");
          folderReadyRef.current = true;
        } catch (error) {
          folderReadyRef.current = false;
          setFolderSyncError(error instanceof Error ? error.message : "החיבור לתיקיית הנתונים נכשל.");
          setFolderSyncStatus("הנתונים עדיין זמינים באחסון המקומי של הדפדפן.");
          setFolderNotice({ text: "אין חיבור לתיקיית הנתונים. הציורים נשמרים בינתיים רק בדפדפן הזה." });
        }
      }
      if (!active) return;
      const restored = new Map((draft?.cells ?? []).map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell]));
      updateCells(restored);
      setDraftContext({ explanationId: draft?.explanationId, baseGeometryId: draft?.baseGeometryId, title: draft?.title ?? "", explanation: draft?.explanation ?? "", overlayCells: draft?.overlayCells ?? [], strokes: draft?.strokes ?? [], annotations: draft?.annotations ?? [], saveMode: draft?.saveMode });
      if (draft?.explanationId) void loadLibrary().then((library) => {
        const saved = library.explanations.find((item) => item.id === draft.explanationId);
        if (saved) setDraftContext((current) => ({ ...current, title: current.title || saved.title, explanation: current.explanation || saved.content }));
      }).catch(() => undefined);
      setLoaded(true);
      setSaveState("saved");
      void requestPersistentStorage().catch(() => false);
    })().catch((error: unknown) => {
      if (!active) return;
      draftLoadFailedRef.current = true;
      setLoaded(true);
      setSaveState("error");
      setStatus(error instanceof Error ? error.message : "טעינת הטיוטה נכשלה");
    });
    return () => { active = false; };
  }, [updateCells]);

  useEffect(() => {
    if (!loaded) return;
    if (draftLoadFailedRef.current) {
      if (cells.size === 0 && !draftContext.title && !draftContext.explanation && !draftContext.overlayCells?.length && !draftContext.annotations?.length && !draftContext.strokes?.length) return;
      draftLoadFailedRef.current = false;
    }
    setSaveState("saving");
    const timer = window.setTimeout(() => {
      void saveActiveDraft([...cells.values()], draftContext).then(() => setSaveState("saved")).catch((error: unknown) => {
        setSaveState("error");
        setStatus(error instanceof Error ? error.message : "שמירת הטיוטה נכשלה");
      });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [cells, draftContext, loaded]);

  useEffect(() => {
    if (!loaded) return;
    const persistFolderSnapshot = () => {
      if (replacingFolderDataRef.current || (!folderReadyRef.current && !(isOtzariaHost() && pluginStorageReadyRef.current))) return;
      window.clearTimeout(folderWriteTimerRef.current);
      folderWriteTimerRef.current = window.setTimeout(() => {
        folderWriteChainRef.current = folderWriteChainRef.current.then(async () => {
          if (replacingFolderDataRef.current || (!isOtzariaHost() && !folderReadyRef.current)) return false;
          const draft = await loadActiveDraft();
          const backup = await createNotebookBackup(draft?.cells ?? [...cellsRef.current.values()], { explanationId: draft?.explanationId, baseGeometryId: draft?.baseGeometryId, title: draft?.title, explanation: draft?.explanation, overlayCells: draft?.overlayCells, annotations: draft?.annotations, saveMode: draft?.saveMode, strokes: draft?.strokes });
          if (isOtzariaHost()) await saveOtzariaBackup(backup);
          else {
            const saved = await writeSharedFolderBackup(backup, folderRevisionRef.current);
            folderRevisionRef.current = saved.revision;
            await rememberFolderSync(saved.revision, backup);
          }
          return true;
        }).then((saved) => {
          if (!saved) return;
          setFolderNotice((current) => current?.untilSaved ? undefined : current);
          setFolderSyncStatus(isOtzariaHost() ? "נשמר באוצריא." : "נשמר בתיקיית הנתונים.");
          setFolderSyncError("");
        }).catch((error: unknown) => {
          // In Otzaria the next change tries again; stopping here would leave the rest of the session without a copy (D-151).
          if (isOtzariaHost()) setStatus("השמירה באוצריא נכשלה. הציור שמור במחשב הזה, וננסה שוב בשינוי הבא.");
          else if (error instanceof FolderConflictError) {
            folderReadyRef.current = false;
            setFolderNotice({ text: "המחברת השתנתה בחלון או בדפדפן אחר, ולכן השינויים כאן נשמרים רק בדפדפן הזה. סגרו את החלון האחר ורעננו; עותק של השינויים יישמר." });
          } else setFolderNotice({ text: "השמירה בתיקיית הנתונים נכשלה. הציור שמור בדפדפן הזה, וננסה שוב בשינוי הבא.", untilSaved: true });
          setFolderSyncError(error instanceof Error ? error.message : "שמירה בתיקיית הנתונים נכשלה.");
          setFolderSyncStatus(isOtzariaHost() ? "העריכה נשמרה מקומית, אך לא באוצריא." : "העריכה נשמרה בדפדפן, אך לא בתיקייה המשותפת.");
        });
      }, 700);
    };
    window.addEventListener("notebook-backup-status-change", persistFolderSnapshot);
    return () => {
      window.removeEventListener("notebook-backup-status-change", persistFolderSnapshot);
      window.clearTimeout(folderWriteTimerRef.current);
    };
  }, [draftContext, loaded]);

  useEffect(() => {
    if (!loaded) return;
    const flush = () => { if (!draftLoadFailedRef.current) void saveActiveDraft([...cellsRef.current.values()], draftContextRef.current).catch(() => undefined); };
    const onVisibilityChange = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [draftContext, loaded]);

  // After loading, open the board on the drawing itself rather than on world
  // origin: a drawing made in a larger window could otherwise be off-screen and
  // look lost.
  const centeredOnLoadRef = useRef(false);
  useEffect(() => {
    if (!loaded || centeredOnLoadRef.current || canvasSize.width === 0 || canvasSize.height === 0) return;
    centeredOnLoadRef.current = true;
    const list = [...cellsRef.current.values()];
    if (!list.length) return;
    const minX = Math.min(...list.map((cell) => cell.x)); const maxX = Math.max(...list.map((cell) => cell.x + 1));
    const minY = Math.min(...list.map((cell) => cell.y)); const maxY = Math.max(...list.map((cell) => cell.y + 1));
    setOffset({ x: canvasSize.width / 2 - (minX + maxX) / 2 * cellSize, y: canvasSize.height / 2 - (minY + maxY) / 2 * cellSize });
  }, [canvasSize.height, canvasSize.width, cellSize, loaded]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setCanvasSize({ width, height });
      if (!initializedCameraRef.current && width > 0 && height > 0) {
        initializedCameraRef.current = true;
        setOffset({ x: width / 2, y: height / 2 });
      }
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [showLibrary]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // While a window is open the keys belong to it: Delete or an arrow there must not change the board behind it.
      if (showLibrary || document.querySelector(".modal-overlay, [aria-modal='true']")) return;
      const target = event.target;
      if (isTextEntryTarget(target)) return;
      // Letter shortcuts use the physical key (event.code), so Ctrl+Z works on a Hebrew layout too, where event.key is "ז".
      const key = event.code.startsWith("Key") ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "c" && selectedArea) { event.preventDefault(); copyBoth(); return; }
      if ((event.ctrlKey || event.metaKey) && key === "x" && selectedArea) { event.preventDefault(); cutSelectedArea(); return; }
      if ((event.ctrlKey || event.metaKey) && key === "v" && hasCanvasClipboard) { event.preventDefault(); setTool("paste"); setStatus("לחצו בלוח כדי למקם את הציור שהועתק."); return; }
      // While a shape is being clicked out, undo and Backspace take back its last point (D-168).
      if (liveStroke && tool === "free" && freeShape === "polygon" && (event.key === "Backspace" || ((event.ctrlKey || event.metaKey) && !event.shiftKey && key === "z"))) {
        event.preventDefault();
        dropLastPolygonPoint();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();
        applyHistory(event.shiftKey ? "redo" : "undo");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "y") {
        event.preventDefault();
        applyHistory("redo");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "a" && cellsRef.current.size > 0) {
        event.preventDefault();
        setTool("select");
        setSelectedArea([...cellsRef.current.values()]);
        setStatus(`נבחרו כל ${cellsRef.current.size} המשבצות בלוח.`);
        return;
      }
      // A freeform shape in progress: Enter ends it as an open line, Esc drops it.
      if (liveStroke && tool === "free" && freeShape === "polygon") {
        // Esc and Enter finish the line as it is (open); a single click is not enough to be a shape, so it is dropped.
        if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault();
          if (liveStroke.points.length >= 2) finishPolygon(false);
          else { setLiveStroke(undefined); setPolygonCursor(undefined); setStatus("הצורה בוטלה."); }
          return;
        }
      }
      if ((event.key === "Delete" || event.key === "Backspace") && canEditShapes && selectedStroke && activePoint !== undefined && !selectedArea) {
        event.preventDefault();
        deleteStrokePoint(selectedStroke, activePoint);
        return;
      }
      if (event.key === "Escape" && activePoint !== undefined) { setActivePoint(undefined); return; }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedStrokeId && !selectedArea) {
        event.preventDefault();
        const id = selectedStrokeId;
        changeStrokes("ציור חופשי", (current) => current.filter((item) => item.id !== id));
        setSelectedStrokeId(undefined); setStatus("הציור החופשי נמחק.");
        return;
      }
      if (event.key === "Escape" && selectedStrokeId) { setSelectedStrokeId(undefined); return; }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedArea) {
        event.preventDefault();
        deleteSelectedArea();
        return;
      }
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (arrow && selectedArea && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        keyActionsRef.current.moveSelectedArea(arrow[0]!, arrow[1]!);
        return;
      }
      if (event.key === "Escape" && (countEditor || countEditMode)) {
        event.preventDefault();
        if (countEditor) setCountEditor(undefined); else setCountEditMode(false);
        return;
      }
      if (event.key === "Escape" && selectedArea) {
        event.preventDefault();
        setSelectedArea(undefined);
        setStatus("בחירת השטח בוטלה");
        return;
      }
      if (event.key === "Escape" && tool !== "quick") {
        event.preventDefault();
        setTool("quick");
        setCourtyardBounds(undefined);
        setSelectionPreview(undefined);
        setDiagonalPreview([]);
        setStatus("חזרה לכלי ההחלפה המהירה");
        return;
      }
      if (event.code === "Space" && !(target instanceof HTMLButtonElement)) {
        spaceRef.current = true;
        event.preventDefault();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") spaceRef.current = false;
    };
    const onBlur = () => { spaceRef.current = false; };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [applyHistory, copySelectedArea, countEditMode, countEditor, cutSelectedArea, deleteSelectedArea, hasCanvasClipboard, selectedArea, selectedStrokeId, showLibrary, tool, changeStrokes, liveStroke, freeShape, finishPolygon, activePoint, selectedStroke, canEditShapes]);

  // Leaving the freeform shape (another tool, or another shape kind) drops the unfinished shape.
  useEffect(() => {
    if (!(tool === "free" && freeShape === "polygon")) { setLiveStroke(undefined); setPolygonCursor(undefined); setDrawingAid(undefined); }
  }, [tool, freeShape]);

  useEffect(() => {
    if (selectedArea) return;
    setCountEditMode(false);
    setCountEditor(undefined);
  }, [selectedArea]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || canvasSize.width === 0 || canvasSize.height === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvasSize.width * dpr);
    canvas.height = Math.round(canvasSize.height * dpr);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, canvasSize.width, canvasSize.height);

    const startX = Math.floor(-offset.x / cellSize) - 1;
    const endX = Math.ceil((canvasSize.width - offset.x) / cellSize) + 1;
    const startY = Math.floor(-offset.y / cellSize) - 1;
    const endY = Math.ceil((canvasSize.height - offset.y) / cellSize) + 1;

    // Diagonals (D-126) go under the wall cells: where a diagonal leaves a wall at a sharp angle it slips
    // under the wall instead of being painted over it.
    for (const overlay of diagonalAnalysis.visible) {
      const centerX = overlay.x * cellSize + offset.x;
      const centerY = overlay.y * cellSize + offset.y;
      if (centerX < -cellSize * 2 || centerX > canvasSize.width + cellSize * 2 || centerY < -cellSize * 2 || centerY > canvasSize.height + cellSize * 2) continue;
      const type = CELL_TYPES.find((entry) => entry.id === overlay.typeId);
      if (!type) continue;
      const along = pieceLength(overlay) * cellSize;
      context.save();
      context.translate(centerX, centerY);
      context.rotate(overlay.angle);
      context.fillStyle = type.color;
      const across = cellSize * pieceThickness(overlay);
      context.fillRect(-along / 2, -across / 2, along, across);
      if (type.pattern === "dots") {
        context.fillStyle = "rgba(85, 95, 100, .62)";
        const dotStep = Math.max(5, cellSize * 0.32);
        for (let y = -cellSize / 2 + dotStep / 2; y < cellSize / 2; y += dotStep) for (let x = -along / 2 + dotStep / 2; x < along / 2; x += dotStep) {
          context.beginPath(); context.arc(x, y, Math.max(0.7, cellSize * 0.035), 0, Math.PI * 2); context.fill();
        }
      }
      context.strokeStyle = "#344858"; context.lineWidth = Math.max(1, cellSize * 0.035);
      context.strokeRect(-along / 2, -across / 2, along, across);
      context.restore();
    }

    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        const left = x * cellSize + offset.x;
        const top = y * cellSize + offset.y;
        const record = cells.get(cellKey({ x, y }));
        // A wall cell where a diagonal joins is painted as the mitred corner piece below.
        const isJoint = diagonalAnalysis.gridJointKeys.has(`${x},${y}`);
        for (const region of isJoint ? [] : record?.regions ?? []) {
          const type = CELL_TYPES.find((entry) => entry.id === region.typeId);
          if (!type) continue;
          const regionLeft = left + fractionValue(region.xStart) * cellSize;
          const regionTop = top + fractionValue(region.yStart) * cellSize;
          const regionWidth = (fractionValue(region.xEnd) - fractionValue(region.xStart)) * cellSize;
          const regionHeight = (fractionValue(region.yEnd) - fractionValue(region.yStart)) * cellSize;
          context.fillStyle = type.color;
          context.fillRect(regionLeft, regionTop, regionWidth, regionHeight);
          if (type.pattern === "dots") {
            context.fillStyle = "rgba(85, 95, 100, .58)";
              const dotStep = Math.max(5, cellSize * 0.32);
              const dotRadius = Math.max(0.7, cellSize * 0.035);
              for (let dotY = dotStep / 2; dotY < regionHeight; dotY += dotStep) {
              for (let dotX = dotStep / 2; dotX < regionWidth; dotX += dotStep) {
                context.beginPath();
                context.arc(regionLeft + dotX, regionTop + dotY, dotRadius, 0, Math.PI * 2);
                context.fill();
              }
            }
          }
        }
        if (isJoint) {
          // painted with the corner piece
        } else if (record && cornerKeys.has(`${x},${y}`)) {
          context.fillStyle = "#25292d";
          context.fillRect(left, top, cellSize, cellSize);
        } else if (record && openCornerKeys.has(`${x},${y}`)) {
          const inset = cellSize * 0.25;
          context.beginPath();
          context.moveTo(left + inset, top + inset);
          context.lineTo(left + cellSize - inset, top + cellSize - inset);
          context.moveTo(left + cellSize - inset, top + inset);
          context.lineTo(left + inset, top + cellSize - inset);
          context.strokeStyle = "rgba(65, 76, 82, .78)";
          context.lineWidth = Math.max(1.1, cellSize * 0.045);
          context.lineCap = "round";
          context.stroke();
        }
        if (record?.count && (record.count.horizontal || record.count.vertical)) {
          // Manual count override (D-091): small amber corner flag.
          const size = Math.max(5, cellSize * 0.32);
          context.beginPath();
          context.moveTo(left + cellSize - size, top);
          context.lineTo(left + cellSize, top);
          context.lineTo(left + cellSize, top + size);
          context.closePath();
          context.fillStyle = "#e0a100";
          context.fill();
        }
      }
    }

    if (tefachMode) drawTefachGrid(context, canvasSize, cellSize, offset);

    // Corners where diagonals meet a wall or each other (D-126): a mitred corner piece painted over both,
    // so the outside of the corner is one sharp point. Dark when it is an uncounted built corner.
    for (const joint of diagonalAnalysis.joints) {
      const record = joint.cellKey ? cells.get(joint.cellKey) : undefined;
      const dark = joint.cellKey ? cornerKeys.has(joint.cellKey) : jointIsBuiltCorner(joint);
      const typeId = joint.cellKey ? record?.regions[0]?.typeId : "open";
      const color = dark ? "#25292d" : CELL_TYPES.find((entry) => entry.id === typeId)?.color;
      if (!color) continue;
      context.beginPath();
      jointPolygon(joint).forEach((corner, index) => {
        const px = corner.x * cellSize + offset.x; const py = corner.y * cellSize + offset.y;
        if (index === 0) context.moveTo(px, py); else context.lineTo(px, py);
      });
      context.closePath();
      context.fillStyle = color;
      context.fill();
      if (!dark && (joint.cellKey ? openCornerKeys.has(joint.cellKey) : !joint.arms.every((arm) => arm.typeId === DOORFRAME || arm.typeId === BEAM))) {
        const cx = joint.vertex.x * cellSize + offset.x; const cy = joint.vertex.y * cellSize + offset.y; const inset = cellSize * 0.25;
        context.beginPath();
        context.moveTo(cx - inset, cy - inset); context.lineTo(cx + inset, cy + inset);
        context.moveTo(cx + inset, cy - inset); context.lineTo(cx - inset, cy + inset);
        context.strokeStyle = "rgba(65, 76, 82, .78)"; context.lineWidth = Math.max(1.1, cellSize * 0.045); context.lineCap = "round";
        context.stroke();
      }
    }

    // Beam (D-162): a thick dark-brown line along each run, above the cells.
    context.strokeStyle = BEAM_COLOR; context.lineWidth = cellSize * BEAM_WIDTH; context.lineCap = "butt";
    for (const line of beamLines(cellList, diagonalAnalysis)) {
      context.beginPath();
      context.moveTo(line.x1 * cellSize + offset.x, line.y1 * cellSize + offset.y);
      context.lineTo(line.x2 * cellSize + offset.x, line.y2 * cellSize + offset.y);
      context.stroke();
    }

    // Tzurat hapetach (D-133): the beam along each run and its posts, above the cells.
    const frames = doorframeShapes(cellList, diagonalAnalysis);
    context.strokeStyle = "#1f2a35"; context.fillStyle = "#1f2a35";
    context.lineWidth = Math.max(1.5, cellSize * FRAME_LINE_WIDTH); context.lineCap = "butt";
    for (const line of frames.lines) {
      context.beginPath();
      context.moveTo(line.x1 * cellSize + offset.x, line.y1 * cellSize + offset.y);
      context.lineTo(line.x2 * cellSize + offset.x, line.y2 * cellSize + offset.y);
      context.stroke();
    }
    for (const post of frames.posts) {
      context.beginPath();
      context.arc(post.x * cellSize + offset.x, post.y * cellSize + offset.y, Math.max(2.5, cellSize * FRAME_POST_RADIUS), 0, Math.PI * 2);
      context.fill();
    }

    for (const annotation of draftContext.annotations ?? []) {
      const x = annotation.x * cellSize + offset.x;
      const y = annotation.y * cellSize + offset.y;
      context.save();
      context.font = `${annotation.italic ? "italic " : ""}${annotation.bold ? "700 " : "400 "}${annotation.fontSize * cellSize / DEFAULT_CELL_SIZE}px ${textFontFamily(annotation.fontId)}`;
      context.fillStyle = annotation.color; context.textAlign = "left"; context.textBaseline = "top";
      const lines = annotation.text.split("\n");
      const lineHeight = annotation.fontSize * cellSize / DEFAULT_CELL_SIZE * 1.25;
      const textWidth = Math.max(0, ...lines.map((line) => context.measureText(line).width));
      if (annotation.isComment && tool !== "text" && hoveredNoteId !== annotation.id) {
        // Note 4: a floating note stays folded into a small icon until its drawing or the icon is hovered.
        const size = commentIconSize(cellSize);
        // Note 4: stronger outline and shadow so the folded note is easy to spot.
        context.shadowColor = "rgba(38, 53, 68, .35)"; context.shadowBlur = 4;
        context.fillStyle = "#fff4bd"; context.strokeStyle = "#8a6d12"; context.lineWidth = 1.6;
        context.beginPath(); context.roundRect(x, y, size, size, 3); context.fill(); context.stroke();
        context.beginPath(); context.moveTo(x + size * .22, y + size * .36); context.lineTo(x + size * .78, y + size * .36); context.moveTo(x + size * .22, y + size * .6); context.lineTo(x + size * .62, y + size * .6); context.strokeStyle = "#8a6d12"; context.stroke();
        context.restore();
        continue;
      }
      if (annotation.isComment) {
        context.shadowColor = "rgba(38, 53, 68, .25)"; context.shadowBlur = 8;
        context.fillStyle = "#fff4bd"; context.strokeStyle = "#d5b74b"; context.lineWidth = Math.max(1, cellSize / 48);
        context.beginPath(); context.roundRect(x - 7, y - 6, textWidth + 14, lines.length * lineHeight + 12, Math.max(3, cellSize / 10)); context.fill(); context.shadowBlur = 0; context.stroke();
      } else if (annotation.id === hoveredTextId && tool === "text") {
        context.fillStyle = "rgba(255, 193, 7, .2)"; context.fillRect(x - 5, y - 5, textWidth + 10, lines.length * lineHeight + 10);
        context.strokeStyle = "#d39b2a"; context.lineWidth = Math.max(1, cellSize / 48); context.strokeRect(x - 5, y - 5, textWidth + 10, lines.length * lineHeight + 10);
      }
      context.fillStyle = annotation.color;
      lines.forEach((line, index) => {
        const lineY = y + index * lineHeight;
        context.fillText(line, x, lineY);
        if (annotation.underline) { const width = context.measureText(line).width; context.beginPath(); context.moveTo(x, lineY + lineHeight * .92); context.lineTo(x + width, lineY + lineHeight * .92); context.lineWidth = Math.max(1, cellSize / 32); context.strokeStyle = annotation.color; context.stroke(); }
      });
      context.restore();
    }

    // Selected diagonals and their corners get the same frame as selected wall cells (D-126).
    const selectedShapes = [
      ...diagonalAnalysis.visible.filter((piece) => selectedPieceIds.has(piece.id)).map((piece) => pieceCorners(piece)),
      ...diagonalAnalysis.joints.filter((joint) => joint.arms.some((arm) => selectedStrokeIds.includes(arm.strokeId))).map((joint) => jointPolygon(joint)),
    ];
    for (const shape of selectedShapes) {
      const corners = shape.map((corner) => ({ x: corner.x * cellSize + offset.x, y: corner.y * cellSize + offset.y }));
      context.beginPath(); corners.forEach((corner, index) => index ? context.lineTo(corner.x, corner.y) : context.moveTo(corner.x, corner.y)); context.closePath();
      context.fillStyle = "rgba(120, 180, 230, .30)"; context.fill();
      context.strokeStyle = "#5aa0d8"; context.lineWidth = 2; context.stroke();
    }
    for (const selectedCell of selectedArea ?? []) {
      if (diagonalAnalysis.gridJointKeys.has(cellKey(selectedCell))) continue; // the mitred corner is framed above
      const left = selectedCell.x * cellSize + offset.x;
      const top = selectedCell.y * cellSize + offset.y;
      context.fillStyle = "rgba(49, 91, 120, .16)";
      context.fillRect(left + 1, top + 1, cellSize - 2, cellSize - 2);
      context.strokeStyle = "#315b78";
      context.lineWidth = 2;
      context.strokeRect(left + 2, top + 2, cellSize - 4, cellSize - 4);
    }

    if (selectionPreview) {
      const minX = Math.min(selectionPreview.startCell.x, selectionPreview.currentCell.x); const maxX = Math.max(selectionPreview.startCell.x, selectionPreview.currentCell.x);
      const minY = Math.min(selectionPreview.startCell.y, selectionPreview.currentCell.y); const maxY = Math.max(selectionPreview.startCell.y, selectionPreview.currentCell.y);
      const left = minX * cellSize + offset.x; const top = minY * cellSize + offset.y;
      context.fillStyle = "rgba(49, 91, 120, .1)"; context.fillRect(left, top, (maxX - minX + 1) * cellSize, (maxY - minY + 1) * cellSize);
      context.strokeStyle = "#315b78"; context.lineWidth = 2; context.setLineDash([6, 4]); context.strokeRect(left, top, (maxX - minX + 1) * cellSize, (maxY - minY + 1) * cellSize); context.setLineDash([]);
    }

    if (courtyardBounds) {
      const minX = Math.min(courtyardBounds.startCell.x, courtyardBounds.currentCell.x);
      const maxX = Math.max(courtyardBounds.startCell.x, courtyardBounds.currentCell.x);
      const minY = Math.min(courtyardBounds.startCell.y, courtyardBounds.currentCell.y);
      const maxY = Math.max(courtyardBounds.startCell.y, courtyardBounds.currentCell.y);
      const left = minX * cellSize + offset.x;
      const top = minY * cellSize + offset.y;
      const width = (maxX - minX + 1) * cellSize;
      const height = (maxY - minY + 1) * cellSize;
      context.save();
      context.fillStyle = "rgba(191, 107, 34, .13)";
      context.fillRect(left, top, width, height);
      context.strokeStyle = "#bf6b22";
      context.lineWidth = 3;
      context.setLineDash([8, 5]);
      context.strokeRect(left + 1.5, top + 1.5, width - 3, height - 3);
      context.restore();
      drawRunLabel(context, `${maxX - minX + 1} × ${maxY - minY + 1}`, left + width / 2, top + Math.min(14, height / 2));
    }

    for (const label of showRunNumbers ? placeBoardLabels(runLabels, cellSize) : []) {
      const centerX = label.centerX * cellSize + offset.x;
      const centerY = label.centerY * cellSize + offset.y;
      if (centerX < -cellSize || centerX > canvasSize.width + cellSize || centerY < -cellSize || centerY > canvasSize.height + cellSize) continue;
      drawRunLabel(context, formatLength(label.length), centerX, centerY);
    }
    // One number per diagonal side, on the side itself like the straight walls (D-126).
    for (const side of showRunNumbers ? diagonalAnalysis.sides : []) {
      const centerX = (side.start.x + side.end.x) / 2 * cellSize + offset.x;
      const centerY = (side.start.y + side.end.y) / 2 * cellSize + offset.y;
      if (centerX < -cellSize || centerX > canvasSize.width + cellSize || centerY < -cellSize || centerY > canvasSize.height + cellSize) continue;
      drawRunLabel(context, String(side.length), centerX, centerY);
    }
    for (const outline of rectangleOutlines) {
      const left = outline.minX * cellSize + offset.x; const right = (outline.maxX + 1) * cellSize + offset.x;
      const top = outline.minY * cellSize + offset.y; const bottom = (outline.maxY + 1) * cellSize + offset.y;
      const edge = Math.max(12, cellSize * .42);
      drawDimensionLine(context, left, top - edge, right, top - edge, `רוחב ${outline.width}`, (left + right) / 2, top - edge);
      drawDimensionLine(context, left - edge, top, left - edge, bottom, `אורך ${outline.height}`, left - edge, (top + bottom) / 2);
    }
    // Free strokes sit above the cells and the notes (note 3, D-101).
    for (const stroke of draftContext.strokes ?? []) {
      drawFreeStroke(context, strokeEdit?.id === stroke.id ? strokeEdit : stroke, cellSize, offset, strokeMove?.id === stroke.id ? strokeMove : undefined, stroke.id === selectedStrokeId && shownHandles.length === 0);
    }
    if (liveStroke) drawFreeStroke(context, liveStroke, cellSize, offset);
    if (liveStroke && tool === "free" && freeShape === "polygon") drawShapeGuide(context, liveStroke.points, polygonCursor, cellSize, offset);
    if (shownHandles.length && !strokeMove) drawStrokeHandles(context, shownHandles, activePoint);
    if (drawingAid) drawDrawingAid(context, drawingAid, cellSize, offset);
    if (tool === "lechi" && lechiPointer) {
      // Against an omed it snaps and turns with the wall; elsewhere it just follows the mouse, faded.
      const place = findLechiPlacement(lechiPointer, cells, diagonalAnalysis);
      const center = place ?? lechiPointer;
      context.save();
      context.translate(center.x * cellSize + offset.x, center.y * cellSize + offset.y);
      context.rotate(place?.angle ?? 0);
      context.globalAlpha = place ? 0.75 : 0.35;
      context.fillStyle = LECHI_COLOR;
      context.fillRect(-cellSize / 2, -cellSize * LECHI_THICKNESS / 2, cellSize, cellSize * LECHI_THICKNESS);
      context.restore();
    }
  }, [canvasSize, cellSize, cells, draftContext.strokes, lechiPointer, liveStroke, polygonCursor, freeShape, strokeMove, selectedStrokeId, strokeEdit, activePoint, drawingAid, canEditShapes, cornerKeys, openCornerKeys, courtyardBounds, diagonalAnalysis, draftContext.annotations, hoveredNoteId, hoveredTextId, offset, rectangleOutlines, runLabels, selectedArea, selectedPieceIds, selectedStrokeIds, selectionPreview, showRunNumbers, tefachMode, tool]);

  const zoomToAt = (point: Point, nextSize: number) => {
    if (nextSize === cellSize) return;
    const worldCenterX = (point.x - offset.x) / cellSize;
    const worldCenterY = (point.y - offset.y) / cellSize;
    setCellSize(nextSize);
    setOffset({ x: point.x - worldCenterX * nextSize, y: point.y - worldCenterY * nextSize });
  };

  const adjustZoom = (direction: -1 | 1) => {
    const nextSize = Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, cellSize + direction * CELL_SIZE_STEP));
    zoomToAt({ x: canvasSize.width / 2, y: canvasSize.height / 2 }, nextSize);
  };

  const toggleTefachMode = () => {
    if (tefachMode) { setTefachMode(false); setStatus("חזרתם למשבצות של אמה. מה שצויר בטפחים נשאר."); return; }
    setTefachMode(true);
    if (tool !== "erase") setTool("quick");
    if (cellSize < TEFACH_MODE_CELL_SIZE) zoomToAt({ x: canvasSize.width / 2, y: canvasSize.height / 2 }, TEFACH_MODE_CELL_SIZE);
    setStatus("מצב טפחים: לחיצה ממלאת טפח אחד. גרירה מציירת קיר ברוחב אמה, ועם Shift ברוחב טפח.");
  };

  const resetZoom = () => {
    const centerX = canvasSize.width / 2;
    const centerY = canvasSize.height / 2;
    zoomToAt({ x: centerX, y: centerY }, DEFAULT_CELL_SIZE);
  };

  const onCanvasWheel = (event: WheelEvent<HTMLCanvasElement>) => {
    if (event.cancelable) event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1;
    const dx = event.deltaX * unit;
    const dy = event.deltaY * unit;
    if (event.ctrlKey || event.metaKey) {
      const nextSize = Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, cellSize * Math.exp(-dy * 0.002)));
      zoomToAt({ x: event.clientX - bounds.left, y: event.clientY - bounds.top }, nextSize);
      return;
    }
    setOffset((current) => event.shiftKey
      ? { x: current.x - (dy || dx), y: current.y }
      : { x: current.x - dx, y: current.y - dy });
  };

  const exportBackup = async () => {
    const backup = await createNotebookBackup([...cellsRef.current.values()], draftContext);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    downloadBlob(blob, `מחברת-עירובין-${new Date().toISOString().slice(0, 10)}.json`);
    markBackupCompleted();
    setBackupStatus(getBackupReminderStatus());
  };

  const importBackup = async (file: File) => {
    if ((cellsRef.current.size > 0 || draftContext.overlayCells?.length || draftContext.annotations?.length || draftContext.strokes?.length) && !window.confirm("ייבוא הגיבוי יחליף את הטיוטה הפעילה. הציורים שכבר שמורים בספריה לא יימחקו. להמשיך?")) {
      throw new Error("הייבוא בוטל.");
    }
    let content: unknown;
    try { content = JSON.parse(await file.text()); } catch { throw new Error("הקובץ שנבחר אינו קובץ גיבוי של המחברת."); }
    const imported = await importNotebookBackup(content, { replaceActiveDraft: true });
    markBackupCompleted(imported.exportedAt);
    setBackupStatus(getBackupReminderStatus());
    const draft = imported.drafts?.find((item) => item.id === "active-board");
    const next = new Map((draft?.cells ?? []).map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell]));
    beginBoard();
    updateCells(next);
    setDraftContext({ explanationId: draft?.explanationId, baseGeometryId: draft?.baseGeometryId, title: draft?.title ?? "", explanation: draft?.explanation ?? "", overlayCells: draft?.overlayCells ?? [], strokes: draft?.strokes ?? [], annotations: draft?.annotations ?? [], saveMode: draft?.saveMode });
    setStatus("הגיבוי נטען לדפדפן הזה");
  };

  const applyFolderBackup = async (backup: import("../domain/model").LibraryBackup, revision: string | null) => {
    replacingFolderDataRef.current = true;
    try { await replaceNotebookWithBackup(backup); }
    finally { replacingFolderDataRef.current = false; }
    folderRevisionRef.current = revision;
    const draft = await loadActiveDraft();
    await rememberFolderSync(revision, await storedNotebookBackup());
    beginBoard();
    updateCells(new Map((draft?.cells ?? []).map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell])));
    setDraftContext({ explanationId: draft?.explanationId, baseGeometryId: draft?.baseGeometryId, title: draft?.title ?? "", explanation: draft?.explanation ?? "", overlayCells: draft?.overlayCells ?? [], strokes: draft?.strokes ?? [], annotations: draft?.annotations ?? [], saveMode: draft?.saveMode });
  };

  /**
   * Before the notebook is replaced: the board as it is now is stored, and folder saves stop until
   * `folderReadyRef` is set again. Returns whether they were on.
   */
  const settleBoard = async (): Promise<boolean> => {
    window.clearTimeout(folderWriteTimerRef.current);
    await folderWriteChainRef.current;
    const wasReady = folderReadyRef.current;
    folderReadyRef.current = false;
    if (!draftLoadFailedRef.current) await saveActiveDraft([...cellsRef.current.values()], draftContextRef.current);
    return wasReady;
  };

  const chooseDataFolder = async () => {
    try {
      const chosen = await chooseLocalDataFolder();
      if (chosen.cancelled) return;
      await settleBoard();
      setDataFolder(chosen);
      const folder = await reconcileWithFolder();
      if (folder.take) await applyFolderBackup(folder.take, folder.revision);
      else folderRevisionRef.current = folder.revision;
      setFolderSyncStatus(folder.take ? "הנתונים נטענו מהתיקייה שנבחרה." : "הנתונים הנוכחיים הועתקו לתיקייה שנבחרה.");
      if (folder.kept) setFolderNotice({ text: KEPT_COPY_MESSAGE });
      folderReadyRef.current = true;
      setFolderSyncError("");
    } catch (error) {
      setFolderSyncError(error instanceof Error ? error.message : "בחירת תיקיית הנתונים נכשלה.");
      setFolderSyncStatus("הנתונים נשארו בתיקייה הקודמת.");
    }
  };

  const reloadDataFolder = async () => {
    let wasReady = folderReadyRef.current;
    try {
      wasReady = await settleBoard();
      const folder = await reconcileWithFolder({ preferFolder: true });
      if (!folder.take) { folderRevisionRef.current = folder.revision; wasReady = true; }
      if (!folder.take) throw new Error("לא נמצא קובץ נתונים בתיקייה, ולכן נשמרו בה הנתונים שבדפדפן.");
      await applyFolderBackup(folder.take, folder.revision);
      if (folder.kept) setFolderNotice({ text: KEPT_COPY_MESSAGE });
      folderReadyRef.current = true;
      setFolderSyncStatus("הנתונים נטענו מחדש מהתיקייה.");
      setFolderSyncError("");
    } catch (error) { folderReadyRef.current = wasReady; setFolderSyncError(error instanceof Error ? error.message : "טעינת התיקייה נכשלה."); }
  };

  /** Goes back to an earlier copy; the notebook as it is now is kept as a copy first (D-171). */
  const restoreDataCopy = async (name: string) => {
    let wasReady = folderReadyRef.current;
    try {
      const backup = validateNotebookBackup(await readDataCopy(name));
      wasReady = await settleBoard();
      const current = await storedNotebookBackup();
      if (hasNotebookContent(current)) await saveDataCopy(current, "restore");
      const shared = await readSharedFolderBackup();
      const saved = await writeSharedFolderBackup(backup, shared.revision, shared.revision !== folderRevisionRef.current);
      await applyFolderBackup(backup, saved.revision);
      folderReadyRef.current = true;
      setFolderSyncError("");
      setFolderSyncStatus("המחברת חזרה לעותק שנבחר.");
      setFolderNotice(undefined);
      setStatus("המחברת חזרה לעותק שנבחר. המצב שהיה לפני כן נשמר ברשימת העותקים הקודמים.");
    } catch (error) { folderReadyRef.current = wasReady; setFolderSyncError(error instanceof Error ? error.message : "החזרה לעותק הקודם נכשלה."); }
  };

  const localPoint = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  const onCanvasContextMenu = (event: MouseEvent<HTMLCanvasElement>) => {
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const screen = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    const cell = screenToWorld(screen, camera);
    const point = { x: (screen.x - offset.x) / cellSize, y: (screen.y - offset.y) / cellSize };
    // A right click on a shape's corner or side offers to correct it, as in Office (D-168).
    const onHandle = strokeHandleAt(shownHandles.filter((handle) => handle.kind === "point"), screen);
    const shape = liveStroke ? undefined : onHandle ? selectedStroke : [...(draftContext.strokes ?? [])].reverse().find((item) => !isHandDrawn(item) && (nearestSide(item, point)?.distance ?? Infinity) <= 10 / cellSize);
    if (shape) { setSelectedStrokeId(shape.id); setSelectedArea(undefined); if (!canEditShapes) setTool("select"); }
    const corner = shape ? strokeHandleAt(strokeHandles(shape, cellSize, offset).filter((handle) => handle.kind === "point"), screen) : undefined;
    setCellContextMenu({ cell, point, ...(shape ? { stroke: { id: shape.id, ...(corner?.kind === "point" ? { point: corner.index } : {}) } } : {}), left: Math.min(event.clientX, window.innerWidth - 230), top: Math.min(event.clientY, window.innerHeight - 330) });
  };

  /** Adds or removes a hand-placed post of a tzurat hapetach, as an undoable step (D-133). */
  const switchPost = (target: PostTarget) => {
    const key = cellKey(target);
    const before = cellsRef.current.get(key);
    if (!before) return;
    const after = togglePost(before, target.direction);
    const next = new Map(cellsRef.current);
    next.set(key, after);
    updateCells(next);
    commitAction(target.present ? "הסרת עמוד" : "הוספת עמוד", [{ key, before, after }]);
    setStatus(target.present ? "העמוד הוסר." : "נוסף עמוד.");
  };

  const applySubdivision = (parts: number, builtParts: number, axis: SplitAxis, position: BuiltPosition) => {
    if (!subdivisionCell) return;
    const { x, y } = subdivisionCell;
    const key = cellKey(subdivisionCell);
    const before = cellsRef.current.get(key);
    const after = createSplitCell(x, y, parts, builtParts, axis, position);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      const next = new Map(cellsRef.current);
      next.set(key, after);
      updateCells(next);
      commitAction("חלוקת משבצת", [{ key, before, after }]);
    }
    setSubdivisionCell(undefined);
  };

  const setCell = useCallback((point: Point, value: CellValue, changes: Map<string, CellChange>) => {
    const key = cellKey(point);
    const currentRecord = cellsRef.current.get(key);
    const current = typeAtCell(currentRecord);
    if (value === null ? !currentRecord : current === value) return;
    const next = new Map(cellsRef.current);
    const nextRecord = value === null ? undefined : fullCell(point.x, point.y, value);
    if (nextRecord) next.set(key, nextRecord);
    else next.delete(key);
    const existing = changes.get(key);
    changes.set(key, { key, before: existing ? existing.before : currentRecord, after: nextRecord });
    updateCells(next);
  }, [updateCells]);

  const paintSegment = useCallback((from: Point, to: Point, target: CellValue, changes: Map<string, CellChange>) => {
    const next = new Map(cellsRef.current);
    let changed = false;
    let x = from.x;
    let y = from.y;
    const dx = Math.abs(to.x - from.x);
    const sx = from.x < to.x ? 1 : -1;
    const dy = -Math.abs(to.y - from.y);
    const sy = from.y < to.y ? 1 : -1;
    let error = dx + dy;
    while (true) {
      const key = cellKey({ x, y });
      const currentRecord = next.get(key);
      const current = typeAtCell(currentRecord);
      if (target === null ? Boolean(currentRecord) : current !== target) {
        const nextRecord = target === null ? undefined : fullCell(x, y, target);
        if (nextRecord) next.set(key, nextRecord);
        else next.delete(key);
        const existing = changes.get(key);
        changes.set(key, { key, before: existing ? existing.before : currentRecord, after: nextRecord });
        changed = true;
      }
      if (x === to.x && y === to.y) break;
      const twiceError = 2 * error;
      if (twiceError >= dy) { error += dy; x += sx; }
      if (twiceError <= dx) { error += dx; y += sy; }
    }
    if (changed) {
      updateCells(next);
    }
  }, [updateCells]);

  /** Where the next point of the shape in progress goes: Shift locks 45 degrees from the last point, otherwise it snaps. */
  const polygonPoint = (stroke: FreeStroke, world: { x: number; y: number }, keys: { shiftKey: boolean; altKey: boolean }) =>
    keys.shiftKey ? { point: lockAngle(stroke.points.at(-1)!, world), guides: [] } : snapShapePoint(world, stroke.points, stroke.id, keys.altKey);

  /** The shape while one of its handles is dragged, with the aids to show (D-168). */
  const editedStroke = (drag: Extract<Drag, { kind: "strokeEdit" }>, point: Point, keys: { shiftKey: boolean; altKey: boolean }): { stroke: FreeStroke; aid?: DrawingAid; index?: number } => {
    const { handle, original, start } = drag;
    // Measured from where the handle itself was, so it does not jump to the pointer.
    const world = { x: (handle.x + point.x - start.x - offset.x) / cellSize, y: (handle.y + point.y - start.y - offset.y) / cellSize };
    if (handle.kind === "size") {
      const { minX, minY, maxX, maxY } = strokeBounds(original);
      const edge = { x: (handle.size.x < 0 ? minX : maxX) + (point.x - start.x) / cellSize, y: (handle.size.y < 0 ? minY : maxY) + (point.y - start.y) / cellSize };
      const target = keys.shiftKey ? edge : snapShapePoint(edge, [], original.id, keys.altKey).point;
      return { stroke: resizeStroke(original, handle.size, target, keys.shiftKey) };
    }
    const base = handle.kind === "side" ? insertStrokePoint(original, handle.index, world) : original;
    const index = handle.kind === "side" ? handle.index + 1 : handle.index;
    const count = base.points.length;
    const before = base.points[index - 1] ?? (base.closed ? base.points[count - 1] : undefined);
    const after = base.points[index + 1] ?? (base.closed ? base.points[0] : undefined);
    const anchor = before ?? after;
    const { point: to, guides } = keys.shiftKey && anchor ? { point: lockAngle(anchor, world), guides: [] } : snapShapePoint(world, base.points.filter((_, at) => at !== index), original.id, keys.altKey);
    const label = before && after ? `זווית ${Math.round(cornerAngle(before, to, after))}°` : anchor ? sideMeasure(anchor, to, before ? base.points[index - 2] : base.points[index + 2]) : undefined;
    return { stroke: moveStrokePoint(base, index, to), index, aid: { point: to, guides, ...(label ? { label } : {}) } };
  };

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!loaded) return;
    if (event.button === 0) event.currentTarget.focus({ preventScroll: true });
    const point = localPoint(event);
    if (event.pointerType === "touch") { event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }
    if (event.button === 1 || spaceRef.current) {
      dragRef.current = { kind: "pan", start: point, offset };
      event.currentTarget.setPointerCapture(event.pointerId);
      setStatus("הזזת הלוח — שחררו את העכבר לסיום");
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    const worldPoint = { x: (point.x - offset.x) / cellSize, y: (point.y - offset.y) / cellSize };
    if (subdividePicking) {
      const cell = screenToWorld(point, camera);
      if (cellsRef.current.has(cellKey(cell))) {
        setSubdividePicking(false);
        setSubdivisionCell(cell);
      } else setStatus("חלוקת משבצת: לחצו על משבצת שיש בה ציור. הכלי נשאר פעיל.");
      event.preventDefault();
      return;
    }
    const pressed = strokeHandleAt(shownHandles, point);
    if (pressed && selectedStroke) {
      event.preventDefault();
      if (pressed.kind === "point" && (event.ctrlKey || event.metaKey)) { deleteStrokePoint(selectedStroke, pressed.index); return; }
      setSelectedArea(undefined);
      setActivePoint(pressed.kind === "point" ? pressed.index : undefined);
      setStatus(pressed.kind === "point" ? "גררו כדי להזיז את הפינה. Delete מוחק אותה. Shift נועל זווית של 45°." : pressed.kind === "side" ? "גררו כדי להוסיף כאן פינה." : "גררו כדי לשנות את הגודל. Shift בפינה שומר על היחס.");
      dragRef.current = { kind: "strokeEdit", original: selectedStroke, current: selectedStroke, handle: pressed, start: point, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (tool === "free" && freeShape === "polygon") {
      // A pointer press does not carry a click count, so a double click is recognised by time and place.
      const lastClick = lastPolygonClickRef.current;
      const doubleClick = Boolean(liveStroke && lastClick && event.timeStamp - lastClick.time < 450 && Math.hypot(point.x - lastClick.x, point.y - lastClick.y) <= 6);
      lastPolygonClickRef.current = { time: event.timeStamp, x: point.x, y: point.y };
      // Clicking an existing line or shape selects it (as the selection tool does), so it can be moved, restyled or deleted.
      // Only when no shape is being clicked out: a click during drawing adds a point.
      const hitStroke = !liveStroke ? findStrokeAt(draftContext.strokes ?? [], worldPoint, 12 / cellSize) : undefined;
      if (hitStroke) {
        setSelectedStrokeId(hitStroke.id); setSelectedArea(undefined);
        setFreeStyle({ kind: hitStroke.kind, color: hitStroke.color, width: hitStroke.width, fill: hitStroke.fill, dashed: hitStroke.dashed });
        setStatus("הצורה נבחרה. גררו כדי להזיז, שנו מסגרת, מילוי או עובי, Delete כדי למחוק.");
        dragRef.current = { kind: "strokeMove", id: hitStroke.id, startWorld: worldPoint, dx: 0, dy: 0 };
        event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); return;
      }
      if (!liveStroke) {
        setLiveStroke({ id: crypto.randomUUID(), kind: freeStyle.kind, color: freeStyle.color, width: freeStyle.width, fill: freeStyle.fill, dashed: freeStyle.dashed, points: [snapShapePoint(worldPoint, [], undefined, event.altKey).point] });
        setStatus(polygonCloses ? "צורה חופשית: לחצו נקודות. לחיצה כפולה על הנקודה הראשונה סוגרת את הצורה. לחיצה כפולה במקום אחר, Enter או Esc מסיימים קו פתוח." : "צורה חופשית (סגירה כבויה): לחצו נקודות. לחיצה כפולה, Enter או Esc מסיימים קו פתוח.");
      } else if (doubleClick || event.detail >= 2) {
        // Double click: on the first point it closes the shape (when closing is on); anywhere else it ends the line as open.
        const onFirst = Math.hypot(worldPoint.x - liveStroke.points[0].x, worldPoint.y - liveStroke.points[0].y) <= 10 / cellSize;
        finishPolygon(onFirst && polygonCloses);
      } else if (liveStroke.points.length < FREE_STROKE_MAX_POINTS) {
        setLiveStroke({ ...liveStroke, points: [...liveStroke.points, polygonPoint(liveStroke, worldPoint, event).point] });
      }
      event.preventDefault(); return;
    }
    if (tool === "free") {
      const stroke: FreeStroke = { id: crypto.randomUUID(), kind: freeStyle.kind, color: freeStyle.color, width: freeStyle.width, ...(freeStyle.dashed ? { dashed: true } : {}), ...(freeShape === "arrow" ? { arrow: true, ...(freeStyle.fill !== undefined ? { fill: freeStyle.fill } : {}) } : {}), points: freeShape === "straight" || freeShape === "arrow" ? [worldPoint, worldPoint] : [worldPoint] };
      setLiveStroke(stroke);
      dragRef.current = { kind: "stroke", stroke };
      event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); return;
    }
    if (tool === "select") {
      const hitStroke = findStrokeAt(draftContext.strokes ?? [], worldPoint, 12 / cellSize);
      if (hitStroke) {
        setSelectedStrokeId(hitStroke.id); setSelectedArea(undefined);
        setFreeStyle({ kind: hitStroke.kind, color: hitStroke.color, width: hitStroke.width, fill: hitStroke.fill, dashed: hitStroke.dashed });
        setStatus("הציור החופשי נבחר. גררו כדי להזיז, Delete כדי למחוק.");
        dragRef.current = { kind: "strokeMove", id: hitStroke.id, startWorld: worldPoint, dx: 0, dy: 0 };
        event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); return;
      }
      setSelectedStrokeId(undefined);
    }
    if (tool === "select") {
      const cell = screenToWorld(point, camera);
      const selectedCellHit = selectedArea?.some((item) => item.x === cell.x && item.y === cell.y) ?? false;
      const selectedHit = selectedCellHit || (!cellsRef.current.has(cellKey(cell)) && diagonalAnalysis.visible.some((piece) => selectedPieceIds.has(piece.id) && pieceContains(piece, worldPoint)));
      if (countEditMode && selectedCellHit) {
        setCountEditor({ cell, left: Math.min(point.x + 12, canvasSize.width - 290), top: Math.min(point.y + 12, canvasSize.height - 190) });
        event.preventDefault();
        return;
      }
      if (countEditMode && !selectedCellHit) { setCountEditMode(false); setCountEditor(undefined); }
      // A diagonal is part of the drawing it joins, like a straight wall: pressing on either picks the whole drawing (D-126).
      const picked = selectedHit ? { cells: selectedArea!, strokeIds: selectedStrokeIds } : drawingAtPoint([...cellsRef.current.values()], draftContext.overlayCells ?? [], worldPoint);
      if (picked && (picked.cells.length > 0 || picked.strokeIds.length > 0)) {
        const component = picked.cells;
        const layers = drawingLayers(component, picked.strokeIds);
        const layersBefore = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
        const lone = picked.strokeIds.filter((id) => !strokesOfDrawings([...cellsRef.current.values()], layersBefore.overlayCells, component).includes(id));
        dragRef.current = { kind: "shapeMove", sourceCells: component, beforeCells: new Map(cellsRef.current), startWorld: worldPoint, layersBefore, currentLayers: layersBefore, overlayIds: layers.pieceIds, annotationIds: layers.annotationIds, strokeIds: lone, currentDelta: { x: 0, y: 0 }, moved: false, blocked: false };
        setSelectedArea(component); setLoneStrokeIds(lone); setSelectionPreview(undefined);
        setStatus("הציור נבחר. גררו אותו כדי להזיז, או השתמשו בפקודות העתקה.");
      } else {
        dragRef.current = { kind: "selection", startCell: cell, currentCell: cell };
        setSelectionPreview({ startCell: cell, currentCell: cell });
      }
      event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); return;
    }
    if (tool === "paste") {
      const copied = readCanvasClipboard();
      if (!copied || (!copied.cells.length && !copied.overlayCells.length)) { setHasCanvasClipboard(false); setTool("quick"); setStatus("אין ציור זמין להדבקה."); return; }
      const anchor = screenToWorld(point, camera);
      const corners = [...copied.cells.map((cell) => ({ x: cell.x, y: cell.y })), ...copied.overlayCells.map((item) => ({ x: Math.floor(item.x), y: Math.floor(item.y) }))];
      const minX = Math.min(...corners.map((cell) => cell.x)); const minY = Math.min(...corners.map((cell) => cell.y));
      const dx = anchor.x - minX; const dy = anchor.y - minY;
      const next = new Map(cellsRef.current); const changes: CellChange[] = [];
      for (const source of copied.cells) {
        const after = { ...source, x: source.x + dx, y: source.y + dy };
        const key = cellKey(after); const before = next.get(key);
        if (JSON.stringify(before) === JSON.stringify(after)) continue;
        changes.push({ key, before, after }); next.set(key, after);
      }
      const strokeIds = new Map<string, string>();
      const pastedOverlays = copied.overlayCells.map((item) => {
        const strokeId = item.strokeId ? (strokeIds.get(item.strokeId) ?? crypto.randomUUID()) : undefined;
        if (item.strokeId && strokeId) strokeIds.set(item.strokeId, strokeId);
        return { ...item, id: crypto.randomUUID(), ...(strokeId ? { strokeId } : {}), x: item.x + dx, y: item.y + dy };
      });
      const pastedAnnotations = copied.annotations.map((item) => ({ ...item, id: crypto.randomUUID(), x: item.x + dx, y: item.y + dy }));
      const layersBefore = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
      const layersAfter = { overlayCells: [...layersBefore.overlayCells, ...pastedOverlays], annotations: [...layersBefore.annotations, ...pastedAnnotations] };
      const layersChanged = pastedOverlays.length > 0 || pastedAnnotations.length > 0;
      if (changes.length) updateCells(next);
      if (layersChanged) setDraftContext((current) => ({ ...current, ...layersAfter }));
      if (changes.length || layersChanged) commitAction("הדבקת ציור", changes, layersChanged ? { before: layersBefore, after: layersAfter } : undefined);
      setSelectedArea(undefined); setTool("quick");
      setStatus(`הציור הודבק (${changes.length} משבצות, ${pastedOverlays.length} אלכסונים ו-${pastedAnnotations.length} תוויות).`);
      event.preventDefault(); return;
    }
    if (tool === "diagonal") {
      const startCell = screenToWorld(point, camera);
      // A diagonal starts from the centre of a cell. From a wall's end cell, or from the end of another
      // diagonal, that cell becomes the corner (D-126). Pressing on the body of a diagonal moves it instead.
      const startsHere = cellsRef.current.has(cellKey(startCell)) || isDiagonalEndCell(draftContext.overlayCells ?? [], startCell);
      const stroke = startsHere ? [] : overlayStrokeAtPoint(draftContext.overlayCells ?? [], diagonalAnalysis.visible, worldPoint);
      if (stroke.length > 0) {
        dragRef.current = { kind: "overlayMove", ids: new Set(stroke.map((item) => item.id)), startWorld: worldPoint, currentOverlayCells: draftContext.overlayCells ?? [], layersBefore: { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] }, moved: false };
        event.currentTarget.setPointerCapture(event.pointerId);
        setStatus("גררו להזזת שורת האלכסון");
        event.preventDefault();
        return;
      }
      dragRef.current = { kind: "diagonal", start: startCell, current: startCell, typeId: "built" };
      event.currentTarget.setPointerCapture(event.pointerId);
      setDiagonalPreview([]);
      setStatus("גררו עד שהמספר על האלכסון מראה את מספר המשבצות הרצוי. Shift — זווית של 45° בדיוק.");
      event.preventDefault();
      return;
    }
    if (tool === "text") {
      const context = event.currentTarget.getContext("2d");
      const existing = context ? findCanvasTextAtPoint(context, draftContext.annotations ?? [], point, cellSize, offset) : undefined;
      if (existing) {
        dragRef.current = { kind: "textMove", annotation: existing, currentAnnotation: existing, startWorld: worldPoint, startPoint: point, moved: false, layersBefore: { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] } };
        event.currentTarget.setPointerCapture(event.pointerId);
      } else {
        const annotation: CanvasText = { id: crypto.randomUUID(), x: worldPoint.x, y: worldPoint.y, text: "", fontSize: 16, bold: false, italic: false, underline: false, color: "#263544", ...(commentMode ? { isComment: true } : {}) };
        setTextDialog({ annotation, isNew: true });
      }
      event.preventDefault();
      return;
    }
    const temporaryErase = event.ctrlKey || event.metaKey;
    const erasing = tool === "erase" || temporaryErase;
    if (erasing) {
      const overlay = overlayCellAtPoint(diagonalAnalysis.visible, worldPoint);
      if (overlay) {
        const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
        const after = { ...before, overlayCells: withoutDiagonalPiece(before.overlayCells, overlay.id) };
        setDraftContext((current) => ({ ...current, ...after }));
        commitAction("מחיקת משבצת אלכסונית", [], { before, after });
        setStatus("המשבצת האלכסונית נמחקה");
        event.preventDefault();
        return;
      }
    }
    const cell = screenToWorld(point, camera);
    if (tool === "lechi" && !erasing) {
      const place = findLechiPlacement(worldPoint, cellsRef.current, diagonalAnalysis);
      if (!place) setStatus("לחי ניתן להציב רק צמוד לעומד.");
      else {
        const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
        const after = { ...before, overlayCells: [...before.overlayCells, { id: crypto.randomUUID(), ...place, typeId: LECHI }] };
        setDraftContext((current) => ({ ...current, ...after }));
        commitAction("הוספת לחי", [], { before, after });
        setStatus("הלחי הוצב.");
      }
      event.preventDefault();
      return;
    }
    if (tool === "courtyard") {
      dragRef.current = { kind: "courtyard", startCell: cell, currentCell: cell };
      setCourtyardBounds({ startCell: cell, currentCell: cell });
      event.currentTarget.setPointerCapture(event.pointerId);
      setStatus("הקיפו את שטח החצר בגרירה; בשחרור ההיקף ייסגר אוטומטית");
      event.preventDefault();
      return;
    }
    if ((tool === "quick" || tool === "doorframe" || tool === "beam" || erasing) && !cellsRef.current.has(cellKey(cell))) {
      // A diagonal switches built ↔ open (or is erased) one cell at a time, like a grid cell, so each side can be set separately.
      const hitCell = overlayCellAtPoint(diagonalAnalysis.visible, worldPoint);
      if (hitCell && (tool === "doorframe" || tool === "beam") && hitCell.typeId !== LECHI && !erasing) {
        // The tzurat hapetach and beam tools mark the whole diagonal (D-133, D-162).
        const strokeKey = hitCell.strokeId ?? hitCell.id;
        setDiagonalType(new Set((draftContext.overlayCells ?? []).filter((item) => (item.strokeId ?? item.id) === strokeKey).map((item) => item.id)), tool === "beam" ? BEAM : DOORFRAME, tool === "beam" ? "אלכסון קורה" : "אלכסון צורת הפתח");
        event.preventDefault();
        return;
      }
      if (hitCell?.cap && !erasing && Math.floor(hitCell.x) === cell.x && Math.floor(hitCell.y) === cell.y) {
        // The free end of a diagonal: dragging from it draws a wall that starts at that corner; a plain click
        // switches the end cell built ↔ open like any other diagonal cell (decided on release, D-126).
        dragRef.current = { kind: "paint", target: "built", lastCell: cell, startCell: cell, startPoint: point, lastPoint: point, changes: new Map(), capToggle: hitCell.id };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
        return;
      }
      if (hitCell) {
        const id = hitCell.id;
        const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
        const nextType = nextQuickType(hitCell.typeId) ?? "built";
        // A rotated lechi has nothing to switch to: a click removes it.
        const remove = erasing || hitCell.typeId === LECHI;
        const after = { ...before, overlayCells: remove ? withoutDiagonalPiece(before.overlayCells, id) : before.overlayCells.map((item) => item.id === id ? { ...item, typeId: nextType } : item) };
        setDraftContext((current) => ({ ...current, ...after }));
        commitAction(remove ? "מחיקת אלכסון" : "החלפת סוג אלכסון", [], { before, after });
        setStatus(hitCell.typeId === LECHI ? "הלחי הוסר." : erasing ? "האלכסון נמחק." : `המשבצת האלכסונית היא עכשיו ${nextType === "open" ? "פרוצה" : "עומדת"}.`);
        event.preventDefault();
        return;
      }
    }
    const isInsideSelectedArea = selectedArea?.some((item) => item.x === cell.x && item.y === cell.y) ?? false;
    if (selectedArea && !isInsideSelectedArea) setSelectedArea(undefined);
    if (tefachMode && (tool === "quick" || erasing)) {
      const start = { x: Math.floor(worldPoint.x * TEFACHIM_IN_AMAH), y: Math.floor(worldPoint.y * TEFACHIM_IN_AMAH) };
      const base = cellsRef.current;
      const stroke: TefachStroke = { start, thickness: event.shiftKey ? 1 : TEFACHIM_IN_AMAH, legs: [] };
      const target: CellValue = erasing ? null : nextQuickType(typeAtTefach(base, start));
      dragRef.current = { kind: "tefach", base, stroke, startPoint: point, target };
      event.currentTarget.setPointerCapture(event.pointerId);
      updateCells(paintTefachim(base, tefachStrokeRects(stroke, start), target));
      event.preventDefault();
      return;
    }
    const current = typeAtCell(cellsRef.current.get(cellKey(cell)));
    const target: CellValue = erasing ? null : tool === "doorframe" ? DOORFRAME : tool === "beam" ? BEAM : nextQuickType(current);
    const changes = new Map<string, CellChange>();
    dragRef.current = { kind: "paint", target, lastCell: cell, startCell: cell, startPoint: point, lastPoint: point, changes };
    event.currentTarget.setPointerCapture(event.pointerId);
    setCell(cell, target, changes);
    setStatus(`ציור משבצת (${cell.x}, ${cell.y})`);
    event.preventDefault();
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const point = localPoint(event);
    if (drag?.kind === "strokeEdit") {
      if (!drag.moved && Math.hypot(point.x - drag.start.x, point.y - drag.start.y) <= 3) return;
      const edited = editedStroke(drag, point, event);
      dragRef.current = { ...drag, moved: true, current: edited.stroke };
      setStrokeEdit(edited.stroke); setDrawingAid(edited.aid);
      if (edited.index !== undefined) setActivePoint(edited.index);
      return;
    }
    if (drag?.kind === "stroke" || drag?.kind === "strokeMove") {
      const world = { x: (point.x - offset.x) / cellSize, y: (point.y - offset.y) / cellSize };
      if (drag.kind === "stroke") {
        if (drag.stroke.points.length >= FREE_STROKE_MAX_POINTS) return;
        const stroke = { ...drag.stroke, points: freeShape === "straight" || freeShape === "arrow" ? [drag.stroke.points[0], snapStraightEnd(drag.stroke.points[0], world, event.shiftKey)] : [...drag.stroke.points, world] };
        dragRef.current = { kind: "stroke", stroke };
        setLiveStroke(stroke);
      } else {
        let dx = world.x - drag.startWorld.x; let dy = world.y - drag.startWorld.y;
        // A mere click must not nudge the shape; a real move keeps a shape made of corners on the squares.
        if (drag.dx === 0 && drag.dy === 0 && Math.hypot(dx, dy) * cellSize <= 3) { dx = 0; dy = 0; }
        const moving = (draftContext.strokes ?? []).find((item) => item.id === drag.id);
        if (moving && !isHandDrawn(moving) && (dx !== 0 || dy !== 0)) {
          const first = moving.points[0];
          const to = snapShapePoint({ x: first.x + dx, y: first.y + dy }, [], drag.id, event.altKey).point;
          dx = to.x - first.x; dy = to.y - first.y;
        }
        dragRef.current = { ...drag, dx, dy };
        setStrokeMove({ id: drag.id, dx, dy });
      }
      return;
    }
    if (!drag) {
      if (tool === "lechi") setLechiPointer({ x: (point.x - offset.x) / cellSize, y: (point.y - offset.y) / cellSize });
      if (tool === "free" && freeShape === "polygon" && liveStroke) {
        const { point: next, guides } = polygonPoint(liveStroke, { x: (point.x - offset.x) / cellSize, y: (point.y - offset.y) / cellSize }, event);
        setPolygonCursor(next);
        setDrawingAid({ point: next, guides, label: sideMeasure(liveStroke.points.at(-1)!, next, liveStroke.points.at(-2)) });
      }
      const hovered = strokeHandleAt(shownHandles, point);
      if (hovered) { event.currentTarget.style.cursor = strokeHandleCursor(hovered); return; }
      if (tool !== "text") {
        const owner = noteOwnership.drawingByCell.get(cellKey(screenToWorld(point, camera)));
        const icon = commentIconSize(cellSize);
        const note = (draftContext.annotations ?? []).find((item) => item.isComment && (
          (point.x >= item.x * cellSize + offset.x && point.x <= item.x * cellSize + offset.x + icon && point.y >= item.y * cellSize + offset.y && point.y <= item.y * cellSize + offset.y + icon)
          || (owner !== undefined && noteOwnership.ownerByNote.get(item.id) === owner)));
        setHoveredNoteId(note?.id);
        const part = partByCell.get(cellKey(screenToWorld(point, camera)));
        setHoveredPartId(part?.explanationId);
        event.currentTarget.title = part ? `${part.title} · ציור ${part.index + 1} מתוך ${part.total}` : "";
      }
      if (tool === "text") {
        const context = event.currentTarget.getContext("2d");
        const existing = context ? findCanvasTextAtPoint(context, draftContext.annotations ?? [], point, cellSize, offset) : undefined;
        setHoveredTextId(existing?.id); event.currentTarget.style.cursor = existing ? "pointer" : "text";
      } else if (tool === "select") {
        const cell = screenToWorld(point, camera);
        setHoveredTextId(undefined);
        const world = { x: (point.x - offset.x) / cellSize, y: (point.y - offset.y) / cellSize };
        event.currentTarget.style.cursor = cellsRef.current.has(cellKey(cell)) || overlayCellAtPoint(diagonalAnalysis.visible, world) ? "grab" : "crosshair";
      } else { setHoveredTextId(undefined); event.currentTarget.style.cursor = "crosshair"; }
      return;
    }
    if (drag.kind === "pan") {
      setOffset({
        x: drag.offset.x + point.x - drag.start.x,
        y: drag.offset.y + point.y - drag.start.y,
      });
      return;
    }
    if (drag.kind === "tefach") {
      if (!drag.stroke.legs.length && Math.hypot(point.x - drag.startPoint.x, point.y - drag.startPoint.y) <= 3) return;
      const tefach = { x: (point.x - offset.x) / cellSize * TEFACHIM_IN_AMAH, y: (point.y - offset.y) / cellSize * TEFACHIM_IN_AMAH };
      drag.stroke = extendTefachStroke(drag.stroke, tefach);
      // Always painted from the board as it was, so pulling back shortens the wall.
      updateCells(paintTefachim(drag.base, tefachStrokeRects(drag.stroke, tefach), drag.target));
      return;
    }
    if (drag.kind === "courtyard") {
      const cell = screenToWorld(point, camera);
      drag.currentCell = cell;
      setCourtyardBounds({ startCell: drag.startCell, currentCell: cell });
      return;
    }
    if (drag.kind === "selection") {
      drag.currentCell = screenToWorld(point, camera);
      setSelectionPreview({ startCell: drag.startCell, currentCell: drag.currentCell });
      return;
    }
    if (drag.kind === "shapeMove") {
      event.currentTarget.style.cursor = "grabbing";
      const world = { x: (point.x - offset.x) / cellSize, y: (point.y - offset.y) / cellSize };
      if (Math.hypot(point.x - (drag.startWorld.x * cellSize + offset.x), point.y - (drag.startWorld.y * cellSize + offset.y)) > 4) drag.moved = true;
      if (!drag.moved) return;
      const dx = Math.round(world.x - drag.startWorld.x); const dy = Math.round(world.y - drag.startWorld.y);
      const sourceKeys = new Set(drag.sourceCells.map((item) => cellKey(item)));
      const destinationKeys = drag.sourceCells.map((item) => cellKey({ x: item.x + dx, y: item.y + dy }));
      if (destinationKeys.some((key) => drag.beforeCells.has(key) && !sourceKeys.has(key))) { drag.blocked = true; return; }
      drag.blocked = false;
      drag.currentDelta = { x: dx, y: dy };
      const next = new Map(drag.beforeCells);
      for (const item of drag.sourceCells) next.delete(cellKey(item));
      const movedCells = drag.sourceCells.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy }));
      for (const item of movedCells) next.set(cellKey(item), item);
      updateCells(next);
      setSelectedArea(movedCells); setLoneStrokeIds(drag.strokeIds);
      drag.currentLayers = {
        overlayCells: drag.layersBefore.overlayCells.map((item) => drag.overlayIds.has(item.id) ? { ...item, x: item.x + dx, y: item.y + dy } : item),
        annotations: drag.layersBefore.annotations.map((item) => drag.annotationIds.has(item.id) ? { ...item, x: item.x + dx, y: item.y + dy } : item),
      };
      setDraftContext((current) => ({ ...current, ...drag.currentLayers }));
      return;
    }
    if (drag.kind === "diagonal") {
      drag.current = screenToWorld(point, camera);
      drag.exact45 = event.shiftKey;
      setDiagonalPreview(diagonalForDrag(drag.start, drag.current, drag.typeId, event.shiftKey));
      return;
    }
    if (drag.kind === "overlayMove") {
      const world = { x: (point.x - offset.x) / cellSize, y: (point.y - offset.y) / cellSize };
      // Whole cells only, so the ends stay on cell centres and keep joining walls exactly (D-126).
      const dx = Math.round(world.x - drag.startWorld.x); const dy = Math.round(world.y - drag.startWorld.y);
      if (dx !== 0 || dy !== 0) drag.moved = true;
      if (drag.moved) {
        drag.currentOverlayCells = drag.layersBefore.overlayCells.map((item) => drag.ids.has(item.id) ? { ...item, x: item.x + dx, y: item.y + dy } : item);
        setDraftContext((current) => ({ ...current, overlayCells: drag.currentOverlayCells }));
      }
      return;
    }
    if (drag.kind === "textMove") {
      const dx = (point.x - drag.startPoint.x) / cellSize;
      const dy = (point.y - drag.startPoint.y) / cellSize;
      if (Math.hypot(point.x - drag.startPoint.x, point.y - drag.startPoint.y) > 4) drag.moved = true;
      if (drag.moved) {
        drag.currentAnnotation = { ...drag.annotation, x: drag.annotation.x + dx, y: drag.annotation.y + dy };
        setDraftContext((current) => ({ ...current, annotations: (current.annotations ?? []).map((item) => item.id === drag.annotation.id ? drag.currentAnnotation : item) }));
      }
      return;
    }
    const pointerCell = screenToWorld(point, camera);
    const stepX = Math.abs(point.x - drag.lastPoint.x);
    const stepY = Math.abs(point.y - drag.lastPoint.y);
    if (!drag.direction) drag.direction = chooseDragDirection(drag.startPoint, point, cellSize);
    else if (drag.direction === "horizontal" && stepY >= cellSize * 0.35 && stepY > stepX * 1.35) drag.direction = "free";
    else if (drag.direction === "vertical" && stepX >= cellSize * 0.35 && stepX > stepY * 1.35) drag.direction = "free";
    const cell = drag.direction
      ? constrainCellToDragDirection(drag.startCell, pointerCell, drag.direction)
      : drag.startCell;
    if (drag.capToggle) {
      if (cell.x === drag.startCell.x && cell.y === drag.startCell.y) return;
      drag.capToggle = undefined;
      setCell(drag.startCell, drag.target, drag.changes);
    }
    paintSegment(drag.lastCell, cell, drag.target, drag.changes);
    drag.lastCell = cell;
    drag.lastPoint = point;
  };

  const endPointer = () => {
    const drag = dragRef.current;
    if (drag?.kind === "pan") setStatus("הלוח הוזז");
    else if (drag?.kind === "stroke") {
      const { stroke } = drag;
      if ((draftContext.strokes ?? []).length >= FREE_STROKE_MAX_COUNT) setStatus("הלוח מלא בציורים חופשיים. מחקו קווים כדי להמשיך.");
      else { changeStrokes("ציור חופשי", (current) => [...current, stroke]); setSelectedStrokeId(stroke.id); }
      setLiveStroke(undefined);
    }
    else if (drag?.kind === "strokeEdit") {
      if (drag.moved) {
        replaceStroke(drag.handle.kind === "size" ? "שינוי גודל צורה" : drag.handle.kind === "side" ? "הוספת נקודה" : "הזזת נקודה", drag.current);
        setStatus(drag.handle.kind === "size" ? "גודל הצורה שונה." : drag.handle.kind === "side" ? "נוספה פינה." : "הפינה הוזזה.");
      }
      setStrokeEdit(undefined); setDrawingAid(undefined);
    }
    else if (drag?.kind === "strokeMove") {
      const { id, dx, dy } = drag;
      if (dx !== 0 || dy !== 0) changeStrokes("ציור חופשי", (current) => current.map((item) => item.id === id ? translateStroke(item, dx, dy) : item));
      setStrokeMove(undefined);
    }
    else if (drag?.kind === "selection") {
      const minX = Math.min(drag.startCell.x, drag.currentCell.x); const maxX = Math.max(drag.startCell.x, drag.currentCell.x);
      const minY = Math.min(drag.startCell.y, drag.currentCell.y); const maxY = Math.max(drag.startCell.y, drag.currentCell.y);
      // Note 2: a selection frame takes every drawing it touches, whole — like
      // selecting objects in Office — instead of cutting drawings at its edge.
      const boardCells = [...cellsRef.current.values()];
      const overlays = draftContext.overlayCells ?? [];
      const touched: Point[] = [
        ...boardCells.filter((cell) => cell.x >= minX && cell.x <= maxX && cell.y >= minY && cell.y <= maxY).map((cell) => ({ x: cell.x + 0.5, y: cell.y + 0.5 })),
        ...diagonalAnalysis.visible.filter((piece) => piece.x >= minX && piece.x <= maxX + 1 && piece.y >= minY && piece.y <= maxY + 1).map((piece) => ({ x: piece.x, y: piece.y })),
      ];
      const picked = new Map<string, CellRecord>();
      const pickedStrokes = new Set<string>();
      let drawings = 0;
      for (const point of touched) {
        if (picked.has(cellKey({ x: Math.floor(point.x), y: Math.floor(point.y) }))) continue;
        const drawing = drawingAtPoint(boardCells, overlays, point);
        if (!drawing || drawing.strokeIds.some((id) => pickedStrokes.has(id))) continue;
        drawings++;
        for (const item of drawing.cells) picked.set(cellKey(item), item);
        for (const id of drawing.strokeIds) pickedStrokes.add(id);
      }
      const selection = [...picked.values()];
      const lone = [...pickedStrokes].filter((id) => !strokesOfDrawings(boardCells, overlays, selection).includes(id));
      setSelectedArea(selection.length || lone.length ? selection : undefined); setLoneStrokeIds(lone); setSelectionPreview(undefined);
      setStatus(selection.length || lone.length ? `נבחרו ${drawings} ציורים (${selection.length} משבצות). אפשר לגרור, להעתיק או למחוק.` : "לא נמצא ציור בתוך אזור הבחירה.");
    }
    else if (drag?.kind === "shapeMove") {
      const dx = drag.currentDelta.x; const dy = drag.currentDelta.y;
      if (drag.moved && (dx !== 0 || dy !== 0)) {
        const allKeys = new Set([...drag.beforeCells.keys(), ...cellsRef.current.keys()]);
        const changes = [...allKeys].flatMap((key) => {
          const before = drag.beforeCells.get(key); const after = cellsRef.current.get(key);
          return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ key, ...(before ? { before } : {}), ...(after ? { after } : {}) }];
        });
        const layersAfter = drag.currentLayers;
        const layersChanged = JSON.stringify(drag.layersBefore) !== JSON.stringify(layersAfter);
        if (changes.length || layersChanged) commitAction("הזזת ציור", changes, layersChanged ? { before: drag.layersBefore, after: layersAfter } : undefined);
        setStatus(drag.blocked ? "הציור הוזז; המיקום האחרון שבחרתם תפוס ולכן לא הוזז הלאה." : "הציור הוזז");
      } else if (drag.blocked) {
        setStatus("אי אפשר להעביר את הציור למקום תפוס.");
      } else {
        setSelectedArea(drag.sourceCells); setLoneStrokeIds(drag.strokeIds);
        setStatus(drag.overlayIds.size ? "הציור נבחר עם האלכסונים שלו. אפשר לגרור להזזה, להעתיק או למחוק." : `הציור נבחר (${drag.sourceCells.length} משבצות). אפשר לגרור להזזה או להעתיק.`);
      }
    }
    else if (drag?.kind === "courtyard") {
      const perimeter = rectanglePerimeter(drag.startCell, drag.currentCell);
      if (!perimeter) {
        setStatus("לא זוהה היקף סגור. הקיפו שטח בעל רוחב וגובה ונסו שוב.");
      } else {
        const next = new Map(cellsRef.current);
        const changes: CellChange[] = [];
        for (const point of perimeter) {
          const key = cellKey(point);
          const before = next.get(key);
          if (typeAtCell(before) === "built" || typeAtCell(before) === DOORFRAME || typeAtCell(before) === BEAM || typeAtCell(before) === LECHI) continue;
          const after = fullCell(point.x, point.y, "built");
          next.set(key, after);
          changes.push({ key, before, after });
        }
        if (changes.length > 0) {
          updateCells(next);
          commitAction("יצירת היקף חצר", changes);
        }
        setTool("quick");
        setStatus(`היקף החצר נוצר (${perimeter.length} משבצות בנוי)`);
      }
      setCourtyardBounds(undefined);
    }
    else if (drag?.kind === "diagonal") {
      const cellsToAdd = diagonalForDrag(drag.start, drag.current, drag.typeId, Boolean(drag.exact45));
      setDiagonalPreview([]);
      if (!cellsToAdd.length) {
        setStatus(drag.current.x === drag.start.x && drag.current.y === drag.start.y ? "גררו מהמשבצת לכיוון האלכסון." : "זה קו ישר — ציירו אותו בכלי הציור הרגיל.");
      } else {
        const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
        const after = { ...before, overlayCells: [...before.overlayCells, ...cellsToAdd] };
        setDraftContext((current) => ({ ...current, ...after }));
        commitAction("ציור אלכסון", [], { before, after });
        const side = analyzeDiagonals([...cellsRef.current.values()], after.overlayCells).sides.filter((item) => item.strokeId === cellsToAdd[0]!.strokeId);
        setStatus(`נוסף אלכסון של ${side.reduce((sum, item) => sum + item.length, 0)} משבצות. אפשר להמשיך אלכסון נוסף מהקצה שלו.`);
      }
    }
    else if (drag?.kind === "overlayMove") {
      if (drag.moved) {
        const after = { ...drag.layersBefore, overlayCells: drag.currentOverlayCells };
        setDraftContext((current) => ({ ...current, ...after }));
        commitAction("הזזת שורת אלכסון", [], { before: drag.layersBefore, after });
        setStatus("שורת האלכסון הוזזה");
      }
    }
    else if (drag?.kind === "textMove") {
      if (!drag.moved) setTextDialog({ annotation: drag.annotation, isNew: false });
      else {
        const after = { ...drag.layersBefore, annotations: drag.layersBefore.annotations.map((item) => item.id === drag.annotation.id ? drag.currentAnnotation : item) };
        commitAction("הזזת כיתוב", [], { before: drag.layersBefore, after });
        setStatus("הכיתוב הוזז");
      }
    }
    else if (drag?.kind === "tefach") {
      const after = cellsRef.current;
      const changes = [...new Set([...drag.base.keys(), ...after.keys()])].flatMap((key) => {
        const before = drag.base.get(key); const now = after.get(key);
        return before === now || JSON.stringify(before) === JSON.stringify(now) ? [] : [{ key, before, after: now }];
      });
      if (changes.length) commitAction(drag.target === null ? "מחיקה בטפחים" : "ציור בטפחים", changes);
      setStatus("הציור עודכן");
    }
    else if (drag?.kind === "paint" && drag.capToggle) {
      const id = drag.capToggle;
      const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
      const piece = before.overlayCells.find((item) => item.id === id);
      const nextType = nextQuickType(piece?.typeId ?? null) ?? "built";
      const after = { ...before, overlayCells: before.overlayCells.map((item) => item.id === id ? { ...item, typeId: nextType } : item) };
      setDraftContext((current) => ({ ...current, ...after }));
      commitAction("החלפת סוג אלכסון", [], { before, after });
      setStatus(`המשבצת האלכסונית היא עכשיו ${nextType === "open" ? "פרוצה" : "עומדת"}.`);
    }
    else if (drag?.kind === "paint") {
      const changes = [...drag.changes.values()].filter((change) => JSON.stringify(change.before) !== JSON.stringify(change.after));
      commitAction("ציור", changes);
      setStatus("הציור עודכן");
    }
    dragRef.current = null;
  };

  /** Sets or clears (mode undefined) the manual count of one cell in one direction, as an undoable step. */
  const setCellCount = (point: Point, direction: "horizontal" | "vertical", mode: CountMode | undefined) => {
    const key = cellKey(point);
    const before = cellsRef.current.get(key);
    if (!before || before.count?.[direction] === mode) return;
    const nextCount = { ...before.count, [direction]: mode };
    if (!mode) delete nextCount[direction];
    const { count: _old, ...rest } = before;
    const after: CellRecord = nextCount.horizontal || nextCount.vertical ? { ...rest, count: nextCount } : rest;
    const next = new Map(cellsRef.current);
    next.set(key, after);
    updateCells(next);
    setSelectedArea((current) => current?.map((item) => item.x === point.x && item.y === point.y ? after : item));
    commitAction("ספירה ידנית", [{ key, before, after }]);
    setStatus(mode ? `המשבצת ${mode === "count" ? "תיספר" : "לא תיספר"} ברצף ה${direction === "horizontal" ? "אופקי" : "אנכי"}.` : "המשבצת חזרה לכלל האוטומטי.");
  };

  const clearCountOverrides = () => {
    if (!selectedArea?.length) return;
    const next = new Map(cellsRef.current);
    const changes: CellChange[] = [];
    for (const item of selectedArea) {
      const key = cellKey(item);
      const before = next.get(key);
      if (!before?.count) continue;
      const { count: _old, ...after } = before;
      next.set(key, after);
      changes.push({ key, before, after });
    }
    if (!changes.length) return;
    updateCells(next);
    setSelectedArea(selectedArea.map((item) => next.get(cellKey(item)) ?? item));
    commitAction("איפוס ספירה ידנית", changes);
    setCountEditor(undefined);
    setStatus(`הוחזרו ${changes.length} משבצות לכלל האוטומטי.`);
  };

  /** Moves the selected cells (and the overlays/texts inside their frame) by whole cells, as one undo step. */
  const moveSelectedArea = (dx: number, dy: number) => {
    if (!selectedArea || (!selectedArea.length && !selectedStrokeIds.length)) return;
    const sourceKeys = new Set(selectedArea.map((item) => cellKey(item)));
    const before = cellsRef.current;
    if (selectedArea.some((item) => { const key = cellKey({ x: item.x + dx, y: item.y + dy }); return before.has(key) && !sourceKeys.has(key); })) {
      setStatus("אי אפשר להזיז את הציור למקום תפוס.");
      return;
    }
    const next = new Map(before);
    for (const item of selectedArea) next.delete(cellKey(item));
    const moved = selectedArea.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy }));
    for (const item of moved) next.set(cellKey(item), item);
    const keys = new Set([...sourceKeys, ...moved.map((item) => cellKey(item))]);
    const changes: CellChange[] = [...keys].flatMap((key) => {
      const b = before.get(key); const a = next.get(key);
      return JSON.stringify(b) === JSON.stringify(a) ? [] : [{ key, ...(b ? { before: b } : {}), ...(a ? { after: a } : {}) }];
    });
    const layers = drawingLayers(selectedArea, selectedStrokeIds);
    const layersBefore = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
    const layersAfter = {
      overlayCells: layersBefore.overlayCells.map((item) => layers.pieceIds.has(item.id) ? { ...item, x: item.x + dx, y: item.y + dy } : item),
      annotations: layersBefore.annotations.map((item) => layers.annotationIds.has(item.id) ? { ...item, x: item.x + dx, y: item.y + dy } : item),
    };
    const layersChanged = JSON.stringify(layersBefore) !== JSON.stringify(layersAfter);
    updateCells(next);
    if (layersChanged) setDraftContext((current) => ({ ...current, ...layersAfter }));
    commitAction("הזזת ציור", changes, layersChanged ? { before: layersBefore, after: layersAfter } : undefined);
    setSelectedArea(moved);
    setStatus("הציור הוזז");
  };
  keyActionsRef.current.moveSelectedArea = moveSelectedArea;

  const clearBoard = () => {
    if (cellsRef.current.size === 0 && !draftContext.overlayCells?.length && !draftContext.annotations?.length && !draftContext.strokes?.length) return;
    if (!window.confirm("לנקות את כל הציור הנוכחי? אפשר יהיה לבטל את הפעולה.")) return;
    const changes = [...cellsRef.current.entries()].map(([key, cell]) => ({ key, before: cell }));
    const layersBefore = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [], strokes: draftContext.strokes ?? [] };
    const layersAfter = { overlayCells: [], annotations: [], strokes: [] };
    const empty = new Map<string, CellRecord>();
    boardSessionRef.current += 1;
    sequenceSessionRef.current = null;
    sequenceGroupRef.current = null;
    updateCells(empty);
    setSelectedArea(undefined);
    setSelectedStrokeId(undefined);
    setDraftContext({});
    commitAction("ניקוי לוח", changes, { before: layersBefore, after: layersAfter });
    setStatus("הלוח נוקה");
  };

  const updateSequenceDrawing = (generated: CellRecord[]) => {
    if (!sequenceSessionRef.current) {
      const before = new Map(cellsRef.current);
      const base = new Map(before);
      for (const key of sequenceGroupRef.current?.keys ?? []) base.delete(key);
      const points = [...base.values()].map(({ x, y }) => ({ x, y }));
      const origin = sequenceGroupRef.current?.origin ?? (points.length
        ? { x: Math.max(...points.map((point) => point.x)) + 2, y: Math.max(...points.map((point) => point.y)) + 2 }
        : { x: 0, y: 0 });
      sequenceSessionRef.current = { before, base, origin };
    }
    const session = sequenceSessionRef.current;
    const next = new Map(session.base);
    const keys = new Set<string>();
    for (const cell of generated) {
      const placed = { ...cell, x: cell.x + session.origin.x, y: cell.y + session.origin.y };
      const key = cellKey({ x: placed.x, y: placed.y });
      next.set(key, placed); keys.add(key);
    }
    updateCells(next);
    sequenceGroupRef.current = { keys, origin: session.origin };
    setSelectedArea(undefined);
    if (generated.length) {
      const xs = generated.map((cell) => cell.x + session.origin.x);
      const ys = generated.map((cell) => cell.y + session.origin.y);
      setOffset({ x: canvasSize.width / 2 - ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * cellSize,
        y: canvasSize.height / 2 - ((Math.min(...ys) + Math.max(...ys) + 1) / 2) * cellSize });
    }
    setStatus(generated.length ? "הציור מהתיאור עודכן על הלוח" : "תיאור הרצף נוקה מהלוח");
  };

  const finishSequenceDrawing = () => {
    const session = sequenceSessionRef.current;
    if (!session) return;
    const after = cellsRef.current;
    const keys = new Set([...session.before.keys(), ...after.keys()]);
    const changes: CellChange[] = [];
    for (const key of keys) {
      const before = session.before.get(key); const next = after.get(key);
      if (JSON.stringify(before) !== JSON.stringify(next)) changes.push({ key, ...(before ? { before } : {}), ...(next ? { after: next } : {}) });
    }
    commitAction("ציור לפי תיאור", changes);
    sequenceSessionRef.current = null;
    sequenceGroupRef.current = { keys: new Set([...after.keys()].filter((key) => !session.base.has(key))), origin: session.origin };
  };

  const drawExperimentSegments = (segments: ExperimentSegment[]) => {
    const generated = buildSequenceCells(segments.map((segment) => ({ typeId: segment.kind, length: segment.value })), "horizontal", { x: 0, y: 0 });
    updateSequenceDrawing(generated);
    finishSequenceDrawing();
    setShowTextDiagramExperiment(false);
  };

  const openExplanationDialog = async () => {
    setDuplicateGeometry(undefined);
    try {
      const library = await loadLibrary();
      setAvailableTags([...DEFAULT_TAGS, ...library.customTags.map((tag) => tag.title)]);
      const existingExplanation = draftContext.explanationId ? library.explanations.find((item) => item.id === draftContext.explanationId) : undefined;
      const drawings = describeBoardDrawings(boardLayers(), draftContext.explanationId, library);
      setExplanationDefaults({
        drawings,
        saveMode: effectiveSaveMode(draftContext.saveMode, drawings.length, existingExplanation),
        explanation: existingExplanation ? { ...existingExplanation, title: draftContext.title || existingExplanation.title, content: draftContext.explanation ?? existingExplanation.content } : undefined,
        personalNote: draftContext.explanationId ? library.notes.find((note) => note.explanationId === draftContext.explanationId)?.content : undefined,
        title: draftContext.title,
        content: draftContext.explanation,
      });
      setShowExplanationDialog(true);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "טעינת פרטי ההסבר נכשלה");
    }
  };

  const createCustomTag = async (title: string): Promise<string> => {
    const tag = await addCustomTag(title);
    setAvailableTags((current) => [...new Set([...current, tag.title])]);
    return tag.title;
  };

  const saveCanvasText = (annotation: CanvasText) => {
    const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
    const after = { ...before, annotations: [...before.annotations.filter((item) => item.id !== annotation.id), annotation] };
    setDraftContext((current) => ({ ...current, ...after }));
    commitAction(textDialog?.isNew ? "הוספת כיתוב" : "עריכת כיתוב", [], { before, after });
    setTextDialog(undefined);
    setStatus("הכיתוב נשמר על הלוח");
  };

  const deleteCanvasText = () => {
    if (!textDialog) return;
    const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
    const after = { ...before, annotations: before.annotations.filter((item) => item.id !== textDialog.annotation.id) };
    setDraftContext((current) => ({ ...current, ...after }));
    commitAction("מחיקת כיתוב", [], { before, after });
    setTextDialog(undefined);
    setStatus("הכיתוב הוסר מהלוח");
  };

  const boardLayers = () => ({ cells: [...cellsRef.current.values()], overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [], strokes: draftContext.strokes ?? [] });

  const savedMessage = (result: Extract<SaveBoardResult, { kind: "saved" }>, fallback: string) => {
    const moved = result.movedInContainers.length ? ` ציור הוזז הצידה ב„${result.movedInContainers[0]!.containerTitle}” כי נגע בציור אחר.` : "";
    return (result.mode === "multi" ? `נשמר ככרטיס מרובה ציורים (${result.partCount === 1 ? "ציור אחד" : `${result.partCount} ציורים`})` : fallback) + moved;
  };

  const saveToLibrary = async (input: ExplanationInput, duplicateAction?: "attach", board?: BoardSaveChoice) => {
    const mode = duplicateAction ? "single" : board?.mode ?? draftContext.saveMode;
    const result = await saveBoard({ layers: boardLayers(), input, explanationId: draftContext.explanationId, baseGeometryId: draftContext.baseGeometryId, mode, partDetails: board?.partDetails, duplicateAction });
    if (result.kind === "duplicate") {
      setDuplicateGeometry(result.geometry);
      return;
    }
    setDraftContext((current) => ({ ...current, explanationId: result.explanation.id, baseGeometryId: result.geometry.id, title: input.title, explanation: input.content, ...(board ? { saveMode: board.mode } : {}) }));
    setDuplicateGeometry(undefined);
    setShowExplanationDialog(false);
    setStatus(savedMessage(result, "הציור וההסבר נשמרו בספריה"));
    setCardContextVersion((value) => value + 1);
  };

  /**
   * Saves the named board to its library card. When that card was deleted, the
   * automatic save does not bring it back; `leaving` the board then keeps the
   * drawing in the recent drafts instead, so nothing blocks and nothing is lost (D-134).
   */
  const autoSaveNamedDrawing = useCallback(async (leaving = false): Promise<false | "library" | "draft"> => {
    // A save already running finishes first: leaving must not be refused, and must not create the card twice (D-151).
    if (autoSaveInFlightRef.current) {
      if (!leaving) return false;
      while (autoSaveInFlightRef.current) await autoSaveInFlightRef.current;
    }
    const draftContext = draftContextRef.current;
    const session = boardSessionRef.current;
    const title = draftContext.title?.trim() ?? "";
    const cellsSnapshot = [...cellsRef.current.values()];
    const overlays = draftContext.overlayCells ?? [];
    const annotations = draftContext.annotations ?? [];
    if (!title || (cellsSnapshot.length === 0 && overlays.length === 0 && annotations.length === 0)) return false;
    const strokes = draftContext.strokes ?? [];
    const signature = JSON.stringify([title, draftContext.explanation ?? "", cellsSnapshot, overlays, annotations, strokes]);
    const alreadySaved = signature === autoSaveSignatureRef.current;
    if (alreadySaved && !leaving) return "library";
    let finish: () => void = () => undefined;
    autoSaveInFlightRef.current = new Promise<void>((resolve) => { finish = resolve; });
    try {
      const library = await loadLibrary();
      const existing = draftContext.explanationId ? library.explanations.find((item) => item.id === draftContext.explanationId) : undefined;
      if (draftContext.explanationId && !existing) {
        if (!leaving) {
          setStatus("הכרטיס של הציור נמחק מהספריה. לחצו „שמור בספריה” כדי לשמור אותו ככרטיס חדש.");
          return false;
        }
        const { explanationId: _deleted, baseGeometryId: _base, ...context } = draftContext;
        await saveDraftSnapshot(cellsSnapshot, context);
        return "draft";
      }
      if (alreadySaved && existing) return "library";
      const note = existing ? library.notes.find((item) => item.explanationId === existing.id)?.content ?? "" : "";
      const input: ExplanationInput = {
        title,
        source: existing?.source ?? "",
        ...(existing?.sourceReference ? { sourceReference: existing.sourceReference } : {}),
        tags: existing?.tags ?? [],
        content: draftContext.explanation ?? existing?.content ?? "",
        personalNote: note,
      };
      const layers = { cells: cellsSnapshot, overlayCells: overlays, annotations, strokes };
      const options = { layers, input, explanationId: draftContext.explanationId, baseGeometryId: draftContext.baseGeometryId, mode: draftContext.saveMode };
      let result = await saveBoard(options);
      const matchedExistingGeometry = result.kind === "duplicate";
      if (matchedExistingGeometry) result = await saveBoard({ ...options, mode: "single", duplicateAction: "attach" });
      if (result.kind !== "saved") throw new Error("שמירת הציור בספריה לא הושלמה.");
      const saved = result;
      if (session === boardSessionRef.current) {
        const link = { explanationId: saved.explanation.id, baseGeometryId: saved.geometry.id };
        autoSaveSignatureRef.current = signature;
        draftContextRef.current = { ...draftContextRef.current, ...link };
        setDraftContext((current) => ({ ...current, ...link }));
      }
      setStatus(matchedExistingGeometry ? "הציור נשמר לצד הסבר קיים לאותה צורה" : savedMessage(saved, "הציור נשמר בספריה"));
      setCardContextVersion((value) => value + 1);
      return "library";
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "השמירה האוטומטית בספריה נכשלה.");
      return false;
    } finally {
      autoSaveInFlightRef.current = null;
      finish();
    }
  }, [draftContext]);

  useEffect(() => {
    if (!loaded || !draftContext.title?.trim() || (cells.size === 0 && !draftContext.overlayCells?.length && !draftContext.annotations?.length)) return;
    window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => { void autoSaveNamedDrawing(); }, 1100);
    return () => window.clearTimeout(autoSaveTimerRef.current);
  }, [autoSaveNamedDrawing, cells, draftContext, loaded]);

  useEffect(() => {
    if (!loaded) return;
    let active = true;
    const id = draftContext.explanationId;
    if (!id) { setCardContext({ containers: [], parts: [], titles: new Map() }); return; }
    void loadLibrary().then((library) => {
      if (!active) return;
      const current = library.explanations.find((item) => item.id === id);
      setCardContext({
        current,
        containers: containersOf(id, library.explanations),
        parts: placedPartsOf(current, library),
        titles: new Map(library.explanations.map((item) => [item.id, item.title])),
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [draftContext.explanationId, cardContextVersion, loaded]);

  /** Opens a card from the library by id; with `saveFirst` the board is saved first, so nothing is lost. */
  const openCardById = async (id: string, saveFirst: boolean, skipConfirm = saveFirst) => {
    if (saveFirst && draftContext.title?.trim() && !(await autoSaveNamedDrawing(true))) return;
    try {
      const library = await loadLibrary();
      const card = library.explanations.find((item) => item.id === id);
      const geometry = card && library.geometries.find((item) => item.id === card.geometryId);
      if (!card || !geometry) { setStatus("הכרטיס כבר אינו בספריה."); return; }
      openGeometry(geometry, card, skipConfirm);
    } catch (error) { setStatus(error instanceof Error ? error.message : "פתיחת הכרטיס נכשלה"); }
  };

  const detachDrawing = async (partId: string) => {
    const container = cardContext.current;
    if (!container || !isMultiCard(container)) return;
    const title = cardContext.titles.get(partId) ?? "הציור";
    if (!window.confirm(`לנתק את „${title}” מהכרטיס „${container.title}”? הציור יישאר בספריה ככרטיס רגיל.`)) return;
    if (!(await autoSaveNamedDrawing(true))) return;
    try {
      await detachPart(container.id, partId);
      await openCardById(container.id, false, true);
      setStatus(`„${title}” נותק. הוא נשאר בספריה ככרטיס רגיל.`);
    } catch (error) { setStatus(error instanceof Error ? error.message : "הניתוק נכשל"); }
  };

  const savePartDetails = async (values: { title: string; source: string; content: string }) => {
    if (!partDetails) return;
    const library = await loadLibrary();
    const note = library.notes.find((item) => item.explanationId === partDetails.card.id)?.content ?? "";
    await updateExplanationDetails(partDetails.card.id, { ...values, tags: partDetails.card.tags, personalNote: note });
    setPartDetails(undefined);
    setCardContextVersion((value) => value + 1);
    setStatus("פרטי הציור נשמרו");
  };

  const openGeometry = (geometry: DiagramGeometry, explanation?: DiagramExplanation, skipConfirm = false): boolean => {
    const currentHasUnsavedDrawing = (cellsRef.current.size > 0 || draftContext.overlayCells?.length || draftContext.annotations?.length || draftContext.strokes?.length) && geometry.id !== draftContext.baseGeometryId;
    if (!skipConfirm && currentHasUnsavedDrawing && !window.confirm("להחליף את הטיוטה הפעילה? ציורים שכבר נשמרו בספריה יישארו שם.")) return false;
    if (explanation && isMultiCard(explanation)) {
      void openMultiCard(explanation, geometry);
      return true;
    }
    const next = new Map(geometry.cells.map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell]));
    beginBoard();
    updateCells(next);
    // An existing ordinary card keeps its form until the user changes it in the save window (D-096).
    setDraftContext(explanation ? { explanationId: explanation.id, baseGeometryId: geometry.id, title: explanation.title, explanation: explanation.content, overlayCells: geometry.overlayCells ?? [], strokes: geometry.strokes ?? [], annotations: geometry.annotations ?? [], saveMode: "single" } : { overlayCells: geometry.overlayCells ?? [], strokes: geometry.strokes ?? [], annotations: geometry.annotations ?? [] });
    setShowCanvasExplanation(false);
    setShowLibrary(false);
    setShowExplanationDialog(false);
    setDuplicateGeometry(undefined);
    setTool("quick");
    setStatus(explanation ? `נפתח: ${explanation.title}` : "הציור הקיים נפתח כטיוטה");
    return true;
  };

  /** Opens a multi-drawing card: every part is put back on the board at its own place. */
  const openMultiCard = async (explanation: DiagramExplanation, combined: DiagramGeometry) => {
    try {
      const library = await loadLibrary();
      const container = library.explanations.find((item) => item.id === explanation.id) ?? explanation;
      const placed = (container.parts ?? []).flatMap((part) => {
        const card = library.explanations.find((item) => item.id === part.explanationId);
        const geometry = card && library.geometries.find((item) => item.id === card.geometryId);
        return geometry ? [{ ...part, geometry }] : [];
      });
      const { positions, moved } = resolvePartCollisions(placed);
      const board = composeParts(placed.map((part, index) => ({ ...part, ...positions[index]! })));
      beginBoard();
      updateCells(new Map(board.cells.map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell])));
      const geometryId = library.explanations.find((item) => item.id === container.id)?.geometryId ?? combined.id;
      setDraftContext({ explanationId: container.id, baseGeometryId: geometryId, title: container.title, explanation: container.content, overlayCells: board.overlayCells, annotations: board.annotations, strokes: board.strokes, saveMode: "multi" });
      setShowCanvasExplanation(false);
      setShowLibrary(false);
      setShowExplanationDialog(false);
      setDuplicateGeometry(undefined);
      setTool("quick");
      setStatus(`נפתח כרטיס מרובה ציורים: ${container.title} (${placed.length} ציורים)${moved.length ? ". ציור שגדל הוזז הצידה כי נגע בציור אחר" : ""}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "פתיחת הכרטיס נכשלה");
    }
  };

  /** The last change is saved first, so the library never shows (and opens) an older version of the drawing on the board. */
  const openLibrary = async () => {
    while (autoSaveInFlightRef.current) await autoSaveInFlightRef.current;
    if (draftContextRef.current.title?.trim()) await autoSaveNamedDrawing(false);
    setShowLibrary(true);
  };

  const startNewDrawing = async () => {
    const hadPrevious = cellsRef.current.size > 0 || Boolean(draftContext.title?.trim() || draftContext.explanation?.trim() || draftContext.overlayCells?.length || draftContext.annotations?.length || draftContext.strokes?.length);
    const namedWithGeometry = Boolean(draftContext.title?.trim() && (cellsRef.current.size > 0 || draftContext.overlayCells?.length || draftContext.annotations?.length));
    let savedAsDraft = false;
    if (namedWithGeometry) {
      const saved = await autoSaveNamedDrawing(true);
      if (!saved) return;
      savedAsDraft = saved === "draft";
    } else if (hadPrevious) {
      try {
        await saveDraftSnapshot([...cellsRef.current.values()], draftContext);
        savedAsDraft = true;
        setStatus("הציור הקודם נשמר בטיוטות");
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "שמירת הציור הקודם נכשלה");
        return;
      }
    }
    beginBoard();
    updateCells(new Map());
    setDraftContext({});
    setShowCanvasExplanation(false);
    setPreviousDraftSaved(savedAsDraft);
    setShowLibrary(false);
    setTool("quick");
    setStatus(savedAsDraft ? "ציור חדש — הקודם נשמר בטיוטות" : namedWithGeometry ? "ציור חדש — הקודם נשמר בספריה" : "ציור חדש");
  };

  const showDraftHistory = async () => {
    try { setRecentDrafts(await loadDraftSnapshots()); setShowRecentDrafts(true); }
    catch (error) { setStatus(error instanceof Error ? error.message : "טעינת הטיוטות נכשלה"); }
  };

  const openRecentDrawings = async () => {
    setShowLibrary(false);
    await showDraftHistory();
  };

  const openSavedDraft = async (draft: StoredDraft) => {
    try {
      if (cellsRef.current.size > 0 || draftContext.title?.trim() || draftContext.explanation?.trim() || draftContext.overlayCells?.length || draftContext.annotations?.length || draftContext.strokes?.length) {
        await saveDraftSnapshot([...cellsRef.current.values()], draftContext);
      }
      const restored = await activateDraftSnapshot(draft.id);
      const next = new Map(restored.cells.map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell]));
      beginBoard();
      updateCells(next);
      setDraftContext({ explanationId: restored.explanationId, baseGeometryId: restored.baseGeometryId, title: restored.title ?? "", explanation: restored.explanation ?? "", overlayCells: restored.overlayCells ?? [], strokes: restored.strokes ?? [], annotations: restored.annotations ?? [], saveMode: restored.saveMode });
      setShowRecentDrafts(false);
      setPreviousDraftSaved(false);
      setStatus("הטיוטה נפתחה");
    } catch (error) { setStatus(error instanceof Error ? error.message : "פתיחת הטיוטה נכשלה"); }
  };

  const removeSavedDraft = async (draft: StoredDraft) => {
    if (!window.confirm(`למחוק את הטיוטה „${draft.title || "ציור ללא שם"}”?`)) return;
    try { await deleteDraftSnapshot(draft.id); setRecentDrafts(await loadDraftSnapshots()); }
    catch (error) { setStatus(error instanceof Error ? error.message : "מחיקת הטיוטה נכשלה"); }
  };

  // The diagonal cell under the right-click (none when a wall cell is there), and the drawing it or the wall belongs to (D-126).
  const contextPiece = cellContextMenu && !cells.has(cellKey(cellContextMenu.cell)) ? overlayCellAtPoint(diagonalAnalysis.visible, cellContextMenu.point) : undefined;
  const contextPick = cellContextMenu
    ? (selectedArea?.some((cell) => cell.x === cellContextMenu.cell.x && cell.y === cellContextMenu.cell.y) || (contextPiece && selectedPieceIds.has(contextPiece.id)))
      ? { cells: selectedArea!, strokeIds: selectedStrokeIds }
      : drawingAtPoint(cellList, draftContext.overlayCells ?? [], cellContextMenu.point) ?? { cells: [], strokeIds: [] }
    : { cells: [], strokeIds: [] };
  const contextDrawing = contextPick.cells;
  const contextHasDrawing = contextPick.cells.length > 0 || contextPick.strokeIds.length > 0;
  const selectContextDrawing = () => {
    setSelectedArea(contextPick.cells);
    setLoneStrokeIds(contextPick.strokeIds.filter((id) => !strokesOfDrawings(cellList, draftContext.overlayCells ?? [], contextPick.cells).includes(id)));
  };
  /** Sets the type of diagonal cells (one cell, or a whole diagonal) from the right-click menu. */
  const setDiagonalType = (ids: Set<string>, typeId: string, label: string) => {
    const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
    const after = { ...before, overlayCells: before.overlayCells.map((item) => ids.has(item.id) ? { ...item, typeId } : item) };
    setDraftContext((current) => ({ ...current, ...after }));
    commitAction(label, [], { before, after });
    setStatus(typeId === DOORFRAME ? "האלכסון סומן כצורת הפתח." : typeId === BEAM ? "האלכסון סומן כקורה." : typeId === "open" ? "האלכסון סומן כפרוץ." : "האלכסון סומן כעומד.");
  };
  const activePart = (() => {
    const hovered = hoveredPartId ? [...partByCell.values()].find((info) => info.explanationId === hoveredPartId) : undefined;
    if (hovered) return hovered;
    const first = selectedArea?.[0];
    return first ? partByCell.get(cellKey(first)) : undefined;
  })();
  // "כל ציור בנפרד" in the board's export window (D-100): every separate drawing, named like its own card.
  const boardExportParts = useMemo(() => activeRibbonTab !== "home" ? undefined : (() => {
    const drawings = splitBoardIntoDrawings({ cells: cellList, overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [], strokes: draftContext.strokes ?? [] });
    if (drawings.length < 2) return undefined;
    return drawings.map((drawing, index) => {
      const first = drawing.cells[0];
      const part = first ? partByCell.get(cellKey(first)) : undefined;
      return { title: part?.title || automaticPartTitle(draftContext.title ?? "", index), cells: drawing.cells, overlayCells: drawing.overlayCells, annotations: drawing.annotations, strokes: drawing.strokes, geometryVersion: drawing.overlayCells.length || drawing.annotations.length ? 2 : 1 };
    });
  })(), [activeRibbonTab, cellList, draftContext.annotations, draftContext.overlayCells, draftContext.strokes, draftContext.title, partByCell]);
  const contextPart = cellContextMenu ? partByCell.get(cellKey(cellContextMenu.cell)) ?? (contextPick.cells[0] ? partByCell.get(cellKey(contextPick.cells[0])) : undefined) : undefined;
  const legendGroup = <div className="ribbon-group legend-group"><div className="ribbon-group-actions"><div className="legend" aria-label="מקרא סוגי משבצות">{CELL_TYPES.map((type) => <span key={type.id}><i className={`legend-swatch ${type.id}`} />{type.label}</span>)}<span><i className="legend-swatch empty" />ריק</span><span><i className="legend-swatch built-not-counted" />בנוי, לא נספר</span><span><i className="legend-swatch open-not-counted" />פרוץ, לא נספר</span></div></div><span className="ribbon-group-title">מקרא</span></div>
  if (showLibrary) return <LibraryScreen
    onBack={() => setShowLibrary(false)}
    onRecent={() => void openRecentDrawings()}
    onNew={startNewDrawing}
    onOpen={openGeometry}
    onBackup={() => { setShowLibrary(false); setShowBackupDialog(true); }}
  />;

  return (
    <main className={`app-shell${isFullscreen ? " is-fullscreen" : ""}`}>
      <header className="topbar">
        <img className="brand-mark" src={`${import.meta.env.BASE_URL}icon/icon.png`} alt="" />
        <div className="brand-copy"><p className="eyebrow">מחברת עירובין</p><textarea rows={2} maxLength={240} className="document-title" aria-label="שם הציור" placeholder="ציור ללא שם" value={draftContext.title ?? ""} style={{ fontSize: `${Math.max(12, 16 - Math.max(0, (draftContext.title?.length ?? 0) - 24) * 0.08)}px` }} onChange={(event) => setDraftContext((current) => ({ ...current, title: event.target.value }))} /></div>
        <div className={`draft-badge save-${saveState}`} role="status" aria-label={saveState === "loading" ? "טוען" : saveState === "saving" ? "שומר" : saveState === "error" ? "שגיאת שמירה" : "נשמר"} title={saveState === "error" ? status : undefined}><span /></div>
        <ToolbarIconButton icon="backup" label={`${backupStatus.shouldBackup ? "מומלץ לגבות" : "גיבוי והעברה"} · גיבוי אחרון: ${formatBackupDate(backupStatus.lastBackupAt)}`} className={backupStatus.shouldBackup ? "backup-due-button" : ""} onClick={() => setShowBackupDialog(true)} />
      </header>

      <section className="workbench" aria-label="לוח העבודה">
        <div className="toolbar">
          <div className="ribbon-tabs" role="tablist" aria-label="כלי הלוח">
            <div className="quick-access" role="toolbar" aria-label="גישה מהירה">
              <ToolbarIconButton icon="save" label="שמור בספריה" onClick={() => void openExplanationDialog()} />
              <ToolbarIconButton icon="undo" label="ביטול (Ctrl+Z)" disabled={history.past.length === 0} onClick={() => applyHistory("undo")} />
              <ToolbarIconButton icon="redo" label="ביצוע מחדש (Ctrl+Y)" disabled={history.future.length === 0} onClick={() => applyHistory("redo")} />
            </div>
            {([["home", "בית"], ["free", "ציור חופשי"], ["view", "תצוגה"], ["description", "ציור לפי תיאור"]] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={activeRibbonTab === id} className={activeRibbonTab === id ? "active" : ""} onClick={() => setActiveRibbonTab(id)}>{label}</button>)}
            <WorkspaceTabs active="board" onBoard={() => setShowLibrary(false)} onLibrary={() => void openLibrary()} onRecent={() => void openRecentDrawings()} />
          </div>
          {activeRibbonTab !== "description" ? <div className="ribbon-actions" role="toolbar" aria-label="פקודות הלוח">
            {activeRibbonTab === "home" && <>
              <div className="ribbon-group draw-tools-group"><div className="ribbon-group-actions">
                <ToolbarIconButton icon="quick" label="ציור והחלפה מהירה (עומד / פרוץ)" aria-pressed={tool === "quick"} className={tool === "quick" ? "selected" : ""} onClick={() => setTool("quick")} />
                <ToolbarIconButton icon="erase" label="מחיקה" aria-pressed={tool === "erase"} className={tool === "erase" ? "selected" : ""} onClick={() => setTool("erase")} />
                <ToolbarIconButton icon="doorframe" label="צורת הפתח — לחיצה או גרירה מציירות" aria-pressed={tool === "doorframe"} className={tool === "doorframe" ? "selected" : ""} onClick={() => setTool("doorframe")} />
                <ToolbarIconButton icon="beam" label="קורה — לחיצה או גרירה מציירות" aria-pressed={tool === "beam"} className={tool === "beam" ? "selected" : ""} onClick={() => setTool("beam")} />
                <ToolbarIconButton icon="lechi" label="לחי — לחיצה ליד עומד מציבה" aria-pressed={tool === "lechi"} className={tool === "lechi" ? "selected" : ""} onClick={() => { setTool("lechi"); setLechiPointer(undefined); setStatus("לחי: הזיזו את העכבר אל עומד ולחצו להצבה."); }} />
                <ToolbarIconButton icon="courtyard" label="חצר מלבנית" aria-pressed={tool === "courtyard"} className={tool === "courtyard" ? "selected" : ""} onClick={() => { setTool("courtyard"); setSelectedArea(undefined); }} />
                <ToolbarIconButton icon="diagonal" label="קו אלכסוני — מתחיל מנקודת רשת, בזוויות של 45°" aria-pressed={tool === "diagonal"} className={tool === "diagonal" ? "selected" : ""} onClick={() => setTool("diagonal")} />
                <ToolbarIconButton icon="split" label="חלוקת משבצת — אחרי הלחיצה לחצו על משבצת בציור" aria-pressed={subdividePicking} className={subdividePicking ? "selected" : ""} onClick={() => { setSubdividePicking((on) => !on); setStatus("חלוקת משבצת: לחצו על משבצת בציור."); }} />
                <ToolbarIconButton icon="tefach" label="טפחים — כל משבצת היא אמה ומתחלקת ל־6×6 טפחים" aria-pressed={tefachMode} className={tefachMode ? "selected" : ""} onClick={toggleTefachMode} />
              </div><span className="ribbon-group-title">כלי ציור</span></div>
              <div className="ribbon-group"><div className="ribbon-group-actions">
                <ToolbarIconButton icon="text" label="כתיבה על הלוח" aria-pressed={tool === "text" && !commentMode} className={tool === "text" && !commentMode ? "selected" : ""} onClick={() => { setTool("text"); setCommentMode(false); }} />
                <ToolbarIconButton icon="feedback" label="הערה צפה — מוצגת כשמעבירים את העכבר על הציור" aria-pressed={tool === "text" && commentMode} className={tool === "text" && commentMode ? "selected" : ""} onClick={() => { setTool("text"); setCommentMode(true); }} />
              </div><span className="ribbon-group-title">הוספה</span></div>
              <div className="ribbon-group"><div className="ribbon-group-actions">
                <ToolbarIconButton icon="select" label="בחירה — לחיצה בוחרת ציור שלם, גרירת מסגרת בוחרת את כל הציורים שבה" aria-pressed={tool === "select"} className={tool === "select" ? "selected" : ""} onClick={() => { setTool("select"); setStatus("לחצו על ציור כדי לבחור את כולו, או גררו מסגרת לבחירת כל הציורים שבתוכה."); }} />
                <ToolbarIconButton icon="close" label="בטל בחירה (Esc)" disabled={!selectedArea} onClick={() => { setSelectedArea(undefined); setCountEditMode(false); setCountEditor(undefined); }} />
              </div><span className="ribbon-group-title">בחירה</span></div>
              <div className="ribbon-group"><div className="ribbon-group-actions">
                <ToolbarIconButton icon="copy" label="העתק (Ctrl+C) — להדבקה בלוח או כתמונה ב-Word" disabled={!selectedArea} onClick={() => copyBoth()} />
                <ToolbarIconButton icon="copyPicture" label="העתק כתמונה ל-Word — הציור שנבחר, ובלי בחירה כל הלוח" disabled={!cellList.length && !draftContext.overlayCells?.length && !draftContext.annotations?.length && !draftContext.strokes?.length} onClick={() => void copyPicture()} />
                <ToolbarIconButton icon="cut" label="גזור (Ctrl+X)" disabled={!selectedArea} onClick={() => cutSelectedArea()} />
                <ToolbarIconButton icon="paste" label="הדבק (Ctrl+V) — לחצו במקום הרצוי" disabled={!hasCanvasClipboard} aria-pressed={tool === "paste"} className={tool === "paste" ? "selected" : ""} onClick={() => { setTool("paste"); setStatus("לחצו בלוח כדי למקם את הציור שהועתק."); }} />
                <ToolbarIconButton icon="clear" label="נקה את כל העמוד (מוחק את הלוח והקווים, אפשר לבטל)" className="danger-icon" onClick={clearBoard} />
              </div><span className="ribbon-group-title">לוח העריכה</span></div>
              <div className="ribbon-group"><div className="ribbon-group-actions">
                <ToolbarIconButton icon="numbers" label="ספירה ידנית — קביעה למשבצת אם תיספר, כשהכלל האוטומטי לא מתאים" aria-pressed={countEditMode} className={countEditMode ? "selected" : ""} disabled={!selectedArea} onClick={() => { setTool("select"); setCountEditor(undefined); setCountEditMode((on) => !on); }} />
                <ToolbarIconButton icon="reset" label={`החזר את הנבחר לספירה האוטומטית${selectedOverrides ? ` (${selectedOverrides})` : ""}`} disabled={!selectedOverrides} onClick={clearCountOverrides} />
              </div><span className="ribbon-group-title">ספירה</span></div>
            </>}
            {activeRibbonTab === "view" && <>
              <div className="ribbon-group"><div className="ribbon-group-actions"><ToolbarIconButton icon="zoomOut" label="הקטן משבצות" disabled={cellSize <= MIN_CELL_SIZE} onClick={() => adjustZoom(-1)} /><output className="zoom-output" aria-live="polite">{Math.round(cellSize / DEFAULT_CELL_SIZE * 100)}%</output><ToolbarIconButton icon="zoomIn" label="הגדל משבצות" disabled={cellSize >= MAX_CELL_SIZE} onClick={() => adjustZoom(1)} /><ToolbarIconButton icon="reset" label="איפוס גודל תצוגה" onClick={resetZoom} /></div><span className="ribbon-group-title">זום</span></div>
              <div className="ribbon-group"><div className="ribbon-group-actions"><ToolbarIconButton icon="fullscreen" label={isFullscreen ? "צא ממסך מלא" : "מסך מלא — הלוח על כל המסך"} aria-pressed={isFullscreen} className={isFullscreen ? "selected" : ""} onClick={() => void toggleFullscreen()} /></div><span className="ribbon-group-title">מסך</span></div>
              <div className="ribbon-group"><div className="ribbon-group-actions"><ToolbarIconButton icon="numbers" label={showRunNumbers ? "הסתר מספרי רצפים" : "הצג מספרי רצפים"} aria-pressed={showRunNumbers} className={showRunNumbers ? "selected" : ""} onClick={() => setShowRunNumbers((visible) => !visible)} /></div><span className="ribbon-group-title">ציור</span></div>

            </>}
            {activeRibbonTab === "free" && <>
              <div className="ribbon-group free-group"><div className="ribbon-group-actions">
                <button type="button" className="free-option" aria-pressed={tool === "free" && freeShape === "freehand"} onClick={() => { setFreeShape("freehand"); setTool("free"); setSelectedArea(undefined); setStatus("ציור חופשי: גררו על הלוח כדי לצייר."); }}><FreeOptionIcon name="freehand" /><span>חופשי</span></button>
                <button type="button" className="free-option" aria-pressed={tool === "free" && freeShape === "straight"} title="קו ישר: גררו. עם Shift הקו נצמד לזוויות של 45°" onClick={() => { setFreeShape("straight"); setTool("free"); setSelectedArea(undefined); setStatus("קו ישר: גררו מנקודת ההתחלה לנקודת הסיום. Shift נועל זווית של 45°."); }}><FreeOptionIcon name="straight" /><span>ישר</span></button>
                <button type="button" className="free-option" aria-pressed={tool === "free" && freeShape === "arrow"} title="חץ: גררו מהזנב אל הראש. עם Shift החץ נצמד לזוויות של 45°" onClick={() => { setFreeShape("arrow"); setTool("free"); setSelectedArea(undefined); setStatus("חץ: גררו מהזנב אל הראש. Shift נועל זווית של 45°."); }}><FreeOptionIcon name="arrow" /><span>חץ</span></button>
                <button type="button" className="free-option" aria-pressed={tool === "free" && freeShape === "polygon"} title="צורה חופשית: לחצו נקודות אחת אחרי השנייה. לחיצה כפולה על הנקודה הראשונה סוגרת את הצורה. לחיצה כפולה במקום אחר, Enter או Esc מסיימים קו פתוח" onClick={() => { setFreeShape("polygon"); setTool("free"); setSelectedArea(undefined); setStatus("צורה חופשית: לחצו נקודות על הלוח. לחיצה כפולה על הנקודה הראשונה סוגרת את הצורה (אם הסגירה פעילה). לחיצה כפולה במקום אחר, Enter או Esc מסיימים קו פתוח."); }}><FreeOptionIcon name="polygon" /><span>צורה חופשית</span></button>
                <button type="button" className="free-option" aria-pressed={!polygonCloses} title={polygonCloses ? "סגירה פעילה: לחיצה כפולה על הנקודה הראשונה סוגרת את הצורה. לחצו כדי לכבות ולהשאיר קו פתוח לפי הזוויות שבחרתם" : "סגירה כבויה: הצורה נשארת קו פתוח לפי הנקודות. לחצו כדי להפעיל סגירה"} onClick={() => setPolygonCloses((on) => !on)}><FreeOptionIcon name="close" /><span>{polygonCloses ? "סגירה" : "בלי סגירה"}</span></button>
              </div><span className="ribbon-group-title">צורה</span></div>
              <div className="ribbon-group free-group"><div className="ribbon-group-actions">
                <button type="button" className="free-option" aria-pressed={freeStyle.kind === "pen"} title="עט: קו אטום" onClick={() => restyleSelected({ kind: "pen" })}><FreeOptionIcon name="pen" /><span>עט</span></button>
                <button type="button" className="free-option" aria-pressed={freeStyle.kind === "marker"} title="טוש: קו שקוף למחצה" onClick={() => restyleSelected({ kind: "marker" })}><FreeOptionIcon name="marker" /><span>טוש</span></button>
              </div><span className="ribbon-group-title">סוג</span></div>
              <div className="ribbon-group free-group"><div className="ribbon-group-actions">
                <button type="button" className="free-option" aria-pressed={!freeStyle.dashed} title="קו רצוף" onClick={() => restyleSelected({ dashed: undefined })}><FreeOptionIcon name="solid" /><span>רצוף</span></button>
                <button type="button" className="free-option" aria-pressed={Boolean(freeStyle.dashed)} title="קו מקווקו (שבור למקטעים)" onClick={() => restyleSelected({ dashed: true })}><FreeOptionIcon name="dashed" /><span>מקווקו</span></button>
              </div><span className="ribbon-group-title">קו</span></div>
              <div className="ribbon-group free-group"><div className="ribbon-group-actions free-swatches">
                {FREE_STROKE_COLORS.map((color) => <button key={color} type="button" className={`free-color-swatch${freeStyle.color === color ? " selected" : ""}`} style={{ background: color }} title={`צבע ${color}`} aria-label={`צבע ${color}`} aria-pressed={freeStyle.color === color} onClick={() => restyleSelected({ color })} />)}
              </div><span className="ribbon-group-title">מסגרת הקו</span></div>
              <div className="ribbon-group free-group"><div className="ribbon-group-actions free-fill-swatches">
                <button type="button" className={`free-color-swatch free-same-fill${freeStyle.fill !== undefined && freeStyle.fill === freeStyle.color ? " selected" : ""}`} style={{ background: freeStyle.color }} title="צבע המילוי כמו המסגרת" aria-label="צבע המילוי כמו המסגרת" aria-pressed={freeStyle.fill !== undefined && freeStyle.fill === freeStyle.color} onClick={() => restyleSelected({ fill: freeStyle.color })} />
                <button type="button" className={`free-color-swatch free-no-fill${freeStyle.fill === undefined ? " selected" : ""}`} title="בלי מילוי: הקו בצבע המסגרת בלבד" aria-label="בלי מילוי: הקו בצבע המסגרת בלבד" aria-pressed={freeStyle.fill === undefined} onClick={() => restyleSelected({ fill: undefined })} />
                {FREE_STROKE_FILL_COLORS.map((color) => <button key={color} type="button" className={`free-color-swatch${freeStyle.fill === color ? " selected" : ""}`} style={{ background: color }} title={`צבע מילוי ${color}`} aria-label={`צבע מילוי ${color}`} aria-pressed={freeStyle.fill === color} onClick={() => restyleSelected({ fill: color })} />)}
              </div><span className="ribbon-group-title">מילוי הקו</span></div>
              <div className="ribbon-group free-group"><div className="ribbon-group-actions free-widths">
                {FREE_STROKE_WIDTHS.map((width) => <button key={width} type="button" className={`free-width-button${freeStyle.width === width ? " selected" : ""}`} title={`עובי ${width} פיקסלים`} aria-label={`עובי ${width} פיקסלים`} aria-pressed={freeStyle.width === width} onClick={() => restyleSelected({ width })}><i style={{ height: width }} /><span>{width}</span></button>)}
                <label className="free-width-input" title="עובי קו במספר, בין 1 ל-40 פיקסלים (אפשר חצאים, למשל 2.5)">
                  <input type="number" min={1} max={40} step={0.5} value={widthText} aria-label="עובי קו במספר (1 עד 40)" onChange={(event) => {
                    setWidthText(event.target.value);
                    const value = Number(event.target.value);
                    if (event.target.value.trim() !== "" && Number.isFinite(value) && value >= 1 && value <= 40) restyleSelected({ width: value });
                  }} onBlur={() => setWidthText(String(freeStyle.width))} />
                  <span>פיקסלים</span>
                </label>
              </div><span className="ribbon-group-title">עובי</span></div>
            </>}
            {activeRibbonTab === "home" && <>
              <div className="ribbon-group"><div className="ribbon-group-actions"><ToolbarIconButton icon="new" label="ציור חדש" onClick={startNewDrawing} /><ToolbarIconButton icon="recent" label="ציורים קודמים" onClick={() => void openRecentDrawings()} /></div><span className="ribbon-group-title">ציור</span></div>
              <div className="ribbon-group"><div className="ribbon-group-actions"><DiagramExportActions parts={boardExportParts} cells={cellList} overlayCells={draftContext.overlayCells} annotations={draftContext.annotations} strokes={draftContext.strokes} geometryVersion={draftContext.overlayCells?.length || draftContext.annotations?.length ? 2 : 1} /></div><span className="ribbon-group-title">ייצוא</span></div>
              <div className="ribbon-group"><div className="ribbon-group-actions"><ToolbarIconButton icon="backup" label="גיבוי והעברה" onClick={() => setShowBackupDialog(true)} />{!isOtzariaHost() && <ToolbarIconButton icon="folder" label="תיקיית נתונים" onClick={() => setShowFolderSettings(true)} />}</div><span className="ribbon-group-title">נתונים</span></div>
              {legendGroup}
            </>}
          </div> : <div className="ribbon-panel"><SequenceComposer onChange={updateSequenceDrawing} onFinish={finishSequenceDrawing} onOpenTextExperiment={ENABLE_TEXT_DIAGRAM_EXPERIMENT ? () => setShowTextDiagramExperiment(true) : undefined} /></div>}
        </div>

        <div className="canvas-viewport" ref={viewportRef} style={{ backgroundSize: `${cellSize}px ${cellSize}px`, backgroundPosition: `${offset.x}px ${offset.y}px`, backgroundImage: `linear-gradient(to right, rgba(112, 130, 145, ${Math.min(0.55, 0.3 * cellSize / DEFAULT_CELL_SIZE)}) 1px, transparent 1px), linear-gradient(to bottom, rgba(112, 130, 145, ${Math.min(0.55, 0.3 * cellSize / DEFAULT_CELL_SIZE)}) 1px, transparent 1px)` }}>
          <div className="compass-label compass-north" aria-hidden="true">צפון</div><div className="compass-label compass-south" aria-hidden="true">דרום</div><div className="compass-label compass-east" aria-hidden="true">מזרח</div><div className="compass-label compass-west" aria-hidden="true">מערב</div>
          <div className="canvas-note-anchor">
            <button type="button" className={`canvas-note-toggle ${showCanvasExplanation ? "active" : ""}`} aria-label="הסבר לציור" aria-expanded={showCanvasExplanation} onClick={() => setShowCanvasExplanation((open) => !open)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M7 10h8M7 14h5" /></svg><span>הסבר</span></button>
            {showCanvasExplanation && <section className="canvas-note-popover" aria-label="הסבר לציור"><div className="canvas-note-heading"><strong>הסבר לציור</strong><button type="button" className="icon-button" aria-label="סגור הסבר" onClick={() => setShowCanvasExplanation(false)}>×</button></div><textarea autoFocus value={draftContext.explanation ?? ""} onChange={(event) => setDraftContext((current) => ({ ...current, explanation: event.target.value }))} placeholder="כתוב כאן את ההסבר. הוא יישמר יחד עם הטיוטה." rows={6} /><button type="button" className="text-button canvas-note-library" onClick={() => void openExplanationDialog()}>פרטי מקור ותגיות בספריה…</button></section>}
          </div>
          <canvas
            ref={canvasRef}
            tabIndex={0}
            onWheel={onCanvasWheel}
            aria-label="לוח משבצות אינסופי. לחיצה וגרירה מציירות. החזקת רווח וגרירה מזיזה את הלוח."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(event) => { onPointerMove(event); endPointer(); }}
            onPointerCancel={endPointer}
            onPointerLeave={() => { setLechiPointer(undefined); setHoveredNoteId(undefined); setHoveredPartId(undefined); }}
            onContextMenu={onCanvasContextMenu}
          />
          {cardContext.containers.length > 0 && !isMultiCard(cardContext.current) && <div className="part-of-banner" role="note">{cardContext.containers.map((container) => <span key={container.id}>חלק מ: <button type="button" className="text-button" title="פתח את הכרטיס מרובה הציורים" onClick={() => void openCardById(container.id, true)}>{container.title}</button></span>)}</div>}
          {countEditMode && !countEditor && <div className="count-edit-banner" role="status">ספירה ידנית: לחצו על משבצת בציור הנבחר · Esc ליציאה</div>}
          {countEditor && (() => {
            const record = cells.get(cellKey(countEditor.cell));
            if (!record) return null;
            const key = cellKey(countEditor.cell);
            const withoutOverride = cellList.map((item) => item.x === record.x && item.y === record.y ? { x: item.x, y: item.y, regions: item.regions } : item);
            const rows = [["horizontal", "ברצף האופקי (מזרח–מערב)"], ["vertical", "ברצף האנכי (צפון–דרום)"]] as const;
            return <section className="count-editor" style={{ left: `${Math.max(8, countEditor.left)}px`, top: `${Math.max(8, countEditor.top)}px` }} aria-label="ספירה ידנית למשבצת">
              <div className="count-editor-heading"><strong>ספירה ידנית למשבצת</strong><button type="button" className="icon-button" aria-label="סגור" onClick={() => setCountEditor(undefined)}>×</button></div>
              {rows.map(([direction, label]) => {
                const automatic = excludedCellKeys(withoutOverride, direction).has(key) ? "לא נספרת" : "נספרת";
                const current = record.count?.[direction];
                return <div className="count-editor-row" key={direction}>
                  <span>{label}</span>
                  <div className="count-editor-choices" role="radiogroup" aria-label={label}>
                    <button type="button" role="radio" aria-checked={!current} className={!current ? "selected" : ""} onClick={() => setCellCount(countEditor.cell, direction, undefined)}>אוטומטי <small>({automatic})</small></button>
                    <button type="button" role="radio" aria-checked={current === "count"} className={current === "count" ? "selected" : ""} onClick={() => setCellCount(countEditor.cell, direction, "count")}>נספרת</button>
                    <button type="button" role="radio" aria-checked={current === "skip"} className={current === "skip" ? "selected" : ""} onClick={() => setCellCount(countEditor.cell, direction, "skip")}>לא נספרת</button>
                  </div>
                </div>;
              })}
              <p className="count-editor-note">הקביעה גוברת על כללי הפינות וה-T רק במשבצת הזו. סימן כתום בפינת המשבצת מראה שיש בה קביעה ידנית.</p>
            </section>;
          })()}
          <input className="canvas-scrollbar canvas-scrollbar-horizontal" type="range" min={canvasScrollRange.minX} max={canvasScrollRange.maxX} step="0.25" value={canvasScrollRange.x} aria-label="גלילה אופקית בלוח" title="גררו כדי לגלול לצדדים" onChange={(event) => setOffset((current) => ({ ...current, x: -Number(event.target.value) * cellSize }))} />
          <input className="canvas-scrollbar canvas-scrollbar-vertical" type="range" min={canvasScrollRange.minY} max={canvasScrollRange.maxY} step="0.25" value={canvasScrollRange.y} aria-label="גלילה אנכית בלוח" title="גררו כדי לגלול למעלה ולמטה" onChange={(event) => setOffset((current) => ({ ...current, y: -Number(event.target.value) * cellSize }))} />
          {(drawingSummary || activePart) && <div className="wall-summary" role="status" aria-label="סיכום הציור הנבחר" title="עומד בכחול כהה, פרוץ באפור">
            {/* Office-style status bar (notes 6, 7): information only; the commands are in the ribbon and on right-click. */}
            {activePart && <span className="summary-item summary-part">ציור {activePart.index + 1} מתוך {activePart.total} · {activePart.title}</span>}
            {drawingSummary && <span className="summary-item summary-general"><strong>{drawingSummary.drawings > 1 ? `סיכום כללי (${drawingSummary.drawings} ציורים)` : drawingSummary.isRectangle ? "סיכום החצר" : "סיכום כללי"}</strong> <SummaryNumbers value={drawingSummary.total} /></span>}
            {drawingSummary?.sides?.map((side) => <span className="summary-item summary-side" key={side.name}>{side.name} <SummaryNumbers value={side} /></span>)}
            {countEditMode && <span className="summary-item summary-mode">ספירה ידנית פעילה · Esc ליציאה</span>}
          </div>}
          {cells.size === 0 && <div className="canvas-hint" aria-hidden="true"><span>＋</span><br />הלוח שלך מתחיל כאן</div>}
        </div>

        <p className="visually-hidden" role="status" aria-live="polite">{status}</p>
      </section>

      {showExplanationDialog && <ExplanationDialog
        key={explanationDefaults?.explanation?.id ?? "new-explanation"}
        defaults={explanationDefaults}
        tags={availableTags}
        duplicate={duplicateGeometry}
        onCancel={() => { setShowExplanationDialog(false); setDuplicateGeometry(undefined); }}
        onSave={(input, board) => saveToLibrary(input, undefined, board)}
        onAttachDuplicate={(input) => saveToLibrary(input, "attach")}
        onAddTag={createCustomTag}
        onOpenDuplicate={() => {
          if (duplicateGeometry && openGeometry(duplicateGeometry)) setShowExplanationDialog(false);
        }}
        onBackToEditing={() => setDuplicateGeometry(undefined)}
      />}

      {partDetails && <PartDetailsDialog card={partDetails.card} containerTitle={partDetails.containerTitle} onCancel={() => setPartDetails(undefined)} onSave={savePartDetails} />}
      {showBackupDialog && <BackupDialog onClose={() => setShowBackupDialog(false)} onExport={exportBackup} onImport={importBackup} backupStatus={backupStatus} />}
      {showFolderSettings && <FolderSettingsDialog path={dataFolder?.dataDirectory ?? ""} fileName={dataFolder?.fileName ?? "eruvin-notebook-data.json"} syncStatus={folderSyncStatus} error={folderSyncError} onChoose={() => void chooseDataFolder()} onReload={() => void reloadDataFolder()} onRestore={restoreDataCopy} onClose={() => setShowFolderSettings(false)} />}
      {textDialog && <CanvasTextDialog value={textDialog.annotation} isNew={textDialog.isNew} onSave={saveCanvasText} onDelete={deleteCanvasText} onCancel={() => setTextDialog(undefined)} />}
      {showRecentDrafts && <RecentDraftsDialog drafts={recentDrafts} onClose={() => setShowRecentDrafts(false)} onOpen={(draft) => void openSavedDraft(draft)} onDelete={(draft) => void removeSavedDraft(draft)} />}
      {folderNotice && <div className="saved-draft-toast folder-notice" role="alert"><span>{folderNotice.text}</span><button type="button" className="text-button" onClick={() => { setShowFolderSettings(true); setFolderNotice(undefined); }}>תיקיית נתונים</button><button type="button" className="icon-button" aria-label="סגור הודעה" onClick={() => setFolderNotice(undefined)}>×</button></div>}
      {copyNotice && <div className="saved-draft-toast copy-notice" role="status"><span>{copyNotice}</span></div>}
      {previousDraftSaved && <div className="saved-draft-toast" role="status"><span>הציור הקודם נשמר.</span><button type="button" className="text-button" onClick={() => void showDraftHistory()}>פתח ציורים קודמים</button><button type="button" className="icon-button" aria-label="סגור הודעה" onClick={() => setPreviousDraftSaved(false)}>×</button></div>}
      <FeedbackButton variant="floating" label="הערה למפתח" context={{ location: "לוח הציור", targetId: draftContext.explanationId ?? draftContext.baseGeometryId, targetLabel: draftContext.title?.trim() || "ציור ללא שם", details: `כלי פעיל: ${tool}` }} />
      <ToolbarIconButton icon="new" label="הוסף ציור חדש" className="floating-new-button" onClick={startNewDrawing} />
      {cellContextMenu && <>
        <button type="button" className="context-menu-dismiss" aria-label="סגור תפריט משבצת" onClick={() => setCellContextMenu(undefined)} />
        <div className="cell-context-menu" role="menu" style={{ left: cellContextMenu.left, top: cellContextMenu.top }}>
          {cellContextMenu.stroke && (() => {
            const { id, point } = cellContextMenu.stroke;
            const shape = (draftContext.strokes ?? []).find((item) => item.id === id);
            if (!shape) return null;
            const side = nearestSide(shape, cellContextMenu.point);
            const run = (action: () => void) => () => { action(); setCellContextMenu(undefined); };
            return <>
              {point !== undefined && shape.points.length > 2 && <button type="button" role="menuitem" onClick={run(() => deleteStrokePoint(shape, point))}>מחק נקודה</button>}
              {point === undefined && side && <button type="button" role="menuitem" onClick={run(() => { replaceStroke("הוספת נקודה", insertStrokePoint(shape, side.index, side.point)); setStatus("נוספה נקודה. גררו אותה למקום הרצוי."); })}>הוסף נקודה כאן</button>}
              <button type="button" role="menuitem" onClick={run(() => straightenShape(shape))}>יישר את הצורה</button>
              <button type="button" role="menuitem" onClick={run(() => { changeStrokes("ציור חופשי", (current) => current.filter((item) => item.id !== id)); setSelectedStrokeId(undefined); setStatus("הצורה נמחקה."); })}>מחק צורה</button>
              <hr />
            </>;
          })()}
          {contextHasDrawing && <button type="button" role="menuitem" onClick={() => { setTool("select"); selectContextDrawing(); setStatus("הציור נבחר. פקודות העריכה בלשונית בית."); setCellContextMenu(undefined); }}>בחר ציור</button>}
          {contextHasDrawing && <button type="button" role="menuitem" onClick={() => { selectContextDrawing(); copyBoth(contextDrawing, contextPick.strokeIds); setCellContextMenu(undefined); }}>העתק <kbd>Ctrl+C</kbd></button>}
          {contextHasDrawing && <button type="button" role="menuitem" onClick={() => { void copyPicture(contextDrawing, contextPick.strokeIds); setCellContextMenu(undefined); }}>העתק כתמונה ל-Word</button>}
          {contextHasDrawing && <button type="button" role="menuitem" onClick={() => { cutSelectedArea(contextDrawing, contextPick.strokeIds); setCellContextMenu(undefined); }}>גזור <kbd>Ctrl+X</kbd></button>}
          {hasCanvasClipboard && <button type="button" role="menuitem" onClick={() => { setTool("paste"); setStatus("לחצו בלוח כדי למקם את הציור שהועתק."); setCellContextMenu(undefined); }}>הדבק <kbd>Ctrl+V</kbd></button>}
          {contextPart && <><hr />
            <button type="button" role="menuitem" onClick={() => { setCellContextMenu(undefined); void openCardById(contextPart.explanationId, true); }}>פתח ככרטיס בפני עצמו</button>
            <button type="button" role="menuitem" onClick={() => { setCellContextMenu(undefined); const card = cardContext.current && cardContext.titles.has(contextPart.explanationId) ? contextPart.explanationId : undefined; if (card) void loadLibrary().then((library) => { const found = library.explanations.find((item) => item.id === card); if (found) setPartDetails({ card: found, containerTitle: cardContext.current?.title ?? "" }); }); }}>פרטי הכרטיס…</button>
            <button type="button" role="menuitem" onClick={() => { setCellContextMenu(undefined); void detachDrawing(contextPart.explanationId); }}>נתק מהכרטיס המרובה</button>
          </>}
          {contextPiece?.typeId === LECHI && <><hr /><button type="button" role="menuitem" onClick={() => {
            const before = { overlayCells: draftContext.overlayCells ?? [], annotations: draftContext.annotations ?? [] };
            const after = { ...before, overlayCells: withoutDiagonalPiece(before.overlayCells, contextPiece.id) };
            setDraftContext((current) => ({ ...current, ...after }));
            commitAction("הסרת לחי", [], { before, after });
            setCellContextMenu(undefined);
          }}>הסר לחי</button></>}
          {contextPiece && contextPiece.typeId !== LECHI && (() => {
            const strokeKey = contextPiece.strokeId ?? contextPiece.id;
            const strokePieces = new Set((draftContext.overlayCells ?? []).filter((item) => (item.strokeId ?? item.id) === strokeKey).map((item) => item.id));
            const otherType = contextPiece.typeId === "open" ? "built" : "open";
            return <><hr />
              {contextPiece.typeId !== DOORFRAME && contextPiece.typeId !== BEAM && <button type="button" role="menuitem" onClick={() => { setDiagonalType(new Set([contextPiece.id]), otherType, "החלפת סוג אלכסון"); setCellContextMenu(undefined); }}>{otherType === "open" ? "משבצת זו פרוצה" : "משבצת זו עומדת"}</button>}
              <button type="button" role="menuitem" onClick={() => { setDiagonalType(strokePieces, DOORFRAME, "אלכסון צורת הפתח"); setCellContextMenu(undefined); }}>כל האלכסון צורת הפתח</button>
              <button type="button" role="menuitem" onClick={() => { setDiagonalType(strokePieces, BEAM, "אלכסון קורה"); setCellContextMenu(undefined); }}>כל האלכסון קורה</button>
              <button type="button" role="menuitem" onClick={() => { setDiagonalType(strokePieces, "built", "אלכסון עומד"); setCellContextMenu(undefined); }}>כל האלכסון עומד</button>
              <button type="button" role="menuitem" onClick={() => { setDiagonalType(strokePieces, "open", "אלכסון פרוץ"); setCellContextMenu(undefined); }}>כל האלכסון פרוץ</button>
            </>;
          })()}
          {(() => {
            const target = postTargetAt(cells, cellContextMenu.cell, cellContextMenu.point);
            return target && <><hr /><button type="button" role="menuitem" onClick={() => { switchPost(target); setCellContextMenu(undefined); }}>{target.present ? "הסר את העמוד כאן" : "הוסף עמוד כאן"}</button></>;
          })()}
          {contextHasDrawing && <hr />}
          {cells.has(cellKey(cellContextMenu.cell)) && typeAtCell(cells.get(cellKey(cellContextMenu.cell))) !== LECHI && <button type="button" role="menuitem" onClick={() => { const cell = cellContextMenu.cell; setTool("select"); selectContextDrawing(); setCountEditMode(true); setCountEditor({ cell, left: Math.min(cellContextMenu.left - (viewportRef.current?.getBoundingClientRect().left ?? 0) + 12, canvasSize.width - 290), top: Math.min(cellContextMenu.top - (viewportRef.current?.getBoundingClientRect().top ?? 0) + 12, canvasSize.height - 190) }); setCellContextMenu(undefined); }}>ספירה ידנית למשבצת…</button>}
          {cells.has(cellKey(cellContextMenu.cell)) && typeAtCell(cells.get(cellKey(cellContextMenu.cell))) !== LECHI && <button type="button" role="menuitem" onClick={() => { setSubdivisionCell(cellContextMenu.cell); setCellContextMenu(undefined); }}>חלוקת משבצת…</button>}
          {contextHasDrawing && <><hr /><button type="button" role="menuitem" className="danger-text" onClick={() => { deleteSelectedArea(contextDrawing, contextPick.strokeIds); setCellContextMenu(undefined); }}>מחק ציור <kbd>Delete</kbd></button></>}
        </div>
      </>}
      {subdivisionCell && <SubdivisionDialog
        cellX={subdivisionCell.x}
        cellY={subdivisionCell.y}
        onClose={() => setSubdivisionCell(undefined)}
        onApply={applySubdivision}
      />}
      {ENABLE_TEXT_DIAGRAM_EXPERIMENT && showTextDiagramExperiment && <Suspense fallback={<div role="status" className="text-experiment-loading">טוען את כלי הניסוי…</div>}><LazyTextDiagramPanel onClose={() => setShowTextDiagramExperiment(false)} onDraw={drawExperimentSegments} /></Suspense>}

    </main>
  );
};

/** Small line icons for the free drawing tab (D-106). */
function FreeOptionIcon({ name }: { name: "freehand" | "straight" | "polygon" | "close" | "pen" | "marker" | "erase" | "solid" | "dashed" | "arrow" }) {
  const common = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (name === "freehand") return <svg {...common}><path d="M3 17c2.5-6 4.5 5 7-2s4.5-5 6-1 2.5 2.5 5-4" /></svg>;
  if (name === "polygon") return <svg {...common}><path d="M5 7l8-3 6 6-3 8H7z" fill="rgba(156,195,221,0.45)" /></svg>;
  if (name === "close") return <svg {...common}><path d="M5 7l8-3 6 6-3 8" strokeDasharray="2 2" /></svg>;
  if (name === "straight") return <svg {...common}><path d="M4 19L20 5" /><circle cx="4" cy="19" r="1.2" fill="currentColor" stroke="none" /><circle cx="20" cy="5" r="1.2" fill="currentColor" stroke="none" /></svg>;
  if (name === "arrow") return <svg {...common}><path d="M4 19L20 5" /><path d="M11 5h9v9" /></svg>;
  if (name === "solid") return <svg {...common}><path d="M3 12h18" /></svg>;
  if (name === "dashed") return <svg {...common}><path d="M3 12h18" strokeDasharray="4 4" /></svg>;
  if (name === "pen") return <svg {...common}><path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5 4 20z" /><path d="M13.5 7l3 3" /></svg>;
  if (name === "marker") return <svg {...common} strokeWidth={5} opacity={0.55}><path d="M5 17L19 7" /></svg>;
  return <svg {...common}><path d="M5 19h14" /><path d="M7 15l8-8 4 4-6 6H7z" /></svg>;
}

/** Snaps a straight line's end to 45-degree steps while Shift is held (D-106). */
function snapStraightEnd(start: { x: number; y: number }, end: { x: number; y: number }, snap: boolean): { x: number; y: number } {
  if (!snap) return end;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const angle = Math.round(Math.atan2(end.y - start.y, end.x - start.x) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
}
