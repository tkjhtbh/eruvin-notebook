import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { CELL_TYPES, nextQuickType, type CellValue } from "../domain/cellTypes";
import { cellKey, screenToWorld, type Camera, type Point } from "../domain/coordinates";
import { computeRuns, isFullRegion } from "../domain/geometry";
import { fullCell, type CellRecord } from "../domain/model";
import type { DiagramExplanation, DiagramGeometry } from "../domain/model";
import { DEFAULT_TAGS } from "../domain/tagRegistry";
import type { ExplanationDefaults } from "./ExplanationDialog";
import { ExplanationDialog } from "./ExplanationDialog";
import { LibraryScreen } from "./LibraryScreen";
import { EMPTY_HISTORY, recordAction, redo, undo, type CellChange, type HistoryState } from "../domain/history";
import { loadActiveDraft, requestPersistentStorage, saveActiveDraft, type DraftContext } from "../storage/draftStorage";
import { addCustomTag, loadLibrary, saveExplanation, type ExplanationInput } from "../storage/libraryStorage";
import { layoutRunLabels } from "./runLabels";
import { BackupDialog } from "./BackupDialog";
import { createNotebookBackup, importNotebookBackup } from "../storage/backupStorage";
import { isTextEntryTarget } from "./keyboard";
import { formatBackupDate, getBackupReminderStatus, markBackupCompleted } from "../storage/backupReminder";
import { SvgExportButton } from "./SvgExportButton";
import { DiagramExportActions } from "./DiagramExportActions";

type Tool = "quick" | "built" | "open" | "erase" | "select";
interface CellBounds { minX: number; maxX: number; minY: number; maxY: number }
type Drag =
  | { kind: "paint"; target: CellValue; lastCell: Point; changes: Map<string, CellChange> }
  | { kind: "select"; start: Point; end: Point }
  | { kind: "move"; start: Point; bounds: CellBounds; originals: CellRecord[]; base: Map<string, CellRecord>; lastDelta: Point }
  | { kind: "pan"; start: Point; offset: Point };

const DEFAULT_CELL_SIZE = 32;
const MIN_CELL_SIZE = 16;
const MAX_CELL_SIZE = 64;
const CELL_SIZE_STEP = 4;

function typeAtCell(cell: CellRecord | undefined): CellValue {
  const region = cell?.regions.length === 1 ? cell.regions[0] : undefined;
  return region && isFullRegion(region) ? region.typeId : null;
}

function fractionValue(value: { n: number; d: number }): number {
  return value.n / value.d;
}

function selectionBounds(start: Point, end: Point): CellBounds {
  return { minX: Math.min(start.x, end.x), maxX: Math.max(start.x, end.x), minY: Math.min(start.y, end.y), maxY: Math.max(start.y, end.y) };
}

function includes(bounds: CellBounds, point: Point): boolean {
  return point.x >= bounds.minX && point.x <= bounds.maxX && point.y >= bounds.minY && point.y <= bounds.maxY;
}

function diffCells(before: Map<string, CellRecord>, after: Map<string, CellRecord>): CellChange[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  return [...keys].map((key) => ({ key, before: before.get(key), after: after.get(key) }))
    .filter((change) => JSON.stringify(change.before) !== JSON.stringify(change.after));
}

function drawRunLabel(context: CanvasRenderingContext2D, text: string, centerX: number, centerY: number, side: "top" | "bottom"): void {
  const yOffset = side === "top" ? -8 : side === "bottom" ? 8 : 0;
  context.save();
  context.font = "700 12px Arial, sans-serif";
  const width = Math.max(18, context.measureText(text).width + 8);
  const height = 14;
  const y = centerY + yOffset;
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

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const spaceRef = useRef(false);
  const cellsRef = useRef(new Map<string, CellRecord>());
  const historyRef = useRef<HistoryState>(EMPTY_HISTORY);
  const initializedCameraRef = useRef(false);
  const [cells, setCells] = useState(() => new Map<string, CellRecord>());
  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const [selection, setSelection] = useState<CellBounds | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<"loading" | "saved" | "saving" | "error">("loading");
  const [draftContext, setDraftContext] = useState<DraftContext>({});
  const [showLibrary, setShowLibrary] = useState(false);
  const [showLibraryDrawer, setShowLibraryDrawer] = useState(false);
  const [showBackupDialog, setShowBackupDialog] = useState(false);
  const [backupStatus, setBackupStatus] = useState(getBackupReminderStatus);
  const [showExplanationDialog, setShowExplanationDialog] = useState(false);
  const [explanationDefaults, setExplanationDefaults] = useState<ExplanationDefaults>();
  const [availableTags, setAvailableTags] = useState<string[]>([...DEFAULT_TAGS]);
  const [duplicateGeometry, setDuplicateGeometry] = useState<DiagramGeometry>();
  const [tool, setTool] = useState<Tool>("quick");
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [cellSize, setCellSize] = useState(DEFAULT_CELL_SIZE);
  const [status, setStatus] = useState("לחצו על משבצת כדי להתחיל לצייר");

  useEffect(() => {
    const refreshBackupStatus = () => setBackupStatus(getBackupReminderStatus());
    window.addEventListener("notebook-backup-status-change", refreshBackupStatus);
    return () => window.removeEventListener("notebook-backup-status-change", refreshBackupStatus);
  }, []);

  const camera: Camera = { offsetX: offset.x, offsetY: offset.y, cellSize };
  const cellList = useMemo(() => [...cells.values()], [cells]);
  const horizontalRuns = useMemo(() => computeRuns(cellList, "horizontal"), [cellList]);
  const verticalRuns = useMemo(() => computeRuns(cellList, "vertical"), [cellList]);
  const runLabels = useMemo(() => layoutRunLabels(horizontalRuns, verticalRuns), [horizontalRuns, verticalRuns]);

  const updateCells = useCallback((next: Map<string, CellRecord>) => {
    cellsRef.current = next;
    setCells(next);
  }, []);

  const commitAction = useCallback((label: string, changes: CellChange[]) => {
    const next = recordAction(historyRef.current, { label, changes });
    historyRef.current = next;
    setHistory(next);
  }, []);

  const applyHistory = useCallback((direction: "undo" | "redo") => {
    const result = direction === "undo"
      ? undo(historyRef.current, cellsRef.current)
      : redo(historyRef.current, cellsRef.current);
    historyRef.current = result.history;
    setHistory(result.history);
    updateCells(result.cells);
    setSelection(null);
    setStatus(direction === "undo" ? "הפעולה בוטלה" : "הפעולה שוחזרה");
  }, [updateCells]);

  const deleteSelection = useCallback(() => {
    if (!selection) return;
    const changes: CellChange[] = [];
    const next = new Map(cellsRef.current);
    for (const cell of cellsRef.current.values()) {
      if (cell.x < selection.minX || cell.x > selection.maxX || cell.y < selection.minY || cell.y > selection.maxY) continue;
      const key = cellKey({ x: cell.x, y: cell.y });
      changes.push({ key, before: cell });
      next.delete(key);
    }
    updateCells(next);
    commitAction("מחיקת אזור", changes);
    setSelection(null);
    setStatus("האזור נמחק");
  }, [commitAction, selection, updateCells]);

  const moveSelection = useCallback((dx: number, dy: number) => {
    if (!selection || (dx === 0 && dy === 0)) return;
    const originals = [...cellsRef.current.values()].filter((cell) => cell.x >= selection.minX && cell.x <= selection.maxX && cell.y >= selection.minY && cell.y <= selection.maxY);
    const selectedKeys = new Set(originals.map((cell) => cellKey({ x: cell.x, y: cell.y })));
    const moved = originals.map((cell) => ({ ...cell, x: cell.x + dx, y: cell.y + dy }));
    if (moved.some((cell) => {
      const key = cellKey({ x: cell.x, y: cell.y });
      return cellsRef.current.has(key) && !selectedKeys.has(key);
    })) {
      setStatus("אי אפשר להזיז: יש משבצות מחוץ לבחירה במיקום החדש");
      return;
    }
    const before = new Map(cellsRef.current);
    const next = new Map(cellsRef.current);
    for (const cell of originals) {
      const key = cellKey({ x: cell.x, y: cell.y });
      next.delete(key);
    }
    for (const cell of moved) {
      const key = cellKey({ x: cell.x, y: cell.y });
      next.set(key, cell);
    }
    updateCells(next);
    commitAction("הזזת אזור", diffCells(before, next));
    setSelection({ minX: selection.minX + dx, maxX: selection.maxX + dx, minY: selection.minY + dy, maxY: selection.maxY + dy });
    setStatus("האזור הוזז");
  }, [commitAction, selection, updateCells]);

  useEffect(() => {
    let active = true;
    void loadActiveDraft().then((draft) => {
      if (!active) return;
      const restored = new Map((draft?.cells ?? []).map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell]));
      updateCells(restored);
      setDraftContext({ explanationId: draft?.explanationId, baseGeometryId: draft?.baseGeometryId });
      setLoaded(true);
      setSaveState("saved");
      void requestPersistentStorage().catch(() => false);
    }).catch((error: unknown) => {
      if (!active) return;
      setLoaded(true);
      setSaveState("error");
      setStatus(error instanceof Error ? error.message : "טעינת הטיוטה נכשלה");
    });
    return () => { active = false; };
  }, [updateCells]);

  useEffect(() => {
    if (!loaded) return;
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
    const flush = () => { void saveActiveDraft([...cellsRef.current.values()]); };
    const onVisibilityChange = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [loaded]);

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
      if (showLibrary) return;
      const target = event.target;
      if (isTextEntryTarget(target)) return;
      const key = event.key.toLowerCase();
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
      if (event.key === "Delete" && selection) {
        event.preventDefault();
        deleteSelection();
        return;
      }
      if (selection && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
        event.preventDefault();
        const delta = event.key === "ArrowLeft" ? [-1, 0] : event.key === "ArrowRight" ? [1, 0] : event.key === "ArrowUp" ? [0, -1] : [0, 1];
        moveSelection(delta[0], delta[1]);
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
  }, [applyHistory, deleteSelection, moveSelection, selection, showLibrary]);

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

    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        const left = x * cellSize + offset.x;
        const top = y * cellSize + offset.y;
        const record = cells.get(cellKey({ x, y }));
        for (const region of record?.regions ?? []) {
          const type = CELL_TYPES.find((entry) => entry.id === region.typeId);
          if (!type) continue;
          const regionLeft = left + fractionValue(region.xStart) * cellSize;
          const regionTop = top + fractionValue(region.yStart) * cellSize;
          const regionWidth = (fractionValue(region.xEnd) - fractionValue(region.xStart)) * cellSize;
          const regionHeight = (fractionValue(region.yEnd) - fractionValue(region.yStart)) * cellSize;
          context.fillStyle = type.color;
          context.fillRect(regionLeft, regionTop, regionWidth, regionHeight);
          if (type.pattern === "dots") {
            context.fillStyle = "rgba(139, 39, 39, .42)";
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
      }
    }

    if (selection) {
      const left = selection.minX * cellSize + offset.x;
      const top = selection.minY * cellSize + offset.y;
      const width = (selection.maxX - selection.minX + 1) * cellSize;
      const height = (selection.maxY - selection.minY + 1) * cellSize;
      context.fillStyle = "rgba(242, 202, 93, .18)";
      context.strokeStyle = "#b08318";
      context.lineWidth = 2;
      context.fillRect(left, top, width, height);
      context.strokeRect(left + 1, top + 1, width - 2, height - 2);
    }

    context.strokeStyle = "#8f9dad";
    context.lineWidth = 1.5;
    context.beginPath();
    const axisX = offset.x + 0.5;
    const axisY = offset.y + 0.5;
    if (axisX >= 0 && axisX <= canvasSize.width) {
      context.moveTo(axisX, 0);
      context.lineTo(axisX, canvasSize.height);
    }
    if (axisY >= 0 && axisY <= canvasSize.height) {
      context.moveTo(0, axisY);
      context.lineTo(canvasSize.width, axisY);
    }
    context.stroke();

    for (const label of runLabels) {
      const centerX = label.centerX * cellSize + offset.x;
      const centerY = label.centerY * cellSize + offset.y;
      if (centerX < -cellSize || centerX > canvasSize.width + cellSize || centerY < -cellSize || centerY > canvasSize.height + cellSize) continue;
      drawRunLabel(context, String(label.length), centerX, centerY, label.side);
    }
  }, [canvasSize, cellSize, cells, offset, runLabels, selection]);

  const adjustZoom = (direction: -1 | 1) => {
    const nextSize = Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, cellSize + direction * CELL_SIZE_STEP));
    if (nextSize === cellSize) return;
    const centerX = canvasSize.width / 2;
    const centerY = canvasSize.height / 2;
    const worldCenterX = (centerX - offset.x) / cellSize;
    const worldCenterY = (centerY - offset.y) / cellSize;
    setCellSize(nextSize);
    setOffset({ x: centerX - worldCenterX * nextSize, y: centerY - worldCenterY * nextSize });
  };

  const resetZoom = () => {
    const centerX = canvasSize.width / 2;
    const centerY = canvasSize.height / 2;
    const worldCenterX = (centerX - offset.x) / cellSize;
    const worldCenterY = (centerY - offset.y) / cellSize;
    setCellSize(DEFAULT_CELL_SIZE);
    setOffset({ x: centerX - worldCenterX * DEFAULT_CELL_SIZE, y: centerY - worldCenterY * DEFAULT_CELL_SIZE });
  };

  const exportBackup = async () => {
    const backup = await createNotebookBackup([...cellsRef.current.values()], draftContext);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `מחברת-עירובין-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    markBackupCompleted();
    setBackupStatus(getBackupReminderStatus());
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importBackup = async (file: File) => {
    if (cellsRef.current.size > 0 && !window.confirm("ייבוא הגיבוי יחליף את הטיוטה הפעילה. הציורים שכבר שמורים בספרייה לא יימחקו. להמשיך?")) {
      throw new Error("הייבוא בוטל.");
    }
    const backup = importNotebookBackup(JSON.parse(await file.text()) as unknown);
    const imported = await backup;
    markBackupCompleted(imported.exportedAt);
    setBackupStatus(getBackupReminderStatus());
    const draft = imported.drafts?.find((item) => item.id === "active-board");
    const next = new Map((draft?.cells ?? []).map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell]));
    updateCells(next);
    historyRef.current = EMPTY_HISTORY;
    setHistory(EMPTY_HISTORY);
    setDraftContext({ explanationId: draft?.explanationId, baseGeometryId: draft?.baseGeometryId });
    setSelection(null);
    setStatus("הגיבוי נטען לדפדפן הזה");
  };

  const localPoint = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  const setCell = useCallback((point: Point, value: CellValue, changes: Map<string, CellChange>) => {
    const key = cellKey(point);
    const currentRecord = cellsRef.current.get(key);
    const current = typeAtCell(currentRecord);
    if (current === value) return;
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
      if (current !== target) {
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

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!loaded) return;
    const point = localPoint(event);
    if (event.button === 1 || spaceRef.current) {
      dragRef.current = { kind: "pan", start: point, offset };
      event.currentTarget.setPointerCapture(event.pointerId);
      setStatus("הזזת הלוח — שחררו את העכבר לסיום");
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    const cell = screenToWorld(point, camera);
    if (tool === "select") {
      if (selection && includes(selection, cell) && cellsRef.current.has(cellKey(cell))) {
        const originals = [...cellsRef.current.values()].filter((item) => includes(selection, { x: item.x, y: item.y }));
        dragRef.current = { kind: "move", start: cell, bounds: selection, originals, base: new Map(cellsRef.current), lastDelta: { x: 0, y: 0 } };
        setStatus("גררו להזזת האזור הנבחר");
      } else {
        dragRef.current = { kind: "select", start: cell, end: cell };
        setSelection(selectionBounds(cell, cell));
        setStatus("גררו לבחירת אזור");
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }
    const current = typeAtCell(cellsRef.current.get(cellKey(cell)));
    const target: CellValue = tool === "quick"
      ? nextQuickType(current)
      : tool === "erase" ? null : tool;
    const changes = new Map<string, CellChange>();
    dragRef.current = { kind: "paint", target, lastCell: cell, changes };
    event.currentTarget.setPointerCapture(event.pointerId);
    setCell(cell, target, changes);
    setStatus(`ציור משבצת (${cell.x}, ${cell.y})`);
    event.preventDefault();
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const point = localPoint(event);
    if (drag.kind === "pan") {
      setOffset({
        x: drag.offset.x + point.x - drag.start.x,
        y: drag.offset.y + point.y - drag.start.y,
      });
      return;
    }
    const cell = screenToWorld(point, camera);
    if (drag.kind === "select") {
      drag.end = cell;
      setSelection(selectionBounds(drag.start, cell));
      return;
    }
    if (drag.kind === "move") {
      const dx = cell.x - drag.start.x;
      const dy = cell.y - drag.start.y;
      if (dx === drag.lastDelta.x && dy === drag.lastDelta.y) return;
      const originalKeys = new Set(drag.originals.map((item) => cellKey({ x: item.x, y: item.y })));
      const moved = drag.originals.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy }));
      if (moved.some((item) => drag.base.has(cellKey({ x: item.x, y: item.y })) && !originalKeys.has(cellKey({ x: item.x, y: item.y })))) {
        setStatus("אי אפשר להזיז: יש משבצות במיקום החדש");
        return;
      }
      const next = new Map(drag.base);
      for (const item of drag.originals) next.delete(cellKey({ x: item.x, y: item.y }));
      for (const item of moved) next.set(cellKey({ x: item.x, y: item.y }), item);
      drag.lastDelta = { x: dx, y: dy };
      updateCells(next);
      setSelection({ minX: drag.bounds.minX + dx, maxX: drag.bounds.maxX + dx, minY: drag.bounds.minY + dy, maxY: drag.bounds.maxY + dy });
      return;
    }
    paintSegment(drag.lastCell, cell, drag.target, drag.changes);
    drag.lastCell = cell;
  };

  const endPointer = () => {
    const drag = dragRef.current;
    if (drag?.kind === "pan") setStatus("הלוח הוזז");
    else if (drag?.kind === "paint") {
      const changes = [...drag.changes.values()].filter((change) => JSON.stringify(change.before) !== JSON.stringify(change.after));
      commitAction("ציור", changes);
      setStatus("הציור עודכן");
    } else if (drag?.kind === "move") {
      if (drag.lastDelta.x || drag.lastDelta.y) {
        commitAction("הזזת אזור", diffCells(drag.base, cellsRef.current));
      }
      setStatus("הבחירה עודכנה");
    } else if (drag?.kind === "select") setStatus("האזור נבחר");
    dragRef.current = null;
  };

  const clearBoard = () => {
    if (cellsRef.current.size === 0) return;
    if (!window.confirm("לנקות את כל הציור הנוכחי? אפשר יהיה לבטל את הפעולה.")) return;
    const changes = [...cellsRef.current.entries()].map(([key, cell]) => ({ key, before: cell }));
    const empty = new Map<string, CellRecord>();
    updateCells(empty);
    setDraftContext({});
    commitAction("ניקוי לוח", changes);
    setStatus("הלוח נוקה");
  };

  const openExplanationDialog = async () => {
    setDuplicateGeometry(undefined);
    try {
      const library = await loadLibrary();
      setAvailableTags([...DEFAULT_TAGS, ...library.customTags.map((tag) => tag.title)]);
      setExplanationDefaults(draftContext.explanationId ? {
          explanation: library.explanations.find((item) => item.id === draftContext.explanationId),
          personalNote: library.notes.find((note) => note.explanationId === draftContext.explanationId)?.content,
        } : undefined);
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

  const saveToLibrary = async (input: ExplanationInput, duplicateAction?: "attach") => {
    const result = await saveExplanation([...cellsRef.current.values()], input, draftContext.explanationId, draftContext.baseGeometryId, duplicateAction);
    if (result.kind === "duplicate") {
      setDuplicateGeometry(result.geometry);
      return;
    }
    setDraftContext({ explanationId: result.explanation.id, baseGeometryId: result.geometry.id });
    setDuplicateGeometry(undefined);
    setShowExplanationDialog(false);
    setStatus("הציור וההסבר נשמרו בספרייה");
  };

  const openGeometry = (geometry: DiagramGeometry, explanation?: DiagramExplanation): boolean => {
    const currentHasUnsavedDrawing = cellsRef.current.size > 0 && geometry.id !== draftContext.baseGeometryId;
    if (currentHasUnsavedDrawing && !window.confirm("להחליף את הטיוטה הפעילה? ציורים שכבר נשמרו בספרייה יישארו שם.")) return false;
    const next = new Map(geometry.cells.map((cell) => [cellKey({ x: cell.x, y: cell.y }), cell]));
    updateCells(next);
    historyRef.current = EMPTY_HISTORY;
    setHistory(EMPTY_HISTORY);
    setSelection(null);
    setDraftContext(explanation ? { explanationId: explanation.id, baseGeometryId: geometry.id } : {});
    setShowLibrary(false);
    setShowLibraryDrawer(false);
    setShowExplanationDialog(false);
    setDuplicateGeometry(undefined);
    setTool("quick");
    setStatus(explanation ? `נפתח: ${explanation.title}` : "הציור הקיים נפתח כטיוטה");
    return true;
  };

  const startNewDrawing = () => {
    if (cellsRef.current.size > 0 && !window.confirm("להתחיל ציור חדש? הטיוטה הפעילה תוחלף; ציורים שכבר נשמרו בספרייה יישארו שם.")) return;
    updateCells(new Map());
    historyRef.current = EMPTY_HISTORY;
    setHistory(EMPTY_HISTORY);
    setSelection(null);
    setDraftContext({});
    setShowLibrary(false);
    setShowLibraryDrawer(false);
    setTool("quick");
    setStatus("ציור חדש");
  };

  if (showLibrary) return <LibraryScreen
    onBack={() => setShowLibrary(false)}
    onNew={startNewDrawing}
    onOpen={openGeometry}
    onBackup={() => setShowBackupDialog(true)}
  />;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark" aria-hidden="true">ע</div>
        <div className="brand-copy">
          <p className="eyebrow">סביבת לימוד למסכת עירובין</p>
          <h1>מחברת עירובין</h1>
        </div>
        <div className={`draft-badge save-${saveState}`}><span /> {saveState === "loading" ? "טוען ציור" : saveState === "saving" ? "שומר ציור" : saveState === "error" ? "שגיאה בשמירה" : "הטיוטה נשמרה"}</div>
        <span className={`backup-header-status ${backupStatus.shouldBackup ? "backup-due" : ""}`}>גיבוי אחרון: {formatBackupDate(backupStatus.lastBackupAt)}</span>
        <button className={`secondary-button ${backupStatus.shouldBackup ? "backup-due-button" : ""}`} onClick={() => setShowBackupDialog(true)}>{backupStatus.shouldBackup ? "מומלץ לגבות" : "גיבוי והעברה"}</button>
        <button className="secondary-button library-open-button" onClick={() => setShowLibraryDrawer(true)}>☷ ספרייה</button>
      </header>

      <section className="workbench" aria-label="לוח העבודה">
        <div className="toolbar">
          <div className="tool-group" role="toolbar" aria-label="כלי ציור">
            <button className={`tool-button ${tool === "quick" ? "selected" : ""}`} onClick={() => setTool("quick")} aria-pressed={tool === "quick"}>
              <span className="tool-icon">⇄</span> החלפה מהירה
            </button>
            <span className="toolbar-divider" />
            {CELL_TYPES.map((type) => (
              <button key={type.id} className={`tool-button ${tool === type.id ? "selected" : ""}`} onClick={() => setTool(type.id as Tool)} aria-pressed={tool === type.id}>
                <span className={`tool-swatch ${type.id}`} /> צביעה: {type.label}
              </button>
            ))}
            <button className={`tool-button ${tool === "erase" ? "selected" : ""}`} onClick={() => setTool("erase")} aria-pressed={tool === "erase"}>
              <span className="tool-icon">⌫</span> מחיקה
            </button>
            <button className={`tool-button ${tool === "select" ? "selected" : ""}`} onClick={() => setTool("select")} aria-pressed={tool === "select"}>
              <span className="tool-icon">▧</span> בחירת אזור
            </button>
          </div>
          <div className="toolbar-actions">
            <button className="clear-button" onClick={() => applyHistory("undo")} disabled={history.past.length === 0} title="Ctrl+Z">ביטול</button>
            <button className="clear-button" onClick={() => applyHistory("redo")} disabled={history.future.length === 0} title="Ctrl+Y">ביצוע מחדש</button>
            {selection && <button className="clear-button" onClick={deleteSelection} title="Delete">מחק אזור</button>}
            <button className="primary-button" onClick={() => void openExplanationDialog()}>שמור בספרייה</button>
            <span className="pan-tip"><kbd>רווח</kbd> + גרירה להזזת הלוח</span>
            <button className="secondary-button" onClick={() => setShowLibrary(true)}>מסך הספרייה</button>
            <button className="clear-button" onClick={clearBoard}>נקה לוח</button>
          </div>
        </div>

        <div className="canvas-heading">
          <div>
            <h2>לוח משבצות</h2>
            <p>משטח ללא גבולות · אפשר לצייר לכל הכיוונים, גם מעבר לראשית הצירים</p>
          </div>
          <div className="canvas-heading-tools">
            <SvgExportButton cells={cellList} geometryVersion={1} onStatus={setStatus} />
            <DiagramExportActions cells={cellList} geometryVersion={1} />
            <div className="zoom-controls" aria-label="שינוי גודל המשבצות">
              <button type="button" className="zoom-button" aria-label="הקטן משבצות" onClick={() => adjustZoom(-1)} disabled={cellSize <= MIN_CELL_SIZE}>−</button>
              <output aria-live="polite">{Math.round(cellSize / DEFAULT_CELL_SIZE * 100)}%</output>
              <button type="button" className="zoom-button" aria-label="הגדל משבצות" onClick={() => adjustZoom(1)} disabled={cellSize >= MAX_CELL_SIZE}>+</button>
              <button type="button" className="zoom-reset" onClick={resetZoom}>איפוס</button>
            </div>
            <div className="legend" aria-label="מקרא סוגי משבצות">
              {CELL_TYPES.map((type) => <span key={type.id}><i className={`legend-swatch ${type.id}`} />{type.label}</span>)}
              <span><i className="legend-swatch empty" />ריק</span>
            </div>
          </div>
        </div>

        <div className="canvas-viewport" ref={viewportRef} style={{ backgroundSize: `${cellSize}px ${cellSize}px`, backgroundPosition: `${offset.x}px ${offset.y}px` }}>
          <canvas
            ref={canvasRef}
            aria-label="לוח משבצות אינסופי. לחיצה וגרירה מציירות. בכלי בחירת אזור אפשר לסמן, לגרור ולהזיז אזור. החזקת רווח וגרירה מזיזה את הלוח."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onContextMenu={(event) => event.preventDefault()}
          />
          {offset.x >= 0 && offset.x < canvasSize.width && offset.y >= 0 && offset.y < canvasSize.height &&
            <div className="origin-label" style={{ left: `${offset.x + 7}px`, top: `${offset.y + 4}px` }} aria-hidden="true">ראשית הצירים</div>}
          {cells.size === 0 && <div className="canvas-hint" aria-hidden="true"><span>＋</span><br />הלוח שלך מתחיל כאן</div>}
        </div>

        <footer className="canvas-footer">
          <p role="status" aria-live="polite">{status}</p>
          <p className={`temporary-note save-${saveState}`}>{saveState === "loading" ? "טוען את הציור האחרון…" : saveState === "saving" ? "שומר את הציור…" : saveState === "error" ? "השמירה נכשלה — בדוק את הגדרות האחסון בדפדפן" : "הציור נשמר אוטומטית במחשב הזה"}</p>
        </footer>
      </section>

      {showExplanationDialog && <ExplanationDialog
        key={explanationDefaults?.explanation?.id ?? "new-explanation"}
        defaults={explanationDefaults}
        tags={availableTags}
        duplicate={duplicateGeometry}
        onCancel={() => { setShowExplanationDialog(false); setDuplicateGeometry(undefined); }}
        onSave={(input) => saveToLibrary(input)}
        onAttachDuplicate={(input) => saveToLibrary(input, "attach")}
        onAddTag={createCustomTag}
        onOpenDuplicate={() => {
          if (duplicateGeometry && openGeometry(duplicateGeometry)) setShowExplanationDialog(false);
        }}
        onBackToEditing={() => setDuplicateGeometry(undefined)}
      />}

      {showLibraryDrawer && <LibraryScreen mode="drawer" onBack={() => setShowLibraryDrawer(false)} onNew={startNewDrawing} onOpen={openGeometry} />}
      {showBackupDialog && <BackupDialog onClose={() => setShowBackupDialog(false)} onExport={exportBackup} onImport={importBackup} backupStatus={backupStatus} />}

      <footer className="app-footer">
        <span>מחברת עירובין <b>·</b> סביבת עבודה אישית ללימוד</span>
        <span className="app-footer-right">מספרי משבצות בלבד · ללא מסקנות הלכתיות</span>
      </footer>
    </main>
  );
}
