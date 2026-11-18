import type { CellTypeDefinition, CellTypeId } from "./cellTypes";

export interface Fraction {
  n: number;
  d: number;
}

export interface SubCellRegion {
  xStart: Fraction;
  xEnd: Fraction;
  yStart: Fraction;
  yEnd: Fraction;
  typeId: CellTypeId;
}

export interface CellRecord {
  x: number;
  y: number;
  regions: SubCellRegion[];
}

export interface DiagramGeometry {
  id: string;
  geometryVersion: number;
  fingerprint: string;
  cells: CellRecord[];
  createdAt: string;
}

export interface DiagramExplanation {
  id: string;
  geometryId: string;
  title: string;
  source: {
    tractate?: string;
    chapter?: string;
    daf?: number;
    side?: "a" | "b" | "unknown";
    topic?: string;
  };
  tags: string[];
  content: string;
  visibility: "private" | "shared";
  collectionId?: string;
  collectionOrder?: number;
  authorId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersonalNote {
  id: string;
  explanationId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramCollection {
  id: string;
  title: string;
  source?: DiagramExplanation["source"];
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramDraft {
  id: string;
  explanationId?: string;
  baseGeometryId?: string;
  cells: CellRecord[];
  updatedAt: string;
}

export interface LibraryBackup {
  format: "eruvin-notebook-backup";
  schemaVersion: number;
  exportedAt: string;
  cellTypes: CellTypeDefinition[];
  geometries: DiagramGeometry[];
  explanations: DiagramExplanation[];
  collections: DiagramCollection[];
  personalNotes: PersonalNote[];
  drafts?: DiagramDraft[];
}

export function fullCell(x: number, y: number, typeId: CellTypeId): CellRecord {
  return {
    x,
    y,
    regions: [{
      xStart: { n: 0, d: 1 },
      xEnd: { n: 1, d: 1 },
      yStart: { n: 0, d: 1 },
      yEnd: { n: 1, d: 1 },
      typeId,
    }],
  };
}
