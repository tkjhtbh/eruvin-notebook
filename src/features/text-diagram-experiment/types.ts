export type SegmentKind = "built" | "open";
export type Approximation = "minus-something" | "plus-something";
export type MeasureUnit = "amot" | "tefachim" | "unspecified";

export interface ExperimentSegment {
  kind: SegmentKind;
  value: { n: number; d: number };
  unit: MeasureUnit;
  approx?: Approximation;
  start: number;
  end: number;
  sourceText: string;
}

export interface TextCandidate {
  id: string;
  sourceText: string;
  start: number;
  end: number;
  segments: ExperimentSegment[];
  totalLength?: { n: number; d: number };
  totalUnit?: MeasureUnit;
  needsManual: boolean;
  manualReason?: string;
  warnings: string[];
}
