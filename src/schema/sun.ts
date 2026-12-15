import type { Document } from 'yaml';
import { getValue, keysOf, nodeRange } from '../yaml/nodes';
import type { Diagnostic } from '../yaml/types';
import { asMap, readParams, readSpectrumList, type ParamSchema } from './params';

// spec: solstice-format.md#sun — `spectrum` (a data list) is edited elsewhere.
const POSITIVE = { value: 0, open: true } as const;

/** spec: solstice-format.md#sun — `dni` in ]0, INF), W/m². */
export const SUN: ParamSchema = {
  dni: { type: 'real', required: true, min: POSITIVE, spec: 'sun' },
};

/** spec: solstice-format.md#sun — at most one sun shape; none = point source. */
export const SUN_SHAPES = {
  pillbox: {
    half_angle: { type: 'real', required: true, min: POSITIVE, max: { value: 90 }, spec: 'sun' },
  },
  // D13: the parser bounds it to ]0, 90] (the man page says ]0, INF)).
  gaussian: {
    std_dev: { type: 'real', required: true, min: POSITIVE, max: { value: 90 }, spec: 'sun' },
  },
  buie: {
    csr: { type: 'real', required: true, min: { value: 1e-6 }, max: { value: 0.849 }, spec: 'sun' },
  },
} as const satisfies Record<string, ParamSchema>;

export type SunShape = keyof typeof SUN_SHAPES;
export const isSunShape = (k: string): k is SunShape => k in SUN_SHAPES;

/** Every key of the sun mapping: `dni`, the spectrum list and the shapes. */
const SUN_KEYS: ParamSchema = {
  ...SUN,
  spectrum: { type: 'external', spec: 'spectrum' },
  ...Object.fromEntries(
    Object.keys(SUN_SHAPES).map((k) => [k, { type: 'external', spec: 'sun' } as const]),
  ),
};

/**
 * Validate a sun value (spec: solstice-format.md#sun): `dni`, at most one
 * sun shape and its parameter, the spectrum list.
 */
export function readSun(doc: Document, raw: unknown): Diagnostic[] {
  const { map, diagnostics } = asMap(doc, raw, 'sun', 'sun');
  if (!map) return diagnostics;
  const out = readParams(doc, map, SUN_KEYS, 'sun').diagnostics;
  const spectrum = getValue(map, 'spectrum');
  if (spectrum !== undefined) out.push(...readSpectrumList(doc, spectrum, 'sun spectrum'));
  const shapes = keysOf(map).filter(isSunShape);
  if (shapes.length > 1) {
    const d: Diagnostic = {
      severity: 'error',
      message: `sun: at most one sun shape, found ${shapes.map((s) => `\`${s}\``).join(', ')}`,
      spec: 'sun',
    };
    const range = nodeRange(map);
    if (range) d.range = range;
    out.push(d);
  }
  for (const shape of shapes) {
    const m = asMap(doc, getValue(map, shape), `sun ${shape}`, 'sun');
    out.push(...m.diagnostics);
    if (m.map) out.push(...readParams(doc, m.map, SUN_SHAPES[shape], `sun ${shape}`).diagnostics);
  }
  return out;
}
