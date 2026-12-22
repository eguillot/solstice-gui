import { parseDecimal } from './fields';
import { inBounds, type ParamSpec } from './params';

/**
 * Stepping a numeric field (keys, wheel, touch buttons). The steps are the
 * tool's own, sized for each quantity; the bounds are the spec's.
 */
export interface Steps {
  normal: number;
  coarse: number;
  fine: number;
}

const tens = (normal: number): Steps => ({ normal, coarse: normal * 10, fine: normal / 10 });

/** The steps of a numeric parameter, undefined for any other type. */
export function stepsOf(spec: ParamSpec): Steps | undefined {
  if (!['real', 'int', 'real2', 'real3'].includes(spec.type)) return undefined;
  if (spec.steps) return spec.steps;
  if (spec.type === 'int') return { normal: 1, coarse: 10, fine: 1 };
  if (spec.unit === 'length') return tens(1);
  // A ratio in [0, 1].
  if (spec.min && spec.max && spec.max.value - spec.min.value <= 1) return tens(0.01);
  return tens(0.1);
}

/** Digits after the decimal point of a plain decimal, its exponent applied. */
function decimals(text: string): number {
  const [mantissa = '', exponent = '0'] = text.trim().toLowerCase().split('e');
  return Math.max(0, (mantissa.split('.')[1] ?? '').length - Number(exponent));
}

/**
 * `text` moved by `by`, without binary noise (0.1 + 0.2 is 0.3), and kept
 * within the bounds of `spec`. Undefined when there is nothing to write: not
 * a number, already at a bound, or a step that would reach an excluded one.
 */
export function stepText(spec: ParamSpec, text: string, by: number): string | undefined {
  const from = parseDecimal(text);
  if (from === undefined) return undefined;
  const digits = Math.min(100, Math.max(decimals(text), decimals(String(by))));
  let to = Number((from + by).toFixed(digits));
  if (spec.min && !spec.min.open) to = Math.max(to, spec.min.value);
  if (spec.max && !spec.max.open) to = Math.min(to, spec.max.value);
  if (to === from || !inBounds(spec, to)) return undefined;
  // `-0` would be written "0" anyway.
  return String(to === 0 ? 0 : to);
}
