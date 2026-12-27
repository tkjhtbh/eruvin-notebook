import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fullCell, type LibraryBackup } from "../domain/model";
import { replaceNotebookWithBackup } from "./backupStorage";
import { loadActiveDraft, saveActiveDraft } from "./draftStorage";
import { reconcileWithFolder, rememberFolderSync, storedNotebookBackup } from "./folderSync";

/** A data folder in memory, with the same answers as `server/notebookApi.ts`. */
let folder: { revision: string; backup: LibraryBackup | null } | undefined;
let copies: Array<{ kind: string; backup: LibraryBackup }>;
let copiesFail: boolean;

beforeEach(async () => {
  folder = undefined; copies = []; copiesFail = false;
  localStorage.clear();
  await saveActiveDraft([]);
  vi.stubGlobal("fetch", async (address: string, options?: { method?: string; body?: string }) => {
    const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    const body = options?.body ? JSON.parse(options.body) : undefined;
    if (address.endsWith("/copies")) {
      if (copiesFail) return answer(500, { error: "disk full" });
      copies.push(body); return answer(200, { name: "copy" });
    }
    if (options?.method !== "PUT") return answer(200, folder ? { exists: true, ...folder } : { exists: false, revision: null, backup: null });
    if (body.expectedRevision !== (folder?.revision ?? null)) return answer(409, { error: "conflict" });
    folder = { revision: `r${Number(folder?.revision.slice(1) ?? 0) + 1}`, backup: body.backup };
    return answer(200, { revision: folder.revision });
  });
});

const cellsOf = (backup: LibraryBackup | null | undefined) => backup?.drafts?.find((draft) => draft.id === "active-board")?.cells.length;
/** Opens the notebook as the program does. */
async function open() {
  const result = await reconcileWithFolder();
  if (result.take) { await replaceNotebookWithBackup(result.take); await rememberFolderSync(result.revision, await storedNotebookBackup()); }
  return result;
}

describe("opening the notebook does not lose drawings (D-171)", () => {
  it("a drawing whose folder save failed is still there after opening again, and reaches the folder", async () => {
    await saveActiveDraft([fullCell(0, 0, "built")]);
    await open();
    await open();
    await saveActiveDraft([fullCell(0, 0, "built"), fullCell(1, 0, "open")]); // never written to the folder
    expect((await open()).pushed).toBe(true);
    expect((await loadActiveDraft())?.cells).toHaveLength(2);
    expect(cellsOf(folder?.backup)).toBe(2);
    expect(copies).toHaveLength(0);
  });

  it("nothing changed here: the newer folder is loaded without a copy", async () => {
    await saveActiveDraft([fullCell(0, 0, "built")]);
    await open();
    const other = structuredClone(folder!.backup!);
    other.drafts![0]!.cells.push(fullCell(5, 5, "open"));
    folder = { revision: "r9", backup: other };
    await open();
    expect((await loadActiveDraft())?.cells).toHaveLength(2);
    expect(copies).toHaveLength(0);
  });

  it("both changed: the folder is loaded and the local drawings are kept as a copy", async () => {
    await saveActiveDraft([fullCell(0, 0, "built")]);
    await open();
    folder = { revision: "r9", backup: { ...structuredClone(folder!.backup!), drafts: [{ id: "active-board", cells: [fullCell(7, 7, "open")], updatedAt: "2026-01-01T00:00:00.000Z" }] } };
    await saveActiveDraft([fullCell(0, 0, "built"), fullCell(1, 0, "built"), fullCell(2, 0, "built")]);
    expect((await open()).kept).toBe(true);
    expect(copies.map((copy) => [copy.kind, cellsOf(copy.backup)])).toEqual([["unsynced", 3]]);
    expect((await loadActiveDraft())?.cells).toHaveLength(1);
  });

  it("replaces nothing when the copy cannot be written or the folder file is damaged", async () => {
    await saveActiveDraft([fullCell(0, 0, "built")]);
    await open();
    await saveActiveDraft([fullCell(0, 0, "built"), fullCell(1, 0, "built")]);
    folder = { revision: "r9", backup: { ...structuredClone(folder!.backup!), drafts: [] } };
    copiesFail = true;
    await expect(open()).rejects.toThrow("disk full");
    folder = { revision: "r10", backup: null };
    await expect(open()).rejects.toThrow("פגום");
    expect((await loadActiveDraft())?.cells).toHaveLength(2);
    expect(folder.revision).toBe("r10");
  });
});
