import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fullCell } from "../domain/model";
import type { FreeStroke } from "../domain/freeStrokes";
import { copyDrawingAsPicture, DiagramExportActions } from "./DiagramExportActions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const cells = [fullCell(0, 0, "built"), fullCell(1, 0, "open")];
const stroke: FreeStroke = { id: "s1", kind: "pen", color: "#c62828", width: 4, points: [{ x: 0, y: 0 }, { x: 2, y: 2 }] };
let host: HTMLDivElement;
let root: Root;

beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; vi.restoreAllMocks(); });

const button = (label: string) => [...document.querySelectorAll("button")].find((item) => item.textContent === label || item.getAttribute("aria-label") === label)!;

describe("export window (D-150)", () => {
  it("keeps one steady preview picture when the board has no extra layers", async () => {
    await act(async () => root.render(<DiagramExportActions cells={cells} />));
    await act(async () => button("ייצוא ציור").click());
    const image = document.querySelector<HTMLImageElement>(".diagram-export-preview img")!;
    const address = image.src;
    let changes = 0;
    const observer = new MutationObserver((records) => { changes += records.length; });
    observer.observe(document.querySelector(".diagram-export-preview")!, { attributes: true, childList: true, subtree: true });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 100)); });
    observer.disconnect();
    expect(changes).toBe(0);
    expect(document.querySelector(".diagram-export-preview img")).toBe(image);
    expect(image.src).toBe(address);
  });

  it("exports a board that has only free drawing", async () => {
    await act(async () => root.render(<DiagramExportActions cells={[]} strokes={[stroke]} />));
    expect(button("ייצוא ציור").disabled).toBe(false);
    await act(async () => button("ייצוא ציור").click());
    expect(decodeURIComponent(document.querySelector<HTMLImageElement>(".diagram-export-preview img")!.src)).toContain("free-stroke-s1");
  });

  it("prints from a frame inside the page, because Otzaria blocks new windows", async () => {
    const open = vi.spyOn(window, "open");
    await act(async () => root.render(<DiagramExportActions cells={cells} title="מבוי" />));
    await act(async () => button("ייצוא ציור").click());
    await act(async () => button("ייצוא PDF").click());
    expect(open).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLIFrameElement>("#eruvin-print-frame")!.srcdoc).toContain("window.print()");
  });
});

describe("copying straight from the board (D-172)", () => {
  /** jsdom draws no pictures: loading the SVG succeeds at once and the canvas returns a tiny PNG. */
  const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (letter) => letter.charCodeAt(0));
  let svg: string;
  beforeEach(() => {
    svg = "";
    vi.stubGlobal("Image", class { onload?: () => void; set src(_value: string) { queueMicrotask(() => this.onload?.()); } });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob: Blob) => { if (blob.type.startsWith("image/svg")) void blob.text().then((text) => { svg = text; }); return "blob:test"; }, revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect: () => undefined, drawImage: () => undefined } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob([png], { type: "image/png" })));
  });
  afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, "clipboard"); });

  it("puts a PNG on the clipboard, with the free drawing", async () => {
    const write = vi.fn(async (_items: unknown[]) => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { write } });
    vi.stubGlobal("ClipboardItem", class { constructor(readonly data: Record<string, Blob>) {} });
    expect(await copyDrawingAsPicture({ cells, strokes: [stroke], showDimensions: true, downloadIfBlocked: true })).toBe("copied");
    expect((write.mock.calls[0]![0]![0] as { data: Record<string, Blob> }).data["image/png"]!.size).toBeGreaterThan(0);
    expect(svg).toContain("free-stroke-s1");
  });

  it("downloads only when asked, if the clipboard is blocked", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    expect(await copyDrawingAsPicture({ cells, showDimensions: true, downloadIfBlocked: false })).toBe("blocked");
    expect(click).not.toHaveBeenCalled();
    expect(await copyDrawingAsPicture({ cells, showDimensions: true, downloadIfBlocked: true })).toBe("downloaded");
    expect(click).toHaveBeenCalledOnce();
  });
});
