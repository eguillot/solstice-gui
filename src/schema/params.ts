import { isMap, isScalar, isSeq, type Document, type YAMLMap } from 'yaml';
import { deref, getValue, keysOf, nodeRange, scalarText } from '../yaml/nodes';
import { integerOf, realOf } from '../yaml/numbers';
import type { Diagnostic } from '../yaml/types';

/**
 * Declarative parameter definitions: one source for validation, defaults and
 * (from M3) generated forms. Every definition cites the spec.
 */
/** `external`: a structured value (e.g. a clip list) validated by a dedicated reader; readParams only checks presence. */
/** `spectrum`: a `<spectrum-data-list>` only (the sun's `spectrum`), bounded like its data. */
export type ParamType =
  'real' | 'int' | 'real2' | 'real3' | 'string' | 'enum' | 'spectrum' | 'external';

export interface Bound {
  value: number;
  /** Open bound: the value itself is excluded. */
  open?: boolean;
}

export interface ParamSpec {
  type: ParamType;
  required?: boolean;
  /** Message when a required key is missing, if not the usual one. */
  missingText?: string;
  /** A vector that must not be null (a pivot's `direction`, spec: #pivots). */
  nonZero?: true;
  /** Applies to every component of real2/real3. */
  min?: Bound;
  max?: Bound;
  default?: number | string | readonly number[];
  /** Form placeholder for a default that is not a constant (e.g. `slices / 2`, `auto`). */
  defaultText?: string;
  /** `enum`: the accepted words, as written in the file. */
  values?: readonly string[];
  /**
   * A real that may instead be a spectrum data list (`<mtl-data>`, spec:
   * solstice-format.md#material). A list is left to its own reader.
   */
  spectrum?: true;
  /**
   * `string`: a name read with `parse_identifier_string` (no `.`, space or
   * tab), minus the reserved words (spec: solstice-format.md#entity).
   */
  identifier?: { reserved?: readonly string[] };
  /**
   * Unit shown next to the value, only where the spec gives one. `length`:
   * free in Solstice, so the form says "scene unit (usually m)" once.
   * spec: solstice-format.md#units
   */
  unit?: 'W/m²' | '°' | 'length';
  /** `string`: the path of a file with this extension, which the form can pick. */
  file?: 'stl' | 'ppm';
  /** What the parameter is, in a line or two, from the manual page ([MAN5]) and the spec. */
  help?: string;
  /** Steps of its field, when the ones of its type and unit do not fit (`steps.ts`). */
  steps?: { normal: number; coarse: number; fine: number };
  /** Anchor in docs/solstice-format.md. */
  spec: string;
}

export type ParamSchema = Readonly<Record<string, ParamSpec>>;
export type ParamValue = number | string | number[];
export type ParamValues = Record<string, ParamValue>;

export interface ReadResult {
  values: ParamValues;
  diagnostics: Diagnostic[];
}

const missingMessage = (key: string, p: ParamSpec): string =>
  p.missingText ?? `missing required parameter \`${key}\``;

export function interval(p: ParamSpec): string {
  const lo = p.min ? `${p.min.open ? ']' : '['}${p.min.value}` : '(-INF';
  const hi = p.max ? `${p.max.value}${p.max.open ? '[' : ']'}` : 'INF)';
  return `${lo}, ${hi}`;
}

export function inBounds(p: ParamSpec, v: number): boolean {
  if (p.min && (p.min.open ? v <= p.min.value : v < p.min.value)) return false;
  if (p.max && (p.max.open ? v >= p.max.value : v > p.max.value)) return false;
  return true;
}

/**
 * Read and validate the parameters of `map` against `schema`.
 * Unknown keys, missing required keys, wrong types and out-of-bound values are
 * errors (Solstice rejects them: spec: solstice-format.md#yaml-dialect).
 * Defaults are filled in for absent optional keys. `partial`: `schema` holds
 * only some of the keys, so the others are not reported.
 */
export function readParams(
  doc: Document,
  map: YAMLMap,
  schema: ParamSchema,
  context: string,
  { partial = false }: { partial?: boolean } = {},
): ReadResult {
  const values: ParamValues = {};
  const diagnostics: Diagnostic[] = [];
  const err = (message: string, node: unknown, spec: string) => {
    const d: Diagnostic = { severity: 'error', message: `${context}: ${message}`, spec };
    const range = nodeRange(node);
    if (range) d.range = range;
    diagnostics.push(d);
  };

  for (const key of keysOf(map)) {
    if (!partial && !(key in schema))
      err(`unknown parameter \`${key}\``, map, Object.values(schema)[0]?.spec ?? '');
  }

  for (const [key, p] of Object.entries(schema)) {
    const raw = getValue(map, key);
    if (raw === undefined) {
      if (p.required) err(missingMessage(key, p), map, p.spec);
      else if (p.default !== undefined) {
        values[key] = Array.isArray(p.default)
          ? [...(p.default as number[])]
          : (p.default as number | string);
      }
      continue;
    }
    const { node } = deref(doc, raw);
    const where = node ?? raw;

    if (p.type === 'external') continue;
    if (p.type === 'spectrum') {
      diagnostics.push(...readSpectrumList(doc, raw, `${context}: \`${key}\``, p.min, p.max));
      continue;
    }

    if (p.type === 'enum') {
      const text = scalarText(node);
      if (text !== undefined && p.values?.includes(text)) values[key] = text;
      else err(`\`${key}\` must be one of ${(p.values ?? []).join(', ')}`, where, p.spec);
      continue;
    }

    // `<mtl-data>` written as a spectrum list: its data take this parameter's bounds.
    if (p.spectrum && (isSeq(node) || isMap(node))) {
      diagnostics.push(...readSpectrumList(doc, raw, `${context}: \`${key}\``, p.min, p.max));
      continue;
    }

    if (p.type === 'string') {
      // Any non-empty scalar, as `parse_string`: libyaml has no types (`name: 2025`).
      const text = scalarText(node);
      if (text) values[key] = text;
      else err(`\`${key}\` must be a non-empty string`, where, p.spec);
      continue;
    }

    // Numbers are read from the scalar text as Solstice does (strtod/strtol, Q13).
    const check = (v: number | undefined, what: string, at: unknown): number | undefined => {
      if (v === undefined) {
        const real = realOf(at);
        err(
          p.type === 'int' && real !== undefined && Number.isFinite(real)
            ? `${what} must be an integer`
            : `${what} must be a number`,
          at,
          p.spec,
        );
        return undefined;
      }
      if (!Number.isFinite(v)) {
        // Q14: `parse_real` only checks its bounds, all finite: Solstice rejects
        // inf there but accepts nan silently. The tool rejects both on purpose:
        // a NaN parameter can only produce garbage downstream.
        const written = scalarText(at) ?? String(v);
        err(
          Number.isNaN(v)
            ? `${what} = ${written} is not a number (Solstice accepts it silently)`
            : `${what} = ${written} is not finite`,
          at,
          p.spec,
        );
        return undefined;
      }
      return v;
    };
    const read = (n: unknown) => (p.type === 'int' ? integerOf(n) : realOf(n));

    if (p.type === 'real' || p.type === 'int') {
      const v = check(isScalar(node) ? read(node) : undefined, `\`${key}\``, where);
      if (v === undefined) continue;
      if (!inBounds(p, v)) err(`\`${key}\` = ${v} is out of ${interval(p)}`, where, p.spec);
      else values[key] = v;
      continue;
    }

    const n = p.type === 'real2' ? 2 : 3;
    const items = isSeq(node) ? node.items.map((it) => deref(doc, it).node) : undefined;
    if (!items || items.length !== n || !items.every((it) => isScalar(it))) {
      err(`\`${key}\` must be a list of ${n} numbers`, where, p.spec);
      continue;
    }
    const nums: number[] = [];
    for (const [c, it] of items.entries()) {
      const v = check(read(it), `\`${key}\`[${c}]`, it);
      if (v === undefined) break;
      nums.push(v);
    }
    if (nums.length !== n) continue;
    if (!nums.every((v) => inBounds(p, v))) {
      err(`\`${key}\` components must be in ${interval(p)}`, where, p.spec);
    } else if (p.nonZero && nums.every((v) => v === 0)) {
      err(`\`${key}\` must not be [${nums.map(() => 0).join(', ')}]`, where, p.spec);
    } else values[key] = nums;
  }
  return { values, diagnostics };
}

/**
 * What the diagnostics say about one key of `map` (aliases resolved), without
 * their context: the message a form shows on the key's field.
 */
export function paramError(
  doc: Document,
  map: YAMLMap,
  key: string,
  spec: ParamSpec,
): string | undefined {
  const { diagnostics } = readParams(doc, map, { [key]: spec }, '', { partial: true });
  return diagnostics.find((d) => d.severity === 'error')?.message.replace(/^: /, '');
}

/** One `<spectrum-data-list>` item; `data` takes the bounds of its use. */
function itemSchema(min?: Bound, max?: Bound): ParamSchema {
  return {
    // D14: ]0, INF) in the parser (`nextafter(0, DBL_MAX)`), [0, INF) in the man page.
    wavelength: { type: 'real', required: true, min: { value: 0, open: true }, spec: 'spectrum' },
    data: {
      type: 'real',
      required: true,
      ...(min ? { min } : { min: { value: 0 } }),
      ...(max ? { max } : {}),
      spec: 'spectrum',
    },
  };
}

/**
 * Validate a `<spectrum-data-list>`: a list of `{wavelength, data}`, both
 * in [0, INF), `data` further bounded by its use (a reflectivity is in
 * [0, 1]). Any order: the parser sorts the list by wavelength, and rejects a
 * wavelength given twice (spec: #spectrum).
 */
export function readSpectrumList(
  doc: Document,
  raw: unknown,
  context: string,
  min?: Bound,
  max?: Bound,
): Diagnostic[] {
  const { node } = deref(doc, raw);
  if (!isSeq(node)) {
    const d: Diagnostic = {
      severity: 'error',
      message: `${context}: expected a list of {wavelength, data}`,
      spec: 'spectrum',
    };
    const range = nodeRange(node ?? raw);
    if (range) d.range = range;
    return [d];
  }
  if (node.items.length === 0) {
    // The parser accepts `[]`, but ssol_spectrum_setup rejects 0 wavelengths (Q16, resolved).
    const d: Diagnostic = {
      severity: 'error',
      message: `${context}: an empty spectrum (Solstice rejects 0 wavelengths)`,
      spec: 'spectrum',
    };
    const range = nodeRange(node);
    if (range) d.range = range;
    return [d];
  }
  const schema = itemSchema(min, max);
  const out: Diagnostic[] = [];
  const seen = new Map<number, number>();
  node.items.forEach((item, i) => {
    const m = asMap(doc, item, `${context}[${i}]`, 'spectrum');
    out.push(...m.diagnostics);
    if (!m.map) return;
    const r = readParams(doc, m.map, schema, `${context}[${i}]`);
    out.push(...r.diagnostics);
    const w = r.values.wavelength;
    if (typeof w !== 'number') return;
    const first = seen.get(w);
    if (first === undefined) seen.set(w, i);
    else {
      const d: Diagnostic = {
        severity: 'error',
        message: `${context}[${i}]: duplicated wavelength ${w} (also at [${first}])`,
        spec: 'spectrum',
      };
      const range = nodeRange(getValue(m.map, 'wavelength'));
      if (range) d.range = range;
      out.push(d);
    }
  });
  return out;
}

/** Narrow an unknown node to a mapping (after alias resolution), or report. */
export function asMap(
  doc: Document,
  raw: unknown,
  context: string,
  spec: string,
): { map?: YAMLMap; diagnostics: Diagnostic[] } {
  const { node } = deref(doc, raw);
  if (isMap(node)) return { map: node, diagnostics: [] };
  const d: Diagnostic = { severity: 'error', message: `${context}: expected a mapping`, spec };
  const range = nodeRange(node ?? raw);
  if (range) d.range = range;
  return { diagnostics: [d] };
}
