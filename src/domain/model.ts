import type { CellTypeId } from "./cellTypes";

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
