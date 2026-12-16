import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { notebookDataPlugin } from "./server/notebookDataPlugin";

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
  plugins: [react(), notebookDataPlugin(), ...(mode === "otzaria" ? [otzariaClassicPage()] : [])],
  ...(mode === "otzaria" ? { build: { modulePreload: false as const, rollupOptions: { output: { format: "iife" as const, inlineDynamicImports: true } } } } : {}),
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
}));
