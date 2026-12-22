import type { Document } from 'yaml';
import { getValue, keysOf, nodeRange } from '../yaml/nodes';
import type { Diagnostic } from '../yaml/types';
import { asMap, readParams, type ParamSchema } from './params';

const POSITIVE = { value: 0, open: true } as const;

/** spec: solstice-format.md#sun — `dni` in ]0, INF), W/m². */
export const SUN: ParamSchema = {
  dni: {
    help: 'Direct normal irradiance: received at ground level on a plane perpendicular to the main sun direction. The solstice command can override it.',
    steps: { normal: 10, coarse: 100, fine: 1 },
    type: 'real',
    unit: 'W/m²',
    required: true,
    min: POSITIVE,
    spec: 'sun',
  },
  // Default: the SMARTS spectrum (spec: #sun); data in [0, INF).
  spectrum: {
    help: 'Distribution of the dni over the wavelengths; Solstice normalizes it. By default, a SMARTS spectrum between 0.28 and 4 µm.',
    type: 'spectrum',
    defaultText: 'SMARTS 0.28–4 µm',
    spec: 'sun',
  },
};

/** spec: solstice-format.md#sun — at most one sun shape; none = point source. */
export const SUN_SHAPES = {
  pillbox: {
    half_angle: {
      help: "Half-angle of the sun's disk, whose intensity is uniform. Typical value: 0.2664.",
      steps: { normal: 0.01, coarse: 0.1, fine: 0.001 },
      type: 'real',
      unit: '°',
      required: true,
      min: POSITIVE,
      max: { value: 90 },
      spec: 'sun',
    },
  },
  // D13: the parser bounds it to ]0, 90] (the man page says ]0, INF)).
  gaussian: {
    std_dev: {
      help: 'Standard deviation of the Gaussian distribution of the incoming directions. Typical values: around 0.2.',
      steps: { normal: 0.01, coarse: 0.1, fine: 0.001 },
      type: 'real',
      unit: '°',
      required: true,
      min: POSITIVE,
      max: { value: 90 },
      spec: 'sun',
    },
  },
  buie: {
    csr: {
      help: "Circumsolar ratio: circumsolar irradiance over the sum of the circumsolar and sun's disk irradiance.",
      type: 'real',
      required: true,
      min: { value: 1e-6 },
      max: { value: 0.849 },
      spec: 'sun',
    },
  },
} as const satisfies Record<string, ParamSchema>;

export type SunShape = keyof typeof SUN_SHAPES;
export const isSunShape = (k: string): k is SunShape => k in SUN_SHAPES;

/** Every key of the sun mapping: `dni`, the spectrum list and the shapes. */
const SUN_KEYS: ParamSchema = {
  ...SUN,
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
