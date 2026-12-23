import type { Document, YAMLMap } from 'yaml';
import {
  andBounds,
  andRadius,
  CLIP_RANGE,
  TOOL_CLIP_RANGE,
  type Polyclip,
} from '../geometry/clip/polyclip';
import { getValue, nodeRange } from '../yaml/nodes';
import { readClips } from './clip';
import { asMap, readParams, type ParamSchema, type ReadResult } from './params';

const POSITIVE = { value: 0, open: true } as const;

/** spec: solstice-format.md#cuboid */
export const CUBOID: ParamSchema = {
  size: {
    help: 'Dimensions along the X, Y and Z axes; the cuboid is centred at the origin.',
    type: 'real3',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'cuboid',
  },
};

/** spec: solstice-format.md#cylinder */
export const CYLINDER: ParamSchema = {
  height: {
    help: 'Height along the Z axis; the cylinder is centred at the origin.',
    type: 'real',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'cylinder',
  },
  radius: {
    help: 'Radius of the cylinder, capped at both ends.',
    type: 'real',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'cylinder',
  },
  slices: {
    help: 'Number of divisions around the Z axis.',
    type: 'int',
    min: { value: 4 },
    max: { value: 4096 },
    default: 16,
    spec: 'cylinder',
  },
  stacks: {
    help: 'Number of divisions along the Z axis.',
    type: 'int',
    min: { value: 1 },
    max: { value: 4096 },
    default: 1,
    spec: 'cylinder',
  },
};

/** spec: solstice-format.md#sphere — `stacks` defaults to `slices / 2` (see readShapeParams). */
export const SPHERE: ParamSchema = {
  radius: {
    help: 'Radius of the sphere, centred at the origin.',
    type: 'real',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'sphere',
  },
  slices: {
    help: 'Number of divisions around the Z axis.',
    type: 'int',
    min: { value: 4 },
    max: { value: 4096 },
    default: 16,
    spec: 'sphere',
  },
  stacks: {
    help: 'Number of divisions along the Z axis.',
    type: 'int',
    min: { value: 2 },
    max: { value: 4096 },
    defaultText: 'slices / 2',
    spec: 'sphere',
  },
};

/** spec: solstice-format.md#stl */
export const STL: ParamSchema = {
  path: {
    help: 'Path to an ASCII STL file, relative to the folder Solstice runs from. A triangle shows its front when its vertices turn clockwise.',
    type: 'string',
    file: 'stl',
    required: true,
    spec: 'stl',
  },
};

const QUADRIC_SLICES = {
  help: 'Fineness of the mesh standing for the surface; the exact position and normal come from its equation. By default, Solstice computes it.',
  type: 'int',
  min: { value: 4 },
  max: { value: 4096 },
  defaultText: 'auto',
} as const;
const CLIP = { type: 'external', required: true, spec: 'clip' } as const;

/** spec: solstice-format.md#plane */
export const PLANE: ParamSchema = {
  clip: CLIP,
  slices: {
    help: 'Fineness of the mesh of the clipped plane.',
    type: 'int',
    min: { value: 1 },
    max: { value: 4096 },
    default: 1,
    spec: 'plane',
  },
};

/** spec: solstice-format.md#parabol — `slices` unset = automatic (see quadric mesher). */
export const PARABOL: ParamSchema = {
  focal: {
    help: 'Focal length: the focal point is at (0, 0, focal).',
    type: 'real',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'parabol',
  },
  clip: CLIP,
  slices: { ...QUADRIC_SLICES, spec: 'parabol' },
};

/** spec: solstice-format.md#parabolic-cylinder */
export const PARABOLIC_CYLINDER: ParamSchema = {
  focal: {
    help: 'Focal length: the focal line is parallel to X, at z = focal.',
    type: 'real',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'parabolic-cylinder',
  },
  clip: CLIP,
  slices: { ...QUADRIC_SLICES, spec: 'parabolic-cylinder' },
};

/** spec: solstice-format.md#hyperbol */
export const HYPERBOL: ParamSchema = {
  focals: { type: 'external', required: true, spec: 'hyperbol' },
  clip: CLIP,
  slices: { ...QUADRIC_SLICES, spec: 'hyperbol' },
};

/** spec: solstice-format.md#hemisphere — `clip` optional, `slices` unset = automatic. */
export const HEMISPHERE: ParamSchema = {
  radius: {
    help: 'Radius of the hemisphere, whose lowest point is at the origin.',
    type: 'real',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'hemisphere',
  },
  clip: { type: 'external', spec: 'clip' },
  slices: { ...QUADRIC_SLICES, spec: 'hemisphere' },
};

/** spec: solstice-format.md#hyperbol — `focals` mapping. */
export const FOCALS: ParamSchema = {
  real: {
    help: 'Distance from the origin to the real focal point. Usually larger than image: swapping the two gives the same surface.',
    type: 'real',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'hyperbol',
  },
  image: {
    help: 'Distance from the origin to the image focal point, at (0, 0, image) when image is smaller than real.',
    type: 'real',
    unit: 'length',
    required: true,
    min: POSITIVE,
    spec: 'hyperbol',
  },
};

/** Shapes the tool validates and draws. */
export const SHAPE_SCHEMAS = {
  cuboid: CUBOID,
  cylinder: CYLINDER,
  sphere: SPHERE,
  stl: STL,
  plane: PLANE,
  parabol: PARABOL,
  'parabolic-cylinder': PARABOLIC_CYLINDER,
  hyperbol: HYPERBOL,
  hemisphere: HEMISPHERE,
} as const;

export const QUADRICS = [
  'plane',
  'parabol',
  'parabolic-cylinder',
  'hyperbol',
  'hemisphere',
] as const;
export type QuadricShape = (typeof QUADRICS)[number];
export const isQuadric = (s: string): s is QuadricShape =>
  (QUADRICS as readonly string[]).includes(s);

export interface ShapeReadResult extends ReadResult {
  /** Polyclips of a quadric, in declaration order. */
  clips?: Polyclip[];
  /** Valid for Solstice but beyond what the tool can draw (a warning says why). */
  notDrawable?: true;
}
export type SupportedShape = keyof typeof SHAPE_SCHEMAS;

export function isSupportedShape(key: string): key is SupportedShape {
  return key in SHAPE_SCHEMAS;
}

export function readShapeParams(
  doc: Document,
  shape: SupportedShape,
  map: YAMLMap,
): ShapeReadResult {
  const result: ShapeReadResult = readParams(doc, map, SHAPE_SCHEMAS[shape], shape);
  if (isQuadric(shape)) readQuadric(doc, shape, map, result);
  if (
    shape === 'sphere' &&
    result.values.stacks === undefined &&
    typeof result.values.slices === 'number'
  ) {
    // Integer division, like solparser_geometry.c (`nslices / 2`, 8 when slices is unset).
    result.values.stacks = Math.floor(result.values.slices / 2);
  }
  return result;
}

/** Structured parts of a quadric: `clip` list and hyperbol `focals`. */
function readQuadric(doc: Document, shape: QuadricShape, map: YAMLMap, result: ShapeReadResult) {
  const rawFocals = getValue(map, 'focals');
  if (shape === 'hyperbol' && rawFocals !== undefined) {
    const f = asMap(doc, rawFocals, 'hyperbol focals', 'hyperbol');
    result.diagnostics.push(...f.diagnostics);
    if (f.map) {
      const r = readParams(doc, f.map, FOCALS, 'hyperbol focals');
      result.diagnostics.push(...r.diagnostics);
      const { real, image } = r.values;
      if (typeof real === 'number' && typeof image === 'number')
        result.values.focals = [real, image];
    }
  }
  const rawClip = getValue(map, 'clip');
  if (rawClip === undefined) return;
  const c = readClips(doc, rawClip, shape);
  result.diagnostics.push(...c.diagnostics);
  if (c.diagnostics.some((d) => d.severity === 'error')) return;
  result.clips = c.clips;
  const report = (severity: 'error' | 'warning', message: string) => {
    const d = { severity, message: `${shape}: ${message}`, spec: 'clip' };
    const range = nodeRange(rawClip);
    result.diagnostics.push(range ? { ...d, range } : d);
  };
  if (shape === 'hemisphere') {
    // spec: solstice-format.md#hemisphere — disc of radius min(R, max |AND vertex|);
    // the solver needs it > 0 (`build_triangulated_disk`).
    if (!(andRadius(c.clips) > 0)) {
      report('error', 'the AND contours give a null disc radius: Solstice cannot mesh it');
    }
  } else {
    // spec: solstice-format.md#quadrics-common-rules — sheet over the AND bounds,
    // whose smaller side must exceed 1e-6 (`build_triangulated_plane`).
    const bounds = andBounds(c.clips);
    if (!bounds) {
      report(
        'error',
        'infinite or null punched surface: the clip list needs an AND contour with a non-empty area',
      );
    } else if (
      Math.min(bounds.upper[0] - bounds.lower[0], bounds.upper[1] - bounds.lower[1]) <=
      MIN_BOUNDS_SIZE
    ) {
      report('error', 'the AND contours are too thin (≤ 1e-6 across): Solstice cannot mesh them');
    }
  }
  // spec: solstice-format.md#clip — Star-CliPpeR range; the tool's is smaller (D12).
  // A loop, not Math.max(...coords): 16 × 4096 vertices overflow the call stack.
  let extent = 0;
  for (const p of c.clips) {
    for (const [x, y] of p.contour) extent = Math.max(extent, Math.abs(x), Math.abs(y));
  }
  if (extent > CLIP_RANGE) report('error', 'clip coordinates must stay within ±2^40');
  else if (extent > TOOL_CLIP_RANGE) {
    report('warning', 'not drawn: clip coordinates beyond ±2^33, the tool limit (D12)');
    result.notDrawable = true;
  }
}

/** Smallest AND-bounds side the solver meshes: `eq_eps(size_min, 0, 1e-6)` fails. */
export const MIN_BOUNDS_SIZE = 1e-6;
