import type { ParamSchema } from './params';

/**
 * Scalar parameters of the material descriptors (spec:
 * solstice-format.md#material). Structured ones are edited elsewhere:
 * `normal_map`, the media of `dielectric` and `thin_dielectric`, and any
 * `<mtl-data>` written as a spectrum list (`spectrum: true`).
 */
const UNIT = { min: { value: 0 }, max: { value: 1 } } as const;

const MIRROR: ParamSchema = {
  reflectivity: { type: 'real', required: true, ...UNIT, spectrum: true, spec: 'material' },
  // Required by the parser, although [MAN5] lists it as optional.
  slope_error: { type: 'real', required: true, ...UNIT, spectrum: true, spec: 'material' },
  microfacet: {
    type: 'enum',
    values: ['BECKMANN', 'PILLBOX'],
    default: 'BECKMANN',
    spec: 'material',
  },
};

const MATTE: ParamSchema = {
  reflectivity: { type: 'real', required: true, ...UNIT, spectrum: true, spec: 'material' },
};

const THIN_DIELECTRIC: ParamSchema = {
  // Required: `CHECK_PARAM(THICKNESS, "thickness")` in the parser.
  thickness: { type: 'real', required: true, min: { value: 0 }, spec: 'material' },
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
