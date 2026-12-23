import { isMap, isScalar, type Document, type YAMLMap } from 'yaml';
import { deref, getValue, keysOf, nodeRange, scalarText, getText } from '../yaml/nodes';
import type { Diagnostic } from '../yaml/types';
import { readMedium } from './medium';
import { asMap, readParams, type ParamSchema } from './params';

/**
 * Scalar parameters of the material descriptors (spec:
 * solstice-format.md#material). Structured ones are edited elsewhere:
 * `normal_map`, the media of `dielectric` and `thin_dielectric`, and any
 * `<mtl-data>` written as a spectrum list (`spectrum: true`).
 */
const UNIT = { min: { value: 0 }, max: { value: 1 } } as const;

const MIRROR: ParamSchema = {
  reflectivity: {
    help: 'Share of the light that is reflected, in [0, 1]; may vary with wavelength.',
    type: 'real',
    required: true,
    ...UNIT,
    spectrum: true,
    spec: 'material',
  },
  // Required by the parser, although [MAN5] lists it as optional.
  slope_error: {
    help: 'Slope error S, without unit, in [0, 1]; 0 = specular; microfacet roughness √2·S (Beckmann) or S (Pillbox); may vary with wavelength.',
    steps: { normal: 0.001, coarse: 0.01, fine: 0.0001 },
    type: 'real',
    required: true,
    ...UNIT,
    spectrum: true,
    spec: 'material',
  },
  microfacet: {
    help: 'Distribution of the microfacet normals of a glossy mirror (slope_error above 0).',
    type: 'enum',
    values: ['BECKMANN', 'PILLBOX'],
    default: 'BECKMANN',
    spec: 'material',
  },
};

const MATTE: ParamSchema = {
  reflectivity: {
    help: 'Share of the light that is reflected, in [0, 1]; may vary with wavelength. A matte surface reflects the same intensity in all directions.',
    type: 'real',
    required: true,
    ...UNIT,
    spectrum: true,
    spec: 'material',
  },
};

const THIN_DIELECTRIC: ParamSchema = {
  // Required: `CHECK_PARAM(THICKNESS, "thickness")` in the parser.
  thickness: {
    help: 'Thickness of the slab of dielectric.',
    type: 'real',
    unit: 'length',
    required: true,
    min: { value: 0 },
    spec: 'material',
  },
};

/** Descriptors and their scalar parameters; `dielectric` and `virtual` have none. */
export const MATERIAL_SCHEMAS = {
  mirror: MIRROR,
  matte: MATTE,
  dielectric: {},
  thin_dielectric: THIN_DIELECTRIC,
  virtual: {},
} as const satisfies Record<string, ParamSchema>;

export type MaterialKind = keyof typeof MATERIAL_SCHEMAS;
export const isMaterialKind = (k: string): k is MaterialKind => k in MATERIAL_SCHEMAS;

/** Structured keys, checked for presence here and read by their own readers. */
const NORMAL_MAP = { type: 'external', spec: 'normal-map' } as const;

/**
 * spec: solstice-format.md#normal-map — `normal_map: {path: PATH}`, `path`
 * required and the only key (`parse_image`, [PARSER] `solparser_image.c`).
 */
export const NORMAL_MAP_PARAMS: ParamSchema = {
  path: {
    help: 'Path to a PPM image, relative to the folder Solstice runs from, whose pixels are normals in the tangent space of the surface.',
    type: 'string',
    file: 'ppm',
    required: true,
    spec: 'normal-map',
  },
};
const MEDIUM = { type: 'external', required: true, spec: 'medium' } as const;

/** Every key a descriptor accepts: the scalar ones plus the structured ones. */
const DESCRIPTOR_KEYS: Record<Exclude<MaterialKind, 'virtual'>, ParamSchema> = {
  mirror: { ...MIRROR, normal_map: NORMAL_MAP },
  matte: { ...MATTE, normal_map: NORMAL_MAP },
  dielectric: { medium_i: MEDIUM, medium_t: MEDIUM, normal_map: NORMAL_MAP },
  thin_dielectric: {
    ...THIN_DIELECTRIC,
    medium_i: MEDIUM,
    medium_t: MEDIUM,
    normal_map: NORMAL_MAP,
  },
};

/** Keys of a descriptor that take a medium (spec: solstice-format.md#medium). */
export const mediaOf = (kind: MaterialKind): string[] =>
  kind === 'virtual'
    ? []
    : Object.entries(DESCRIPTOR_KEYS[kind])
        .filter(([, p]) => p === MEDIUM)
        .map(([key]) => key);

/**
 * Keys a switch from descriptor `from` to `to` keeps (same meaning in both),
 * e.g. `reflectivity` from `mirror` to `matte`. spec: solstice-format.md#material
 */
export function carriedKeys(from: string, to: string): string[] {
  if (!isMaterialKind(from) || !isMaterialKind(to) || from === 'virtual' || to === 'virtual')
    return [];
  const target = DESCRIPTOR_KEYS[to];
  return Object.keys(DESCRIPTOR_KEYS[from]).filter((k) => k in target);
}

/**
 * The `normal_map` of each descriptor of the material `raw` that has one, as
 * its path (undefined when it is not a valid one).
 * spec: solstice-format.md#normal-map
 */
export function normalMapsOf(doc: Document, raw: unknown): (string | undefined)[] {
  const { node } = deref(doc, raw);
  if (!isMap(node)) return [];
  const keys = keysOf(node);
  const descriptors =
    keys.includes('front') || keys.includes('back')
      ? [getValue(node, 'front'), getValue(node, 'back')]
      : [node];
  return descriptors.flatMap((d) => {
    const m = deref(doc, d).node;
    const kind = isMap(m) ? keysOf(m)[0] : undefined;
    const params = isMap(m) && kind !== undefined ? deref(doc, getValue(m, kind)).node : undefined;
    const image = isMap(params) ? getValue(params, 'normal_map') : undefined;
    if (image === undefined) return [];
    const map = deref(doc, image).node;
    return [(isMap(map) && getText(doc, map, 'path')) || undefined];
  });
}

/** Value written for a new descriptor: `virtual` takes an empty scalar (Q15). */
export const emptyDescriptor = (kind: string): string => (kind === 'virtual' ? '""' : '{}');

/**
 * Validate a material value (spec: solstice-format.md#material): one
 * descriptor, or `front` and `back` descriptors, with their parameters.
 * `seen` holds the nodes already checked, so that a material or descriptor
 * shared through aliases is reported once.
 */
export function readMaterial(
  doc: Document,
  raw: unknown,
  context: string,
  seen: Set<unknown> = new Set(),
): Diagnostic[] {
  const { node, alias } = deref(doc, raw);
  if (node !== undefined && seen.has(node)) return [];
  if (node !== undefined) seen.add(node);
  const ctx = alias ? `material *${alias}` : context;
  const { map, diagnostics } = asMap(doc, raw, ctx, 'material');
  if (!map) return diagnostics;
  const keys = keysOf(map);
  if (!keys.includes('front') && !keys.includes('back')) return descriptor(doc, map, ctx, seen);
  // spec: solstice-format.md#material — `<double-sided-mtl>` is `front` and `back`, both required.
  const out: Diagnostic[] = [];
  for (const key of keys) {
    if (key !== 'front' && key !== 'back')
      out.push(error(`${ctx}: unknown parameter \`${key}\``, map));
  }
  for (const side of ['front', 'back'] as const) {
    const value = getValue(map, side);
    if (value === undefined) {
      out.push(
        error(`${ctx}: missing \`${side}\` (a double-sided material needs both sides)`, map),
      );
      continue;
    }
    const d = deref(doc, value);
    if (d.node !== undefined && seen.has(d.node)) continue;
    if (d.node !== undefined) seen.add(d.node);
    const sideCtx = d.alias ? `material *${d.alias}` : `${ctx} ${side}`;
    const m = asMap(doc, value, sideCtx, 'material');
    out.push(...m.diagnostics);
    if (m.map) out.push(...descriptor(doc, m.map, sideCtx, seen));
  }
  return out;
}

function error(message: string, node: unknown): Diagnostic {
  const d: Diagnostic = { severity: 'error', message, spec: 'material' };
  const range = nodeRange(node);
  if (range) d.range = range;
  return d;
}

/** A single-key mapping `<descriptor>: <params>`. */
function descriptor(doc: Document, map: YAMLMap, ctx: string, seen: Set<unknown>): Diagnostic[] {
  const keys = keysOf(map);
  const kind = keys[0];
  if (kind === undefined || keys.length !== 1) {
    return [
      error(
        keys.length === 0
          ? `${ctx}: missing material descriptor (${Object.keys(MATERIAL_SCHEMAS).join(', ')})`
          : `${ctx}: expected one material descriptor, found ${keys.map((k) => `\`${k}\``).join(', ')}`,
        map,
      ),
    ];
  }
  if (!isMaterialKind(kind)) return [error(`${ctx}: unknown material descriptor \`${kind}\``, map)];
  const value = getValue(map, kind);
  if (kind === 'virtual') {
    // spec: solstice-format.md#material — an empty scalar only, `virtual:` or
    // `virtual: ""` (Q15: `{}`, `~` and `null` are rejected by the parser).
    const { node } = deref(doc, value);
    if (node === null || (isScalar(node) && scalarText(node) === '')) return [];
    return [error(`${ctx}: \`virtual\` takes an empty scalar only (\`virtual: ""\`)`, node ?? map)];
  }
  const { map: params, diagnostics } = asMap(doc, value, `${ctx} ${kind}`, 'material');
  if (!params) return diagnostics;
  const out = readParams(doc, params, DESCRIPTOR_KEYS[kind], `${ctx} ${kind}`).diagnostics;
  const image = getValue(params, 'normal_map');
  const shared = deref(doc, image).node;
  if (image !== undefined && !(shared !== undefined && seen.has(shared))) {
    if (shared !== undefined) seen.add(shared);
    const where = `${ctx} ${kind} normal_map`;
    const m = asMap(doc, image, where, 'normal-map');
    out.push(...m.diagnostics);
    if (m.map) out.push(...readParams(doc, m.map, NORMAL_MAP_PARAMS, where).diagnostics);
  }
  for (const side of ['medium_i', 'medium_t']) {
    const medium = getValue(params, side);
    if (medium !== undefined) out.push(...readMedium(doc, medium, `${ctx} ${kind} ${side}`, seen));
  }
  return out;
}
