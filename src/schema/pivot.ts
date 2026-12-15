import { isAlias, type Document } from 'yaml';
import { getValue, keysOf, nodeRange } from '../yaml/nodes';
import type { Diagnostic } from '../yaml/types';
import { asMap, readParams, type ParamSchema } from './params';
import { readSun } from './sun';

/**
 * Pivots (spec: solstice-format.md#pivots): `target` and the optional
 * `ref_point`, plus `spacing` for `zx_pivot`.
 */
const X_PIVOT: ParamSchema = {
  target: { type: 'external', required: true, spec: 'pivots' },
  ref_point: { type: 'real3', default: [0, 0, 0], spec: 'pivots' },
};

export const PIVOT_SCHEMAS = {
  x_pivot: X_PIVOT,
  zx_pivot: {
    ...X_PIVOT,
    spacing: { type: 'real', min: { value: 0 }, default: 0, spec: 'pivots' },
  },
} as const satisfies Record<string, ParamSchema>;

export type PivotKind = keyof typeof PIVOT_SCHEMAS;

/** `<target>`: exactly one of these. */
export const TARGET: ParamSchema = {
  anchor: { type: 'string', spec: 'pivots' },
  direction: { type: 'real3', spec: 'pivots' },
  position: { type: 'real3', spec: 'pivots' },
  sun: { type: 'external', spec: 'pivots' },
};

/** Validate a pivot value. The anchor identifier itself is not resolved here. */
export function readPivot(
  doc: Document,
  kind: PivotKind,
  raw: unknown,
  context: string,
): Diagnostic[] {
  const ctx = `${context} ${kind}`;
  const { map, diagnostics } = asMap(doc, raw, ctx, 'pivots');
  if (!map) return diagnostics;
  const out = readParams(doc, map, PIVOT_SCHEMAS[kind], ctx).diagnostics;
  const rawTarget = getValue(map, 'target');
  if (rawTarget === undefined) return out;
  const t = asMap(doc, rawTarget, `${ctx} target`, 'pivots');
  out.push(...t.diagnostics);
  if (!t.map) return out;
  out.push(...readParams(doc, t.map, TARGET, `${ctx} target`).diagnostics);
  const set = keysOf(t.map).filter((k) => k in TARGET);
  if (set.length !== 1) {
    const d: Diagnostic = {
      severity: 'error',
      message:
        set.length === 0
          ? `${ctx} target: one of anchor, direction, position or sun is required`
          : `${ctx} target: only one of ${set.map((k) => `\`${k}\``).join(', ')} is allowed`,
      spec: 'pivots',
    };
    const range = nodeRange(t.map);
    if (range) d.range = range;
    out.push(d);
  }
  // A sun target is re-parsed as a full sun; an alias to the top-level sun is checked there.
  const sun = getValue(t.map, 'sun');
  if (sun !== undefined && !isAlias(sun)) out.push(...readSun(doc, sun));
  return out;
}
