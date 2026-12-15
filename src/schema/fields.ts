import { parse } from 'yaml';
import { inBounds, interval, type ParamSpec } from './params';

/**
 * Validation of what a user types in a form field, before it becomes YAML
 * text. Same rules as `readParams` (spec: solstice-format.md#yaml-dialect),
 * plus one of the tool's own: only plain decimal numbers are accepted.
 *
 * libyaml hands Solstice the scalar's text, read with `strtod` (reals) or
 * `strtol` base 10 (integers), only blanks allowed after (Q13; the viewer
 * reads files the same way, `yaml/numbers.ts`). A YAML 1.1 reader such as
 * the `yaml` library reads `017` as octal 15, `1:30` as sexagesimal 90 or
 * `1_000` as 1000. The forms write only text that both read alike, a subset
 * of what Solstice accepts, so that other YAML tools agree on the file.
 */
const DECIMAL = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

/** Number written by `text`, if it is a plain decimal both readers agree on. */
export function parseDecimal(text: string): number | undefined {
  const t = text.trim();
  if (!DECIMAL.test(t)) return undefined;
  const yaml: unknown = parse(t, { version: '1.1' });
  const n = Number(t);
  return typeof yaml === 'number' && yaml === n && Number.isFinite(n) ? n : undefined;
}

/** Components of a field: 1 for real/int/string, 2 or 3 for vectors. */
export function arity(spec: ParamSpec): number {
  return spec.type === 'real2' ? 2 : spec.type === 'real3' ? 3 : 1;
}

/**
 * Check one component typed in a field of `spec`.
 * Returns the error message, or undefined when the text is valid.
 */
export function checkComponent(spec: ParamSpec, text: string): string | undefined {
  if (spec.type === 'external' || spec.type === 'spectrum') return 'edited elsewhere';
  if (spec.type === 'enum') {
    return spec.values?.includes(text.trim())
      ? undefined
      : `must be one of ${(spec.values ?? []).join(', ')}`;
  }
  if (spec.type === 'string') {
    const t = text.trim();
    if (!t) return 'must be a non-empty string';
    // A plain scalar: no YAML indicator that would change its meaning or break the line.
    if (/^[-?:,[\]{}#&*!|>'"%@`]|[:#]\s|[\r\n]|:$/.test(t)) {
      return 'contains YAML syntax: edit it in the YAML tab';
    }
    if (spec.identifier) {
      const bad = identifierError(t);
      if (bad) return bad.replace(/ in the name .*$/, '');
      if (spec.identifier.reserved?.includes(t)) return `\`${t}\` is reserved`;
    }
    return undefined;
  }
  if (text.trim() === '') return 'a value is required';
  const v = parseDecimal(text);
  if (v === undefined) return 'must be a decimal number (e.g. 1.5, -2, 3e-4)';
  // `strtol` stops at `.` or `e`, then rejects the rest (Q13).
  if (spec.type === 'int' && !/^[-+]?\d+$/.test(text.trim())) return 'must be an integer';
  if (!inBounds(spec, v)) return `must be in ${interval(spec)}`;
  return undefined;
}

/** Errors of every component (undefined entries are valid). */
export function checkField(spec: ParamSpec, texts: readonly string[]): (string | undefined)[] {
  return texts.map((t) => checkComponent(spec, t));
}

/** Characters an identifier must not contain (`parse_identifier_string`). */
export function identifierError(name: string): string | undefined {
  if (name.includes('.')) return `invalid character \`.\` in the name \`${name}\``;
  if (/[ \t]/.test(name)) return `invalid space or tabulation in the name \`${name}\``;
  return undefined;
}
