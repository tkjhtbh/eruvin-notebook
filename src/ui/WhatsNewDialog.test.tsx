import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { WhatsNewDialog } from "./WhatsNewDialog";

afterEach(() => { window.localStorage.clear(); document.body.innerHTML = ""; });

async function start(): Promise<{ open: boolean; stop: () => void }> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => { root.render(<WhatsNewDialog />); });
  return { open: Boolean(host.querySelector("[role='dialog']")), stop: () => act(() => root.unmount()) };
}

it("opens on the first start only, even when the program is left without closing it (D-170)", async () => {
  const first = await start();
  expect(first.open).toBe(true);
  first.stop();
  expect((await start()).open).toBe(false);
});
