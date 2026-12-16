/**
 * Windows desktop program ("exe") of the notebook.
 *
 * It does what `npm run dev` does for the browser, without Node.js or a terminal:
 * - serves the built notebook (the `web` folder next to the program) on http://localhost:5173,
 *   the same address as the browser version, so the data API and the origin rules stay unchanged;
 * - serves the local data API (`/api/notebook/*`) from `server/notebookApi.ts`;
 * - opens the notebook in its own window.
 */
import { app, BrowserWindow, dialog } from "electron";
import { createReadStream, promises as fs } from "node:fs";
import http from "node:http";
import path from "node:path";
import { handleNotebookApi } from "../server/notebookApi";

const PORT = 5173;
const HOST = "localhost";
const APP_URL = `http://${HOST}:${PORT}/`;

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

function webRoot(): string {
  return app.isPackaged ? path.join(process.resourcesPath, "web") : path.resolve(__dirname, "..", "dist-desktop");
}

async function serveStatic(root: string, pathname: string, res: http.ServerResponse): Promise<void> {
  const decoded = decodeURIComponent(pathname);
  let file = path.resolve(root, `.${decoded}`);
  // Never serve anything outside the web folder.
  if (file !== root && !file.startsWith(root + path.sep)) { res.statusCode = 403; res.end(); return; }
  try {
    const stat = await fs.stat(file);
    if (stat.isDirectory()) file = path.join(file, "index.html");
  } catch {
    // Unknown address without a file extension: a page route of the single-page app.
    if (path.extname(file)) { res.statusCode = 404; res.end(); return; }
    file = path.join(root, "index.html");
  }
  res.setHeader("Content-Type", MIME_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream");
  res.setHeader("Cache-Control", "no-cache");
  createReadStream(file).on("error", () => { res.statusCode = 500; res.end(); }).pipe(res);
}

function startServer(root: string): Promise<http.Server> {
  const server = http.createServer(async (req, res) => {
    try {
      if (await handleNotebookApi(req, res)) return;
      const pathname = new URL(req.url ?? "/", APP_URL).pathname;
      await serveStatic(root, pathname, res);
    } catch {
      res.statusCode = 500;
      res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, HOST, () => resolve(server));
  });
}

let mainWindow: BrowserWindow | undefined;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 760,
    minHeight: 520,
    title: "מחברת עירובין",
    icon: path.join(webRoot(), "icon", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  mainWindow.on("closed", () => { mainWindow = undefined; });
  void mainWindow.loadURL(APP_URL);
}

async function main(): Promise<void> {
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  await app.whenReady();
  let server: http.Server;
  try {
    server = await startServer(webRoot());
  } catch {
    dialog.showErrorBox(
      "מחברת עירובין לא נפתחה",
      `הכתובת ${APP_URL} תפוסה כרגע. כנראה שהמחברת כבר פתוחה בחלון אחר, או שהשרת של המחברת בדפדפן רץ.\nסגרו את התוכנית האחרת ונסו שוב.`,
    );
    app.quit();
    return;
  }
  app.on("before-quit", () => { server.close(); });
  app.on("window-all-closed", () => app.quit());
  createWindow();
}

void main();
