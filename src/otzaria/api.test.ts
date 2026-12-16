import { afterEach, describe, expect, it, vi } from "vitest";
import { connectOtzariaTheme, isOtzariaHost, openOtzariaReference, resolveOtzariaReference, saveOtzariaBackup, type OtzariaApi } from "./api";

const originalApi = window.Otzaria;

afterEach(() => {
  window.Otzaria = originalApi;
  document.documentElement.removeAttribute("data-otzaria-plugin");
  document.documentElement.removeAttribute("style");
});

describe("Otzaria host bridge", () => {
  it("detects the host and stores the notebook as a plugin-private value", async () => {
    const call = vi.fn(async () => ({ success: true }));
    window.Otzaria = { call, on: vi.fn() } satisfies OtzariaApi;

    expect(isOtzariaHost()).toBe(true);
    await saveOtzariaBackup({} as never);

    expect(call).toHaveBeenCalledWith("storage.set", expect.objectContaining({
      key: "eruvin-notebook.backup.v1",
      value: {},
    }));
  });

  it("waits for Otzaria when the page starts before it is ready (D-151)", async () => {
    let calls = 0;
    const call = vi.fn(async () => { calls += 1; if (calls < 3) throw new Error("Otzaria SDK not ready yet"); return { success: true }; });
    window.Otzaria = { call, on: vi.fn() } satisfies OtzariaApi;
    await saveOtzariaBackup({} as never);
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("applies Otzaria colors without changing the notebook's typography or sizing", () => {
    let bootListener: ((payload: unknown) => void) | undefined;
    const on = vi.fn((eventName: string, listener: (payload: unknown) => void) => {
      if (eventName === "plugin.boot") bootListener = listener;
    });
    window.Otzaria = { call: vi.fn(), on } satisfies OtzariaApi;

    connectOtzariaTheme();
    bootListener?.({ theme: {
      colorScheme: { primary: "#123456", onSurface: "#111111" },
      typography: { fontFamily: "FrankRuhlCLM", uiFontFamily: "Rubik", fontSize: 21, lineHeight: 1.6 },
      surfaces: { panel: "#f1f2f3", topBar: "#e7e8e9" },
      radius: 8,
      density: { topBarHeight: 56 },
    } });

    expect(on).toHaveBeenCalledWith("theme.changed", expect.any(Function));
    expect(document.documentElement.style.getPropertyValue("--color-primary")).toBe("#123456");
    expect(document.documentElement.style.getPropertyValue("--font-main")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--font-ui")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--surface-panel")).toBe("#f1f2f3");
    expect(document.documentElement.style.getPropertyValue("--top-bar-height")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--radius")).toBe("");
    expect(document.documentElement.dataset.otzariaPlugin).toBe("true");
  });

  it("resolves a source through Otzaria and opens the selected book reference", async () => {
    const suggestion = { bookUid: "id:42", bookId: "עירובין", type: "text", title: "רש\"י עירובין", reference: "עירובין דף כג", index: 123, isPdf: false, bookPath: "ש\"ס, בבלי" };
    const call = vi.fn(async (method: string) => method === "library.resolveRef"
      ? { success: true, data: [suggestion] }
      : { success: true, data: true });
    window.Otzaria = { call, on: vi.fn() } satisfies OtzariaApi;

    await expect(resolveOtzariaReference("עירובין כג.")).resolves.toEqual([suggestion]);
    await openOtzariaReference(suggestion);

    expect(call).toHaveBeenNthCalledWith(1, "library.resolveRef", { ref: "עירובין כג.", limit: 8 });
    expect(call).toHaveBeenNthCalledWith(2, "reader.openBookAtRef", { bookUid: "id:42", ref: "עירובין דף כג", index: 123, highlight: true });
  });
});
