/**
 * Text patches: the only way the YAML source changes (ADR 0002, ADR 0007).
 * Offsets are UTF-16 code units into the text the patch applies to, like the
 * `range`s of the `yaml` library. CodeMirror positions differ in a CRLF file
 * (`paneText` in `src/ui/yamlSync.ts`).
 */
export interface Patch {
  /** Start of the replaced span. */
  readonly start: number;
  /** End (exclusive) of the replaced span; `start` for a pure insertion. */
  readonly end: number;
  /** Replacement text; `''` for a pure deletion. */
  readonly insert: string;
}

function check(text: string, p: Patch): void {
  if (!(Number.isInteger(p.start) && Number.isInteger(p.end))) {
    throw new RangeError(`patch offsets must be integers: [${p.start}, ${p.end})`);
  }
  if (p.start < 0 || p.end < p.start || p.end > text.length) {
    throw new RangeError(`patch [${p.start}, ${p.end}) outside a text of ${text.length}`);
  }
}

/** Apply one patch. Throws a RangeError on offsets outside `text`. */
export function applyPatch(text: string, p: Patch): string {
  check(text, p);
  return text.slice(0, p.start) + p.insert + text.slice(p.end);
}

/** Apply patches in order, each to the text produced by the previous one. */
export function applyPatches(text: string, patches: readonly Patch[]): string {
  return patches.reduce(applyPatch, text);
}

/** The patch that undoes `p`, given the text `p` was applied to. */
export function invertPatch(text: string, p: Patch): Patch {
  check(text, p);
  return { start: p.start, end: p.start + p.insert.length, insert: text.slice(p.start, p.end) };
}

/**
 * The patches undoing a sequence applied to `text`, in the order to apply
 * them (last patch undone first).
 */
export function invertPatches(text: string, patches: readonly Patch[]): Patch[] {
  const inverse: Patch[] = [];
  let current = text;
  for (const p of patches) {
    inverse.unshift(invertPatch(current, p));
    current = applyPatch(current, p);
  }
  return inverse;
}

/**
 * The smallest single patch turning `a` into `b` (common prefix and suffix
 * kept), or `null` when they are equal. Used when the whole text comes from
 * outside: a host's editor, a reload.
 */
export function diffPatch(a: string, b: string): Patch | null {
  if (a === b) return null;
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  // Never split a surrogate pair: back off to its first half.
  if (start > 0 && isHighSurrogate(a.charCodeAt(start - 1))) start--;
  let suffix = 0;
  while (
    suffix < max - start &&
    a.charCodeAt(a.length - 1 - suffix) === b.charCodeAt(b.length - 1 - suffix)
  ) {
    suffix++;
  }
  if (suffix > 0 && isLowSurrogate(a.charCodeAt(a.length - suffix))) suffix--;
  return { start, end: a.length - suffix, insert: b.slice(start, b.length - suffix) };
}

const isHighSurrogate = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLowSurrogate = (c: number) => c >= 0xdc00 && c <= 0xdfff;

/**
 * Where offset `pos` of the text before `p` lands after it. A position
 * inside the replaced span moves to its end (`assoc = 1`) or start (`-1`).
 */
export function mapOffset(pos: number, p: Patch, assoc: 1 | -1 = 1): number {
  if (pos < p.start) return pos;
  if (pos > p.end || (pos === p.end && p.end > p.start)) {
    return pos + p.insert.length - (p.end - p.start);
  }
  // Inside the span, or at a pure insertion point.
  return assoc < 0 ? p.start : p.start + p.insert.length;
}
