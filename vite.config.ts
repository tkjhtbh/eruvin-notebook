import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { notebookDataPlugin } from "./server/notebookDataPlugin";

export default defineConfig(({ mode }) => ({
  base: mode === "otzaria" ? "./" : "/",
  plugins: [react(), notebookDataPlugin()],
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
