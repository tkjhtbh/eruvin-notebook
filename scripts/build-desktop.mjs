// Builds the Windows desktop program's inputs:
//   dist-desktop/      the notebook web app (copied into the exe as its `web` folder)
//   desktop-app/       the Electron program: main.cjs and a package.json with the version of the notebook
// The exe itself is packed from desktop-app by electron-builder (see `npm run dist:exe`).
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { build as buildWeb } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webOut = path.join(root, "dist-desktop");
const appOut = path.join(root, "desktop-app");

await buildWeb({ root, build: { outDir: webOut, emptyOutDir: true } });

// Like the Otzaria build: only the real icon travels with the program, not the icon drafts.
const iconDir = path.join(webOut, "icon");
for (const name of await readdir(iconDir)) {
  if (name !== "icon.png") await rm(path.join(iconDir, name), { recursive: true, force: true });
}

await rm(appOut, { recursive: true, force: true });
await mkdir(appOut, { recursive: true });
await bundle({
  entryPoints: [path.join(root, "desktop", "main.ts")],
  outfile: path.join(appOut, "main.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron"],
  logLevel: "warning",
});

const manifest = JSON.parse(await readFile(path.join(root, "public", "manifest.json"), "utf8"));
await writeFile(
  path.join(appOut, "package.json"),
  JSON.stringify({ name: "eruvin-notebook-desktop", productName: "מחברת עירובין", version: manifest.version, main: "main.cjs", private: true }, null, 2),
  "utf8",
);
console.log(`desktop inputs ready: version ${manifest.version}`);
