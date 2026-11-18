import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { CELL_TYPES, nextQuickType, type CellValue } from "../domain/cellTypes";
import { cellKey, screenToWorld, type Camera, type Point } from "../domain/coordinates";
import { computeRuns, isFullRegion } from "../domain/geometry";
import { fullCell, type CellRecord } from "../domain/model";
import { layoutRunLabels } from "./runLabels";

type Tool = "quick" | "built" | "open" | "erase";
type Drag =
  | { kind: "paint"; target: CellValue; lastCell: Point }
  | { kind: "pan"; start: Point; offset: Point };

const CELL_SIZE = 32;

function typeAtCell(cell: CellRecord | undefined): CellValue {
  const region = cell?.regions.length === 1 ? cell.regions[0] : undefined;
  return region && isFullRegion(region) ? region.typeId : null;
}

function fractionValue(value: { n: number; d: number }): number {
  return value.n / value.d;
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
  const initializedCameraRef = useRef(false);
  const [cells, setCells] = useState(() => new Map<string, CellRecord>());
  const [tool, setTool] = useState<Tool>("quick");
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [status, setStatus] = useState("לחצו על משבצת כדי להתחיל לצייר");

  const camera: Camera = { offsetX: offset.x, offsetY: offset.y, cellSize: CELL_SIZE };
  const cellList = useMemo(() => [...cells.values()], [cells]);
  const horizontalRuns = useMemo(() => computeRuns(cellList, "horizontal"), [cellList]);
  const verticalRuns = useMemo(() => computeRuns(cellList, "vertical"), [cellList]);
  const runLabels = useMemo(() => layoutRunLabels(horizontalRuns, verticalRuns), [horizontalRuns, verticalRuns]);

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
            context.fillStyle = "rgba(139, 39, 39, .42)";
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
      const centerX = label.centerX * CELL_SIZE + offset.x;
      const centerY = label.centerY * CELL_SIZE + offset.y;
      if (centerX < -CELL_SIZE || centerX > canvasSize.width + CELL_SIZE || centerY < -CELL_SIZE || centerY > canvasSize.height + CELL_SIZE) continue;
      drawRunLabel(context, String(label.length), centerX, centerY, label.side);
    }
  }, [canvasSize, cells, offset, runLabels]);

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
    const current = typeAtCell(cellsRef.current.get(cellKey(cell)));
    const target: CellValue = tool === "quick"
      ? nextQuickType(current)
      : tool === "erase" ? null : tool;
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
    paintSegment(drag.lastCell, cell, drag.target);
    drag.lastCell = cell;
  };

  const endPointer = () => {
    if (dragRef.current?.kind === "pan") setStatus("הלוח הוזז");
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
          <div className="legend" aria-label="מקרא סוגי משבצות">
            {CELL_TYPES.map((type) => <span key={type.id}><i className={`legend-swatch ${type.id}`} />{type.label}</span>)}
            <span><i className="legend-swatch empty" />ריק</span>
          </div>
        </div>

        <div className="canvas-viewport" ref={viewportRef} style={{ backgroundPosition: `${offset.x}px ${offset.y}px` }}>
          <canvas
            ref={canvasRef}
            aria-label="לוח משבצות אינסופי. לחיצה וגרירה מציירות. החזקת רווח וגרירה מזיזה את הלוח."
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
