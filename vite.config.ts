import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { notebookDataPlugin } from "./server/notebookDataPlugin";
import { RELEASE_NOTES } from "./src/domain/releaseNotes";

/** No version is built without its "what is new" text (D-170). */
function releaseNotesCheck(): Plugin {
  return {
    name: "release-notes-check",
    apply: "build",
    buildStart() {
      const { version } = JSON.parse(readFileSync("public/manifest.json", "utf8")) as { version: string };
      if (RELEASE_NOTES[0]?.version !== version) throw new Error(`חסר תיאור „מה חדש” לגרסה ${version}. הוסיפו אותו בראש src/domain/releaseNotes.ts (D-170).`);
    },
  };
}

/**
 * Otzaria opens an installed plugin straight from disk (file://). There the browser engine refuses
 * `<script type="module">` and every `crossorigin` file, and the plugin stays an empty page (D-149).
 * The Otzaria build is therefore one ordinary script, loaded with `defer`.
 */
function otzariaClassicPage(): Plugin {
  return {
    name: "otzaria-classic-page",
    apply: "build",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler: (html) => {
        const page = html
          .replace(/<link rel="modulepreload"[^>]*>\s*/g, "")
          .replace(/<script type="module"/g, "<script defer")
          .replace(/\s+crossorigin(?:="[^"]*")?/g, "");
        if (/type="module"|crossorigin/.test(page) || !/<script defer/.test(page)) throw new Error("דף התוסף לא ייפתח באוצריא: נשאר בו module או crossorigin (D-149).");
        return page;
      },
    },
    // Only icon.png is used; icon drafts lying in the folder must not travel to the users.
    closeBundle() {
      const icons = path.resolve("dist/icon");
      for (const name of readdirSync(icons)) if (name !== "icon.png") rmSync(path.join(icons, name), { recursive: true });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: mode === "otzaria" ? "./" : "/",
  plugins: [react(), notebookDataPlugin(), releaseNotesCheck(), ...(mode === "otzaria" ? [otzariaClassicPage()] : [])],
  ...(mode === "otzaria" ? { build: { modulePreload: false as const, rollupOptions: { output: { format: "iife" as const, inlineDynamicImports: true } } } } : {}),
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
    // Packing locks files there for a moment, and watching a locked file stops the whole server (D-171).
    watch: { ignored: ["**/releases/**", "**/dist/**", "**/dist-desktop/**", "**/desktop-app/**"] },
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.{test,spec}.{ts,tsx}", "server/**/*.test.ts"],
  },
}));
