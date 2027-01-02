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
  let out = text;
  for (let from = 0; from < patches.length;) {
    const run = runAt(patches, from);
    out = joined(out, run);
    from += run.length;
  }
  return out;
}

/** The longest run from `from` whose patches go up the text, or down it, without touching each other. */
function runAt(patches: readonly Patch[], from: number): readonly Patch[] {
  const up = (a: Patch, b: Patch) => b.end < a.start;
  const down = (a: Patch, b: Patch) => b.start > a.start + a.insert.length;
  const follows = [up, down].find((f) => {
    const [a, b] = [patches[from], patches[from + 1]];
    return a && b && f(a, b);
  });
  let to = from + 1;
  for (; follows; to++) {
    const [a, b] = [patches[to - 1], patches[to]];
    if (!a || !b || !follows(a, b)) break;
  }
  return patches.slice(from, to);
}

/** `text` with a run applied at once: copying it for each patch is slow when a whole field changes. */
function joined(text: string, run: readonly Patch[]): string {
  const [first, second] = run;
  if (!first) return text;
  if (!second) return applyPatch(text, first);
  const rising = second.start > first.start;
  const parts: string[] = [];
  let at = 0;
  let shift = 0; // of the patches before, when they are already applied
  for (const p of rising ? run : [...run].reverse()) {
    const [start, end] = [p.start - shift, p.end - shift];
    check(text, { ...p, start, end });
    parts.push(text.slice(at, start), p.insert);
    at = end;
    if (rising) shift += p.insert.length - (end - start);
  }
  return parts.join('') + text.slice(at);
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
  for (let from = 0; from < patches.length;) {
    const run = runAt(patches, from);
    const [first, second] = run;
    let shift = 0;
    for (const p of run) {
      const [start, end] = [p.start - shift, p.end - shift];
      inverse.push({
        ...invertPatch(current, { ...p, start, end }),
        start: p.start,
        end: p.start + p.insert.length,
      });
      if (first && second && second.start > first.start) shift += p.insert.length - (end - start);
    }
    current = joined(current, run);
    from += run.length;
  }
  return inverse.reverse();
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
