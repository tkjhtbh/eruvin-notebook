export type CellTypeId = string;

export interface CellTypeDefinition {
  id: CellTypeId;
  label: string;
  color: string;
  order: number;
  pattern: "solid" | "dots";
}

export const CELL_TYPES: readonly CellTypeDefinition[] = [
  { id: "built", label: "עומד", color: "#536579", order: 1, pattern: "solid" },
  { id: "open", label: "פרוץ", color: "#e5e7e7", order: 2, pattern: "dots" },
];

export const EMPTY: null = null;
export type CellValue = CellTypeId | typeof EMPTY;

export function nextQuickType(current: CellValue): CellTypeId {
  return current === "built" ? "open" : "built";
}

