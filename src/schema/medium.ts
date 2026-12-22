import type { Document } from 'yaml';
import { deref } from '../yaml/nodes';
import type { Diagnostic } from '../yaml/types';
import { asMap, readParams, type ParamSchema } from './params';

export { readSpectrumList } from './params';

/**
 * Data lists, media and the atmosphere: the values `<mtl-data>` stands for
 * (spec: solstice-format.md#spectrum, #medium, #atmosphere).
 */

/** spec: solstice-format.md#medium — both required (grammar). */
export const MEDIUM: ParamSchema = {
  refractive_index: {
    help: 'Refractive index of the medium (vacuum: 1); may vary with wavelength.',
    type: 'real',
    required: true,
    min: { value: 0, open: true },
    spectrum: true,
    spec: 'medium',
  },
  extinction: {
    help: 'Extinction coefficient of the medium (vacuum: 0); may vary with wavelength.',
    type: 'real',
    required: true,
    min: { value: 0 },
    spectrum: true,
    spec: 'medium',
  },
};

/** spec: solstice-format.md#atmosphere — `[0, 1]` as the parser enforces (D6, Q4). */
export const ATMOSPHERE: ParamSchema = {
  extinction: {
    help: 'Extinction coefficient of the air, applied after the first reflector only: the sun includes the effects before it. May vary with wavelength.',
    type: 'real',
    required: true,
    min: { value: 0 },
    max: { value: 1 },
    spectrum: true,
    spec: 'atmosphere',
  },
};

/** Validate a medium descriptor once (`seen`: media shared through aliases). */
export function readMedium(
  doc: Document,
  raw: unknown,
  context: string,
  seen: Set<unknown>,
): Diagnostic[] {
  const { node, alias } = deref(doc, raw);
  if (node !== undefined && seen.has(node)) return [];
  if (node !== undefined) seen.add(node);
  const ctx = alias ? `medium *${alias}` : context;
  const { map, diagnostics } = asMap(doc, raw, ctx, 'medium');
  if (!map) return diagnostics;
  return readParams(doc, map, MEDIUM, ctx).diagnostics;
}

/** Validate the atmosphere item. */
export function readAtmosphere(doc: Document, raw: unknown): Diagnostic[] {
  const { map, diagnostics } = asMap(doc, raw, 'atmosphere', 'atmosphere');
  if (!map) return diagnostics;
  return readParams(doc, map, ATMOSPHERE, 'atmosphere').diagnostics;
}
