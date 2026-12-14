import { scalarText } from './nodes';

/**
 * Numbers as Solstice reads them (spec: solstice-format.md#yaml-dialect, Q13).
 * libyaml has no types: `solparser` takes the scalar's text and converts it
 * with rsys `cstr_to_double` (C `strtod`) or `cstr_to_long` (`strtol`, base
 * 10), then allows only spaces or tabs after the number. The `yaml` library's
 * own YAML 1.1 typing differs (`017` → 15, `1:30` → 90, `1_000` → 1000,
 * `0x10.8` → a string), so the viewer never uses it for parameters.
 */

/** `isspace` in the C locale: what `strtod` and `strtol` skip first. */
const LEADING = /^[ \t\n\v\f\r]*/;
/** What `cstr_to_*` accept after the number. */
const TRAILING = /^[ \t]*$/;

const DECIMAL = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;
const HEX = /^([-+]?)0[xX]([0-9a-fA-F]*)(?:\.([0-9a-fA-F]*))?(?:[pP]([-+]?\d+))?/;
const SPECIAL = /^([-+]?)(?:(inf(?:inity)?)|nan(?:\([0-9A-Za-z_]*\))?)/i;

/** Value of a C99 hexadecimal float `0x<int>.<frac>p<exp>` (exact to double rounding). */
function hexValue(int: string, frac: string, exp: string | undefined): number {
  let v = 0;
  for (const d of int + frac) v = v * 16 + parseInt(d, 16);
  return v * 2 ** ((exp ? Number(exp) : 0) - 4 * frac.length);
}

/**
 * `cstr_to_double(text)`: the number `strtod` reads at the start of `text`,
 * when nothing but spaces or tabs follows. May be ±Infinity (`inf`, or an
 * overflow: rsys does not check `ERANGE` for reals) or NaN.
 */
export function parseReal(text: string): number | undefined {
  const s = text.replace(LEADING, '');
  let value: number;
  let rest: string;
  const special = SPECIAL.exec(s);
  const hex = HEX.exec(s);
  if (special) {
    value = special[2] ? (special[1] === '-' ? -Infinity : Infinity) : NaN;
    rest = s.slice(special[0].length);
  } else if (hex && ((hex[2] ?? '') !== '' || (hex[3] ?? '') !== '')) {
    // `0x` needs a hex digit; else strtod reads `0` and stops at `x`.
    // `p` needs digits; the regex only takes it with them.
    const v = hexValue(hex[2] ?? '', hex[3] ?? '', hex[4]);
    value = hex[1] === '-' ? -v : v;
    rest = s.slice(hex[0].length);
  } else {
    const m = DECIMAL.exec(s);
    if (!m) return undefined;
    value = Number(m[0]);
    rest = s.slice(m[0].length);
  }
  return TRAILING.test(rest) ? value : undefined;
}

/** Range of a C `long` on the LP64 platforms Solstice targets. */
const LONG_MAX = 2n ** 63n - 1n;
const LONG_MIN = -(2n ** 63n);

/**
 * `cstr_to_long(text)`: the integer `strtol(text, &end, 10)` reads, when
 * nothing but spaces or tabs follows and it fits a `long` (`ERANGE` is an
 * error). `017` is 17; `1.0`, `1e3` and `0x10` are not integers.
 */
export function parseInteger(text: string): number | undefined {
  const s = text.replace(LEADING, '');
  const m = /^[-+]?\d+/.exec(s);
  if (!m || !TRAILING.test(s.slice(m[0].length))) return undefined;
  const big = BigInt(m[0]);
  if (big > LONG_MAX || big < LONG_MIN) return undefined;
  return Number(big);
}

/** A scalar node read as a Solstice real (undefined for non-scalars and non-numbers). */
export function realOf(node: unknown): number | undefined {
  const t = scalarText(node);
  return t === undefined ? undefined : parseReal(t);
}

/** A scalar node read as a Solstice integer. */
export function integerOf(node: unknown): number | undefined {
  const t = scalarText(node);
  return t === undefined ? undefined : parseInteger(t);
}
