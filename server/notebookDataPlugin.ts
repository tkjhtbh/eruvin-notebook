import type { Plugin } from "vite";
import { handleNotebookApi } from "./notebookApi";

/** Vite dev server: serves the local data API (the logic lives in `notebookApi.ts`). */
export function notebookDataPlugin(): Plugin {
  return {
    name: "eruvin-notebook-local-data",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!(await handleNotebookApi(req, res))) next();
      });
    },
  };
}
