import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Earlier copies of the data file (D-171), in a folder beside it.
 * - "auto": the file as it was before a save, at most one every 10 minutes.
 * - "unsynced": drawings of a browser that were not in the folder.
 * - "restore": the notebook as it was just before the user went back to an earlier copy.
 */
export type CopyKind = "auto" | "unsynced" | "restore";
export interface DataCopy { name: string; kind: CopyKind; savedAt: string; size: number }

export const COPIES_FOLDER = "עותקים קודמים";
const AUTO_INTERVAL_MS = 10 * 60 * 1000;
const RECENT_AUTO = 10;
const DAILY_AUTO = 30;
const KEPT_OTHER = 20;
const NAME = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.(auto|unsynced|restore)\.json$/;

export function parseCopyName(name: string): { kind: CopyKind; savedAt: string } | undefined {
  const match = NAME.exec(name);
  return match ? { kind: match[6] as CopyKind, savedAt: `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z` } : undefined;
}

/** Names to delete: the newest automatic copies stay, then one for each day; other kinds are kept by number. */
export function copiesToDelete(names: string[]): string[] {
  const sorted = names.filter((name) => parseCopyName(name)).sort().reverse();
  const of = (kind: CopyKind) => sorted.filter((name) => parseCopyName(name)!.kind === kind);
  const days = new Set<string>();
  const oldAuto = of("auto").slice(RECENT_AUTO).filter((name) => {
    const day = name.slice(0, 10);
    if (days.has(day) || days.size >= DAILY_AUTO) return true;
    days.add(day);
    return false;
  });
  return [...oldAuto, ...of("unsynced").slice(KEPT_OTHER), ...of("restore").slice(KEPT_OTHER)];
}

async function copyNames(directory: string): Promise<string[]> {
  try { return (await fs.readdir(path.join(directory, COPIES_FOLDER))).filter((name) => parseCopyName(name)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function saveCopy(directory: string, kind: CopyKind, content: string | Buffer, now = new Date()): Promise<string> {
  const folder = path.join(directory, COPIES_FOLDER);
  await fs.mkdir(folder, { recursive: true });
  const name = `${now.toISOString().replace(/[:.]/g, "-")}.${kind}.json`;
  const temporary = path.join(folder, `${name}.tmp`);
  await fs.writeFile(temporary, content);
  await fs.rename(temporary, path.join(folder, name));
  for (const old of copiesToDelete(await copyNames(directory))) await fs.rm(path.join(folder, old), { force: true });
  return name;
}

/** Keeps the data file as it is now, before it is replaced. `always` skips the 10-minute limit. */
export async function keepBeforeSave(directory: string, file: string, always = false, now = new Date()): Promise<void> {
  if (!always) {
    const newest = (await copyNames(directory)).filter((name) => parseCopyName(name)!.kind === "auto").sort().at(-1);
    if (newest) {
      const age = now.getTime() - Date.parse(parseCopyName(newest)!.savedAt);
      if (age >= 0 && age < AUTO_INTERVAL_MS) return;
    }
  }
  let content: Buffer;
  try { content = await fs.readFile(file); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  await saveCopy(directory, "auto", content, now);
}

export async function listCopies(directory: string): Promise<DataCopy[]> {
  const names = (await copyNames(directory)).sort().reverse();
  return Promise.all(names.map(async (name) => ({ name, ...parseCopyName(name)!, size: (await fs.stat(path.join(directory, COPIES_FOLDER, name))).size })));
}

/** Only names this module writes are accepted, so nothing outside the copies folder can be read. */
export async function readCopy(directory: string, name: string): Promise<unknown> {
  if (!parseCopyName(name)) throw new Error("שם העותק אינו תקין.");
  return JSON.parse(await fs.readFile(path.join(directory, COPIES_FOLDER, name), "utf8"));
}
