export type CellTypeId = string;

export interface CellTypeDefinition {
  id: CellTypeId;
  label: string;
  color: string;
  order: number;
  pattern: "solid" | "dots";
}

/** Tzurat hapetach (D-133): drawn only by its own tool; the quick switch turns it back into built, then open. */
export const DOORFRAME = "doorframe";

/** Beam (korah, D-162): drawn only by its own tool, like tzurat hapetach: a thick dark-brown line, no posts. */
export const BEAM = "beam";

export const CELL_TYPES: readonly CellTypeDefinition[] = [
  { id: "built", label: "עומד", color: "#536579", order: 1, pattern: "solid" },
  { id: "open", label: "פרוץ", color: "#e5e7e7", order: 2, pattern: "dots" },
  { id: DOORFRAME, label: "צורת הפתח", color: "#e5e7e7", order: 3, pattern: "dots" },
  { id: BEAM, label: "קורה", color: "#e5e7e7", order: 4, pattern: "dots" },
];

export const EMPTY: null = null;
export type CellValue = CellTypeId | typeof EMPTY;

/** Types drawn on the dotted open background. */
export function hasOpenBackground(typeId: CellTypeId | undefined): boolean {
  return typeId === "open" || typeId === DOORFRAME || typeId === BEAM;
}

export function nextQuickType(current: CellValue): CellTypeId {
  return current === "built" ? "open" : "built";
}

