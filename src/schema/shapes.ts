import type { Document, YAMLMap } from 'yaml';
import { readParams, type ParamSchema, type ReadResult } from './params';

const POSITIVE = { value: 0, open: true } as const;

/** spec: solstice-format.md#cuboid */
export const CUBOID: ParamSchema = {
  size: { type: 'real3', required: true, min: POSITIVE, spec: 'cuboid' },
};

/** spec: solstice-format.md#cylinder */
export const CYLINDER: ParamSchema = {
  height: { type: 'real', required: true, min: POSITIVE, spec: 'cylinder' },
  radius: { type: 'real', required: true, min: POSITIVE, spec: 'cylinder' },
  slices: { type: 'int', min: { value: 4 }, max: { value: 4096 }, default: 16, spec: 'cylinder' },
  stacks: { type: 'int', min: { value: 1 }, max: { value: 4096 }, default: 1, spec: 'cylinder' },
};

/** spec: solstice-format.md#sphere — `stacks` defaults to `slices / 2` (see readShapeParams). */
export const SPHERE: ParamSchema = {
  radius: { type: 'real', required: true, min: POSITIVE, spec: 'sphere' },
  slices: { type: 'int', min: { value: 4 }, max: { value: 4096 }, default: 16, spec: 'sphere' },
  stacks: { type: 'int', min: { value: 2 }, max: { value: 4096 }, spec: 'sphere' },
};

/** spec: solstice-format.md#stl */
export const STL: ParamSchema = {
  path: { type: 'string', required: true, spec: 'stl' },
};

/** Shapes rendered so far (M1). Quadrics arrive in M2. */
export const SHAPE_SCHEMAS = {
  cuboid: CUBOID,
  cylinder: CYLINDER,
  sphere: SPHERE,
  stl: STL,
} as const;
export type SupportedShape = keyof typeof SHAPE_SCHEMAS;

export function isSupportedShape(key: string): key is SupportedShape {
  return key in SHAPE_SCHEMAS;
}

export function readShapeParams(doc: Document, shape: SupportedShape, map: YAMLMap): ReadResult {
  const result = readParams(doc, map, SHAPE_SCHEMAS[shape], shape);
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
