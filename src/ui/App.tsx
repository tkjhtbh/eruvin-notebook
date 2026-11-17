import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { CELL_TYPES, nextQuickType, type CellValue } from "../domain/cellTypes";
import { cellKey, screenToWorld, type Camera, type Point } from "../domain/coordinates";
import { computeRuns, countByType, isFullRegion, measureRectangle, summarizeLine, type RectangleBounds, type RunDirection } from "../domain/geometry";
import { fullCell, type CellRecord } from "../domain/model";

type Tool = "quick" | "built" | "open" | "erase" | "select";
type RunMode = "length" | "sequence";
type RunViewDirection = "horizontal" | "vertical" | "both";
type Drag =
  | { kind: "paint"; target: CellValue; lastCell: Point }
  | { kind: "pan"; start: Point; offset: Point }
  | { kind: "select"; start: Point; end: Point };

const CELL_SIZE = 32;

function fractionValue(value: { n: number; d: number }): number {
  return value.n / value.d;
}

function typeAtCell(cell: CellRecord | undefined): CellValue {
  const region = cell?.regions.length === 1 ? cell.regions[0] : undefined;
  return region && isFullRegion(region) ? region.typeId : null;
}

function drawTag(context: CanvasRenderingContext2D, text: string, centerX: number, centerY: number): void {
  context.save();
  context.font = "600 12px Arial, sans-serif";
  const width = Math.max(22, context.measureText(text).width + 12);
  const height = 19;
  context.fillStyle = "rgba(255,255,255,.94)";
  context.strokeStyle = "rgba(89,105,120,.30)";
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(centerX - width / 2, centerY - height / 2, width, height, 7);
  context.fill();
  context.stroke();
  context.fillStyle = "#344758";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, centerX, centerY + 0.5);
  context.restore();
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const spaceRef = useRef(false);
  const cellsRef = useRef(new Map<string, CellRecord>());
  const initializedCameraRef = useRef(false);
  const [cells, setCells] = useState(() => new Map<string, CellRecord>());
  const [tool, setTool] = useState<Tool>("quick");
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [selection, setSelection] = useState<RectangleBounds | null>(null);
  const [runsEnabled, setRunsEnabled] = useState(true);
  const [runDirection, setRunDirection] = useState<RunViewDirection>("horizontal");
  const [runMode, setRunMode] = useState<RunMode>("length");
  const [status, setStatus] = useState("לחצו על משבצת כדי להתחיל לצייר");

  const camera: Camera = { offsetX: offset.x, offsetY: offset.y, cellSize: CELL_SIZE };
  const cellList = useMemo(() => [...cells.values()], [cells]);
  const counts = useMemo(() => countByType(cellList), [cellList]);
  const horizontalRuns = useMemo(() => computeRuns(cellList, "horizontal"), [cellList]);
  const verticalRuns = useMemo(() => computeRuns(cellList, "vertical"), [cellList]);
  const selectionMeasure = useMemo(() => {
    if (!selection) return null;
    try { return measureRectangle(cellList, selection); }
    catch { return null; }
  }, [cellList, selection]);
  const selectionSummary = useMemo(() => {
    if (!selection) return null;
    if (selection.minY === selection.maxY || selection.minX === selection.maxX) return summarizeLine(cellList, selection);
    return null;
  }, [cellList, selection]);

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
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space" && !(event.target instanceof HTMLButtonElement)) {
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
  }, []);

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

    const startX = Math.floor(-offset.x / CELL_SIZE) - 1;
    const endX = Math.ceil((canvasSize.width - offset.x) / CELL_SIZE) + 1;
    const startY = Math.floor(-offset.y / CELL_SIZE) - 1;
    const endY = Math.ceil((canvasSize.height - offset.y) / CELL_SIZE) + 1;

    for (let y = startY; y <= endY; y++) {
      for (let x = startX; x <= endX; x++) {
        const left = x * CELL_SIZE + offset.x;
        const top = y * CELL_SIZE + offset.y;
        const record = cells.get(cellKey({ x, y }));
        for (const region of record?.regions ?? []) {
          const type = CELL_TYPES.find((entry) => entry.id === region.typeId);
          if (!type) continue;
          const regionLeft = left + fractionValue(region.xStart) * CELL_SIZE;
          const regionTop = top + fractionValue(region.yStart) * CELL_SIZE;
          const regionWidth = (fractionValue(region.xEnd) - fractionValue(region.xStart)) * CELL_SIZE;
          const regionHeight = (fractionValue(region.yEnd) - fractionValue(region.yStart)) * CELL_SIZE;
          context.fillStyle = type.color;
          context.fillRect(regionLeft, regionTop, regionWidth, regionHeight);
          if (type.pattern === "dots") {
            context.fillStyle = "rgba(139, 39, 39, .38)";
            for (let dotY = 8; dotY < regionHeight; dotY += 10) {
              for (let dotX = 8; dotX < regionWidth; dotX += 10) {
                context.beginPath();
                context.arc(regionLeft + dotX, regionTop + dotY, 1, 0, Math.PI * 2);
                context.fill();
              }
            }
          }
        }
      }
    }

    if (selection) {
      const minX = Math.max(startX, Math.min(selection.minX, selection.maxX));
      const maxX = Math.min(endX, Math.max(selection.minX, selection.maxX));
      const minY = Math.max(startY, Math.min(selection.minY, selection.maxY));
      const maxY = Math.min(endY, Math.max(selection.minY, selection.maxY));
      context.fillStyle = "rgba(242, 202, 93, .20)";
      context.strokeStyle = "rgba(176, 131, 24, .75)";
      context.lineWidth = 1.5;
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const left = x * CELL_SIZE + offset.x;
          const top = y * CELL_SIZE + offset.y;
          context.fillRect(left, top, CELL_SIZE, CELL_SIZE);
          context.strokeRect(left + 1, top + 1, CELL_SIZE - 2, CELL_SIZE - 2);
        }
      }
    }

    context.lineWidth = 1;
    context.strokeStyle = "#d5dce4";
    context.beginPath();
    for (let x = startX; x <= endX + 1; x++) {
      const screenX = x * CELL_SIZE + offset.x;
      context.moveTo(Math.round(screenX) + 0.5, 0);
      context.lineTo(Math.round(screenX) + 0.5, canvasSize.height);
    }
    for (let y = startY; y <= endY + 1; y++) {
      const screenY = y * CELL_SIZE + offset.y;
      context.moveTo(0, Math.round(screenY) + 0.5);
      context.lineTo(canvasSize.width, Math.round(screenY) + 0.5);
    }
    context.stroke();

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

    const drawRun = (run: (typeof horizontalRuns)[number], direction: RunDirection) => {
      if (runMode === "length") {
        const centerX = (direction === "horizontal" ? run.start + run.length / 2 : run.line + 0.5) * CELL_SIZE + offset.x;
        const centerY = (direction === "horizontal" ? run.line + 0.5 : run.start + run.length / 2) * CELL_SIZE + offset.y;
        drawTag(context, String(run.length), centerX, centerY);
        return;
      }
      for (let index = 0; index < run.length; index++) {
        const centerX = (direction === "horizontal" ? run.start + index + 0.5 : run.line + 0.5) * CELL_SIZE + offset.x;
        const centerY = (direction === "horizontal" ? run.line + 0.5 : run.start + index + 0.5) * CELL_SIZE + offset.y;
        drawTag(context, String(index + 1), centerX, centerY);
      }
    };
    if (runsEnabled) {
      if (runDirection !== "vertical") {
        for (const run of horizontalRuns) {
          if (run.line < startY || run.line > endY || run.start + run.length < startX || run.start > endX) continue;
          drawRun(run, "horizontal");
        }
      }
      if (runDirection !== "horizontal") {
        for (const run of verticalRuns) {
          if (run.line < startX || run.line > endX || run.start + run.length < startY || run.start > endY) continue;
          drawRun(run, "vertical");
        }
      }
    }
  }, [canvasSize, cells, horizontalRuns, offset, runDirection, runMode, runsEnabled, selection, verticalRuns]);

  const localPoint = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  const setCell = useCallback((point: Point, value: CellValue) => {
    const key = cellKey(point);
    const current = typeAtCell(cellsRef.current.get(key));
    if (current === value) return;
    const next = new Map(cellsRef.current);
    if (value === null) next.delete(key);
    else next.set(key, fullCell(point.x, point.y, value));
    cellsRef.current = next;
    setCells(next);
  }, []);

  const paintSegment = useCallback((from: Point, to: Point, target: CellValue) => {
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
      const current = typeAtCell(next.get(key));
      if (current !== target) {
        if (target === null) next.delete(key);
        else next.set(key, fullCell(x, y, target));
        changed = true;
      }
      if (x === to.x && y === to.y) break;
      const twiceError = 2 * error;
      if (twiceError >= dy) { error += dy; x += sx; }
      if (twiceError <= dx) { error += dx; y += sy; }
    }
    if (changed) {
      cellsRef.current = next;
      setCells(next);
    }
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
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
      dragRef.current = { kind: "select", start: cell, end: cell };
      setSelection({ minX: cell.x, maxX: cell.x, minY: cell.y, maxY: cell.y });
      event.currentTarget.setPointerCapture(event.pointerId);
      setStatus("גררו כדי למדוד מלבן");
      event.preventDefault();
      return;
    }
    const current = typeAtCell(cellsRef.current.get(cellKey(cell)));
    const target: CellValue = tool === "quick"
      ? nextQuickType(current)
      : tool === "erase" ? null : tool === "built" || tool === "open" ? tool : null;
    dragRef.current = { kind: "paint", target, lastCell: cell };
    event.currentTarget.setPointerCapture(event.pointerId);
    setCell(cell, target);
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
      setSelection({ minX: Math.min(drag.start.x, cell.x), maxX: Math.max(drag.start.x, cell.x), minY: Math.min(drag.start.y, cell.y), maxY: Math.max(drag.start.y, cell.y) });
      return;
    }
    paintSegment(drag.lastCell, cell, drag.target);
    drag.lastCell = cell;
  };

  const endPointer = () => {
    if (dragRef.current?.kind === "pan") setStatus("הלוח הוזז");
    else if (dragRef.current?.kind === "select") setStatus("המידות חושבו");
    else if (dragRef.current) setStatus("הציור עודכן");
    dragRef.current = null;
  };

  const clearBoard = () => {
    if (cellsRef.current.size === 0) return;
    if (!window.confirm("לנקות את כל הציור הנוכחי? אי אפשר לבטל את הפעולה בשלב הזה.")) return;
    const empty = new Map<string, CellRecord>();
    cellsRef.current = empty;
    setCells(empty);
    setStatus("הלוח נוקה");
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark" aria-hidden="true">ע</div>
        <div className="brand-copy">
          <p className="eyebrow">סביבת לימוד למסכת עירובין</p>
          <h1>מחברת עירובין</h1>
        </div>
        <div className="draft-badge"><span /> שלב בנייה · ציור זמני</div>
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
              <span className="tool-icon">▧</span> מדידת אזור
            </button>
          </div>
          <div className="toolbar-actions">
            <span className="pan-tip"><kbd>רווח</kbd> + גרירה להזזת הלוח</span>
            <button className="clear-button" onClick={clearBoard}>נקה לוח</button>
          </div>
        </div>

        <div className="canvas-heading">
          <div>
            <h2>לוח משבצות</h2>
            <p>משטח ללא גבולות · אפשר לצייר לכל הכיוונים, גם מעבר לראשית הצירים</p>
          </div>
          <div className="heading-side">
            <div className="counts" aria-label="כמות משבצות מסומנות">
              {CELL_TYPES.map((type) => <span key={type.id}>{type.label}: <b>{counts.byType[type.id] ?? 0}</b></span>)}
            </div>
            <div className="legend" aria-label="מקרא סוגי משבצות">
              {CELL_TYPES.map((type) => <span key={type.id}><i className={`legend-swatch ${type.id}`} />{type.label}</span>)}
              <span><i className="legend-swatch empty" />ריק</span>
            </div>
          </div>
        </div>

        <div className="analysis-bar" aria-label="הגדרות ספירת רצפים">
          <label className="analysis-toggle"><input type="checkbox" checked={runsEnabled} onChange={(event) => setRunsEnabled(event.target.checked)} /> הצגת רצפים</label>
          <label>כיוון
            <select value={runDirection} onChange={(event) => setRunDirection(event.target.value as RunViewDirection)} disabled={!runsEnabled}>
              <option value="horizontal">אופקי</option>
              <option value="vertical">אנכי</option>
              <option value="both">שניהם</option>
            </select>
          </label>
          <label>מספרים
            <select value={runMode} onChange={(event) => setRunMode(event.target.value as RunMode)} disabled={!runsEnabled}>
              <option value="length">אורך הרצף</option>
              <option value="sequence">מספור בכל משבצת</option>
            </select>
          </label>
          <span className="analysis-note">מספרים גאומטריים בלבד</span>
        </div>

        <div className="canvas-viewport" ref={viewportRef}>
          <canvas
            ref={canvasRef}
            aria-label="לוח משבצות אינסופי. לחיצה וגרירה מציירות או מודדות. החזקת רווח וגרירה מזיזה את הלוח."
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

        <div className={`measurement-panel ${selection ? "has-selection" : ""}`} aria-live="polite">
          {selection && selectionMeasure ? <>
            <div className="measure-main"><strong>{selectionMeasure.width} × {selectionMeasure.height}</strong><span>משבצות · שטח {selectionMeasure.area}</span></div>
            {CELL_TYPES.map((type) => <span className="measure-count" key={type.id}><i className={`legend-swatch ${type.id}`} />{type.label}: <b>{selectionMeasure.byType[type.id] ?? 0}</b></span>)}
            <span className="measure-count"><i className="legend-swatch empty" />ריק: <b>{selectionMeasure.empty}</b></span>
            {selectionSummary && <div className="line-summary"><span>רצף לפי הסדר</span><strong>{selectionSummary.map((run) => `${run.length} ${run.typeId ? CELL_TYPES.find((type) => type.id === run.typeId)?.label ?? run.typeId : "ריק"}`).join(" · ")}</strong></div>}
          </> : selection ? <span>האזור גדול מדי להצגת מדידה.</span> : <span>בחרו „מדידת אזור” וגררו על הלוח כדי לראות מידות וספירה.</span>}
        </div>

        <footer className="canvas-footer">
          <p role="status">{status} · {counts.marked} משבצות מסומנות</p>
          <p className="temporary-note">הציור נשמר בזיכרון בלבד בשלב זה. רענון הדפדפן ינקה אותו.</p>
        </footer>
      </section>

      <footer className="app-footer">
        <span>מחברת עירובין <b>·</b> סביבת עבודה אישית ללימוד</span>
        <span className="app-footer-right">מספרי משבצות בלבד · ללא מסקנות הלכתיות</span>
      </footer>
    </main>
  );
}
