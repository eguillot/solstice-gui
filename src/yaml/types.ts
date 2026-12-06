/** Character offsets `[start, end)` into the source text. */
export type Range = readonly [start: number, end: number];

export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  severity: Severity;
  message: string;
  /** Location in the source text, when known. */
  range?: Range;
  /** 1-based line/column of `range[0]`, for display. */
  line?: number;
  col?: number;
  /** Anchor in docs/solstice-format.md, e.g. `cylinder`. */
  spec?: string;
}
