import { isAlias, type Document } from 'yaml';
import { getValue, keysOf, nodeRange } from '../yaml/nodes';
import type { Diagnostic, Range } from '../yaml/types';
import type { Vec3 } from '../geometry/transform';
import { asMap, readParams, type ParamSchema } from './params';
import { readSun } from './sun';

/**
 * Pivots (spec: solstice-format.md#pivots): `target` and the optional
 * `ref_point`, plus `spacing` for `zx_pivot`.
 */
const X_PIVOT: ParamSchema = {
  target: { type: 'external', required: true, spec: 'pivots' },
  ref_point: {
    help: "Point, in the frame of the pivot's children, whose reflection must hit the target.",
    type: 'real3',
    unit: 'length',
    default: [0, 0, 0],
    spec: 'pivots',
  },
};

export const PIVOT_SCHEMAS = {
  x_pivot: X_PIVOT,
  zx_pivot: {
    ...X_PIVOT,
    spacing: {
      help: 'Translation along +Y, applied after the first rotation (around Z).',
      type: 'real',
      unit: 'length',
      min: { value: 0 },
      default: 0,
      spec: 'pivots',
    },
  },
} as const satisfies Record<string, ParamSchema>;

export type PivotKind = keyof typeof PIVOT_SCHEMAS;

/** `<target>`: exactly one of these. */
export const TARGET: ParamSchema = {
  anchor: {
    help: 'Identifier of the anchor to aim at: the names of its entities and its own, joined by dots, e.g. tower.receiver.aim. In a template, self stands for the top-level entity that uses it: self.unit.aim for the anchor aim of a template named unit.',
    type: 'string',
    spec: 'pivots',
  },
  // [ANIM] copy_and_normalise_pivot_data: a zero direction does not normalise,
  // and Solstice cannot create the pivot node.
  direction: {
    help: 'Direction of the reflected light, in world coordinates.',
    type: 'real3',
    nonZero: true,
    spec: 'pivots',
  },
  position: {
    help: 'Point to aim at, in world coordinates.',
    type: 'real3',
    unit: 'length',
    spec: 'pivots',
  },
  sun: { type: 'external', spec: 'pivots' },
};

/** A pivot's target as written: `anchor` is the identifier, not resolved yet. */
export type PivotTarget =
  | { type: 'anchor'; identifier: string; range?: Range }
  | { type: 'direction'; direction: Vec3 }
  | { type: 'position'; position: Vec3 }
  | { type: 'sun' };

/** A valid pivot. spec: solstice-format.md#pivots */
export interface PivotValues {
  kind: PivotKind;
  refPoint: Vec3;
  /** 0 for `x_pivot`. */
  spacing: number;
  target: PivotTarget;
  /** The pivot's value in the source, to report solving problems on. */
  range?: Range;
}

/**
 * Validate a pivot value; `pivot` is set when it has no error. The anchor
 * identifier itself is not resolved here.
 */
export function readPivot(
  doc: Document,
  kind: PivotKind,
  raw: unknown,
  context: string,
): { diagnostics: Diagnostic[]; pivot?: PivotValues } {
  const ctx = `${context} ${kind}`;
  const { map, diagnostics } = asMap(doc, raw, ctx, 'pivots');
  if (!map) return { diagnostics };
  const p = readParams(doc, map, PIVOT_SCHEMAS[kind], ctx);
  const out = p.diagnostics;
  const rawTarget = getValue(map, 'target');
  if (rawTarget === undefined) return { diagnostics: out };
  const t = asMap(doc, rawTarget, `${ctx} target`, 'pivots');
  out.push(...t.diagnostics);
  if (!t.map) return { diagnostics: out };
  const tv = readParams(doc, t.map, TARGET, `${ctx} target`);
  out.push(...tv.diagnostics);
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
  const [key] = set;
  if (out.some((d) => d.severity === 'error') || set.length !== 1 || !key) {
    return { diagnostics: out };
  }
  const target = targetOf(key, tv.values, getValue(t.map, 'anchor'));
  if (!target) return { diagnostics: out };
  const pivot: PivotValues = {
    kind,
    refPoint: (p.values.ref_point as Vec3 | undefined) ?? [0, 0, 0],
    spacing: (p.values.spacing as number | undefined) ?? 0,
    target,
  };
  const range = nodeRange(map);
  if (range) pivot.range = range;
  return { diagnostics: out, pivot };
}

function targetOf(
  key: string,
  values: Record<string, unknown>,
  anchorNode: unknown,
): PivotTarget | undefined {
  switch (key) {
    case 'anchor': {
      const identifier = values.anchor;
      if (typeof identifier !== 'string') return undefined;
      const target: PivotTarget = { type: 'anchor', identifier };
      const range = nodeRange(anchorNode);
      if (range) target.range = range;
      return target;
    }
    case 'direction':
      return { type: 'direction', direction: values.direction as Vec3 };
    case 'position':
      return { type: 'position', position: values.position as Vec3 };
    default:
      return { type: 'sun' };
  }
}
