import type { CellRecord } from "./model";

export interface CellChange {
  key: string;
  before?: CellRecord;
  after?: CellRecord;
}

export interface HistoryAction {
  label: string;
  changes: CellChange[];
}

export interface HistoryState {
  past: HistoryAction[];
  future: HistoryAction[];
}

export const EMPTY_HISTORY: HistoryState = { past: [], future: [] };
const MAX_HISTORY = 100;

export function recordAction(history: HistoryState, action: HistoryAction): HistoryState {
  if (action.changes.length === 0) return history;
  return { past: [...history.past, action].slice(-MAX_HISTORY), future: [] };
}

function apply(current: Map<string, CellRecord>, action: HistoryAction, side: "before" | "after"): Map<string, CellRecord> {
  const next = new Map(current);
  for (const change of action.changes) {
    const value = change[side];
    if (value) next.set(change.key, value);
    else next.delete(change.key);
  }
  return next;
}

export function undo(history: HistoryState, cells: Map<string, CellRecord>): { history: HistoryState; cells: Map<string, CellRecord> } {
  const action = history.past.at(-1);
  if (!action) return { history, cells };
  return {
    history: { past: history.past.slice(0, -1), future: [action, ...history.future] },
    cells: apply(cells, action, "before"),
  };
}

export function redo(history: HistoryState, cells: Map<string, CellRecord>): { history: HistoryState; cells: Map<string, CellRecord> } {
  const action = history.future[0];
  if (!action) return { history, cells };
  return {
    history: { past: [...history.past, action].slice(-MAX_HISTORY), future: history.future.slice(1) },
    cells: apply(cells, action, "after"),
  };
}
