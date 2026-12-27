import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { keepBeforeSave, listCopies, readCopy, saveCopy } from "./dataCopies";

/**
 * The local data API of the notebook (`/api/notebook/*`). It is shared by the Vite dev server
 * (`notebookDataPlugin.ts`) and the Windows desktop program (`desktop/main.ts`), so both store
 * the data in exactly the same way.
 */

const execFileAsync = promisify(execFile);
const FILE_NAME = "eruvin-notebook-data.json";
const MAX_BODY_SIZE = 100 * 1024 * 1024;
const ALLOWED_ORIGINS = new Set(["http://localhost:5173", "http://127.0.0.1:5173"]);

interface Settings { dataDirectory: string }

function settingsFilePath(): string {
  const base = process.env.APPDATA || path.join(os.homedir(), ".config");
  return path.join(base, "eruvin-notebook", "settings.json");
}

async function readSettings(): Promise<Settings> {
  const file = settingsFilePath();
  try {
    const value = JSON.parse(await fs.readFile(file, "utf8")) as Partial<Settings>;
    if (typeof value.dataDirectory === "string" && value.dataDirectory.trim()) return { dataDirectory: path.resolve(value.dataDirectory) };
  } catch { /* First launch creates the default location below. */ }
  return { dataDirectory: path.join(os.homedir(), "Documents", "מחברת עירובין") };
}

async function writeSettings(settings: Settings): Promise<void> {
  const file = settingsFilePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(settings, null, 2), "utf8");
  await fs.rename(temporary, file);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.byteLength;
    if (size > MAX_BODY_SIZE) throw new Error("קובץ הנתונים גדול מדי להעברה.");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function dataFile(): Promise<string> {
  const settings = await readSettings();
  await fs.mkdir(settings.dataDirectory, { recursive: true });
  return path.join(settings.dataDirectory, FILE_NAME);
}

async function fileRevision(file: string): Promise<string | null> {
  try { return createHash("sha256").update(await fs.readFile(file)).digest("hex"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function chooseDirectory(): Promise<string | undefined> {
  if (process.platform !== "win32") throw new Error("בחירת תיקייה דרך חלון המערכת זמינה כרגע ב-Windows.");
  const script = [
    // Without this a Hebrew folder name comes back garbled.
    "[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false",
    "Add-Type -AssemblyName System.Windows.Forms",
    "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
    "$dialog.Description = 'בחר תיקייה לשמירת נתוני מחברת עירובין'",
    "$dialog.ShowNewFolderButton = $true",
    "if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.SelectedPath) }",
  ].join("; ");
  const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-STA", "-Command", script], { windowsHide: true, timeout: 120_000, maxBuffer: 1024 * 1024 });
  const selected = stdout.trim();
  return selected ? path.resolve(selected) : undefined;
}

function allowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  return !origin || ALLOWED_ORIGINS.has(origin);
}

/** Handles `/api/notebook/*`. Returns false when the request is not for this API. */
export async function handleNotebookApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
  if (!pathname.startsWith("/api/notebook/")) return false;
  if (!allowedOrigin(req)) { send(res, 403, { error: "הבקשה לתיקיית הנתונים נדחתה." }); return true; }
  try {
    if (pathname === "/api/notebook/settings" && req.method === "GET") {
      const settings = await readSettings();
      await fs.mkdir(settings.dataDirectory, { recursive: true });
      send(res, 200, { dataDirectory: settings.dataDirectory, fileName: FILE_NAME });
      return true;
    }
    if (pathname === "/api/notebook/select-folder" && req.method === "POST") {
      const selected = await chooseDirectory();
      if (!selected) { send(res, 200, { cancelled: true }); return true; }
      await fs.mkdir(selected, { recursive: true });
      await writeSettings({ dataDirectory: selected });
      send(res, 200, { dataDirectory: selected, fileName: FILE_NAME });
      return true;
    }
    if (pathname === "/api/notebook/data" && req.method === "GET") {
      const file = await dataFile();
      const revision = await fileRevision(file);
      if (!revision) { send(res, 200, { exists: false, revision: null, backup: null }); return true; }
      let backup: unknown = null;
      // A damaged file is reported with its revision, so the user can go back to an earlier copy (D-171).
      try { backup = JSON.parse(await fs.readFile(file, "utf8")); } catch (error) { if (!(error instanceof SyntaxError)) throw error; }
      send(res, 200, { exists: true, revision, backup });
      return true;
    }
    if (pathname === "/api/notebook/data" && req.method === "PUT") {
      const body = await readBody(req) as { backup?: unknown; expectedRevision?: unknown; keepCopy?: unknown };
      if (!body || typeof body !== "object" || !body.backup || typeof body.expectedRevision !== "string" && body.expectedRevision !== null) {
        send(res, 400, { error: "מבנה קובץ הנתונים אינו תקין." });
        return true;
      }
      const file = await dataFile();
      const currentRevision = await fileRevision(file);
      if (currentRevision !== body.expectedRevision) { send(res, 409, { error: "התיקייה עודכנה ממקום אחר. טען מחדש לפני שמירה.", revision: currentRevision }); return true; }
      // A copy that cannot be written must not stop the save itself, unless it was asked for.
      try { await keepBeforeSave(path.dirname(file), file, body.keepCopy === true); }
      catch (error) { if (body.keepCopy === true) throw error; }
      const serialized = JSON.stringify(body.backup, null, 2);
      const temporary = `${file}.${process.pid}.tmp`;
      await fs.writeFile(temporary, serialized, "utf8");
      await fs.rename(temporary, file);
      send(res, 200, { revision: createHash("sha256").update(serialized).digest("hex") });
      return true;
    }
    if (pathname === "/api/notebook/copies" && req.method === "GET") {
      const directory = path.dirname(await dataFile());
      const name = new URL(req.url ?? "/", "http://localhost").searchParams.get("name");
      if (name === null) send(res, 200, { copies: await listCopies(directory) });
      else send(res, 200, { backup: await readCopy(directory, name) });
      return true;
    }
    if (pathname === "/api/notebook/copies" && req.method === "POST") {
      const body = await readBody(req) as { backup?: unknown; kind?: unknown };
      if (!body || typeof body.backup !== "object" || !body.backup || (body.kind !== "unsynced" && body.kind !== "restore")) {
        send(res, 400, { error: "מבנה העותק אינו תקין." });
        return true;
      }
      send(res, 200, { name: await saveCopy(path.dirname(await dataFile()), body.kind, JSON.stringify(body.backup, null, 2)) });
      return true;
    }
    send(res, 404, { error: "פעולת תיקיית הנתונים אינה מוכרת." });
  } catch (error) {
    send(res, 500, { error: error instanceof Error ? error.message : "הפעולה עם תיקיית הנתונים נכשלה." });
  }
  return true;
}
