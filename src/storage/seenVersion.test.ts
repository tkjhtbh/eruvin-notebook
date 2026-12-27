import { afterEach, describe, expect, it } from "vitest";
import { loadSeenVersion, saveSeenVersion } from "./seenVersion";

describe("last seen version (D-170)", () => {
  afterEach(() => { delete window.Otzaria; window.localStorage.clear(); });

  it("is remembered by the program itself", async () => {
    expect(await loadSeenVersion()).toBeUndefined();
    await saveSeenVersion("0.1.22");
    expect(await loadSeenVersion()).toBe("0.1.22");
  });

  it("is remembered by Otzaria inside Otzaria", async () => {
    const stored = new Map<unknown, unknown>();
    window.Otzaria = {
      on: () => undefined,
      call: async (method, params) => {
        if (method === "storage.set") { stored.set(params!.key, params!.value); return { success: true }; }
        return { success: true, data: stored.get(params!.key) ?? null };
      },
    };
    expect(await loadSeenVersion()).toBeUndefined();
    await saveSeenVersion("0.1.22");
    expect(await loadSeenVersion()).toBe("0.1.22");
    expect(window.localStorage).toHaveLength(0);
  });
});
