import {
  isAlias,
  isMap,
  isNode,
  isPair,
  isScalar,
  visit,
  type Alias,
  type Document,
  type Pair,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { deref, getValue, nodeRange } from '../yaml/nodes';
import { insertPair } from './params';
import type { Patch } from './patch';

/**
 * Structural form edits (M3): removing an optional key, so that Solstice
 * applies its default, and switching the kind of a node (sun shape, material
 * descriptor). Text patches, like every edit (ADR 0002): the rest of the file
 * is untouched. Nothing is invented: a new kind gets an empty value, its
 * required parameters are then reported until filled in.
 */

export type MapState =
  | { kind: 'map'; map: YAMLMap }
  | { kind: 'absent' }
  /** Not a mapping where one is expected: left to the YAML tab. */
  | { kind: 'invalid' }
  | { kind: 'alias'; alias: string; node: Alias; parent: YAMLMap | YAMLSeq };

/** The mapping at `path` under `base`; aliases followed only with `shared`. */
export function readMap(base: YAMLMap, path: readonly string[], shared?: Document): MapState {
  let map = base;
  for (const key of path) {
    let raw = getValue(map, key);
    if (raw === undefined) return { kind: 'absent' };
    if (isAlias(raw)) {
      if (!shared) return { kind: 'alias', alias: raw.source, node: raw, parent: map };
      raw = deref(shared, raw).node;
    }
    if (!isMap(raw)) return { kind: 'invalid' };
    map = raw;
  }
  return { kind: 'map', map };
}

function mapAt(base: YAMLMap, path: readonly string[], shared?: Document): YAMLMap | undefined {
  const s = readMap(base, path, shared);
  if (s.kind === 'alias') throw new Error(`shared through *${s.alias}`);
  return s.kind === 'map' ? s.map : undefined;
}

function pairOf(map: YAMLMap, key: string): Pair | undefined {
  return map.items.find((p) => isPair(p) && isScalar(p.key) && p.key.value === key);
}

/**
 * Refuse to drop (or copy) text that declares an anchor: its aliases would
 * dangle (or it would be defined twice).
 */
export function checkNoAnchor(value: unknown, key: string): void {
  if (!isNode(value)) return;
  let found: string | undefined;
  visit(value, (_, node) => {
    if (isNode(node) && !isAlias(node) && node.anchor) {
      found = node.anchor;
      return visit.BREAK;
    }
    return undefined;
  });
  if (found) throw new Error(`\`${key}\` declares the anchor &${found}`);
}

/** Source span of a pair, from its key to the end of its value (no trailing space). */
export function pairSpan(text: string, pair: Pair): [number, number] {
  const k = nodeRange(pair.key);
  if (!k) throw new Error('pair without a source range');
  let end = Math.max(k[1], nodeRange(pair.value)?.[1] ?? k[1]);
  // A block collection's range runs to the start of the next line.
  const column = k[0] - lineStart(text, k[0]);
  for (;;) {
    while (end > k[1] && /\s/.test(text[end - 1] ?? '')) end--;
    // A comment below it, no deeper than its key, is about what follows (review #76).
    const line = lineStart(text, end);
    const comment = line > k[1] ? /^( *)#/.exec(text.slice(line, end)) : null;
    if (!comment || (comment[1]?.length ?? 0) > column) return [k[0], end];
    end = line;
  }
}

function lineStart(text: string, at: number): number {
  return text.lastIndexOf('\n', at - 1) + 1;
}

/** End of the line holding `at`, after its line break (trailing comment included). */
function lineEnd(text: string, at: number): number {
  if (at > 0 && text[at - 1] === '\n') return at;
  const nl = text.indexOf('\n', at);
  return nl < 0 ? text.length : nl + 1;
}

/** Patch removing `pair` from `map`; a mapping left empty becomes `{}`. */
export function removePair(text: string, map: YAMLMap, pair: Pair): Patch {
  const pairs = map.items.filter(isPair);
  const i = pairs.indexOf(pair);
  const [start, end] = pairSpan(text, pair);
  if (pairs.length === 1) {
    const whole = map.flow ? nodeRange(map) : undefined;
    return whole ? { start: whole[0], end: whole[1], insert: '{}' } : { start, end, insert: '{}' };
  }
  const next = pairs[i + 1];
  if (map.flow) {
    if (next) return { start, end: pairSpan(text, next)[0], insert: '' };
    const prev = pairs[i - 1];
    return { start: prev ? pairSpan(text, prev)[1] : start, end, insert: '' };
  }
  // Block mapping: whole lines, unless the key shares its line (`- key: …`).
  const ls = lineStart(text, start);
  const own = text.slice(ls, start).trim() === '';
  if (!own && next) return { start, end: pairSpan(text, next)[0], insert: '' };
  return { start: ls, end: lineEnd(text, end), insert: '' };
}

/**
 * Patches removing the key at `path` under `base`, so that its default
 * applies. Empty when the key is absent. Throws when it is reached through
 * an alias without `shared`, or when its value declares an anchor.
 */
export function removeKey(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  shared?: Document,
): Patch[] {
  const key = path[path.length - 1];
  if (key === undefined) return [];
  const map = mapAt(base, path.slice(0, -1), shared);
  const pair = map && pairOf(map, key);
  if (!map || !pair) return [];
  checkNoAnchor(pair.value, key);
  return [removePair(text, map, pair)];
}

export interface KindSwitch {
  /** Path from the form base to the mapping that holds the kind key. */
  path: readonly string[];
  /** Current kind key, absent for an optional kind not set. */
  from?: string;
  /** New kind key; undefined removes the kind (only when it is optional). */
  to?: string;
  /** Keys of the old value kept under the new kind (same meaning in both). */
  carry: readonly string[];
  /** Value of a new kind with nothing carried: `{}`, or `""` for `virtual`. */
  empty: string;
}

/**
 * Patches switching the kind key of the mapping at `s.path`, e.g.
 * `mirror: {…}` → `matte: {…}`. Carried pairs keep their source text and the
 * value keeps its style (block or flow); the others are dropped.
 */
export function switchKind(text: string, base: YAMLMap, s: KindSwitch, shared?: Document): Patch[] {
  if (s.from === s.to) return [];
  const map = mapAt(base, s.path, shared);
  if (!map) {
    // A missing mapping (e.g. a pivot's required `target`): added with the new kind.
    const key = s.path[s.path.length - 1];
    const parent = key === undefined ? undefined : mapAt(base, s.path.slice(0, -1), shared);
    if (!parent || key === undefined || s.to === undefined || pairOf(parent, key))
      throw new Error('nothing to switch here');
    return [insertPair(text, parent, key, `{${s.to}: ${s.empty}}`)];
  }
  const old = s.from === undefined ? undefined : pairOf(map, s.from);
  if (s.to === undefined) {
    if (!old || s.from === undefined) return [];
    checkNoAnchor(old.value, s.from);
    return [removePair(text, map, old)];
  }
  if (!old) return [insertPair(text, map, s.to, s.empty)];
  // The whole old value, carried pairs included, on purpose: a carried pair
  // keeps its text, but the switch is refused rather than reason about which
  // aliases its anchor serves (review #34).
  checkNoAnchor(old.value, s.from ?? '');
  const value = old.value;
  const carried = isMap(value)
    ? value.items.filter(
        (p): p is Pair => isPair(p) && isScalar(p.key) && s.carry.includes(String(p.key.value)),
      )
    : [];
  const [start, valueEnd] = pairSpan(text, old);
  // A block value's last line goes whole: its trailing comment is carried or dropped with it.
  let end = valueEnd;
  if (isMap(value) && !value.flow) {
    end = lineEnd(text, valueEnd);
    while (end > valueEnd && /[\r\n]/.test(text[end - 1] ?? '')) end--;
  }
  let insert = `${s.to}: ${s.empty}`;
  if (isMap(value) && carried.length > 0) {
    if (value.flow) {
      const parts = carried.map((p) => text.slice(...pairSpan(text, p)));
      insert = `${s.to}: { ${parts.join(', ')} }`;
    } else {
      // Block pairs: whole lines, with their trailing comment.
      const parts = carried.map((p) => {
        const [a, b] = pairSpan(text, p);
        return text.slice(a, lineEnd(text, b)).replace(/\r?\n$/, '');
      });
      const first = pairSpan(text, carried[0] as Pair)[0];
      const indent = ' '.repeat(first - lineStart(text, first));
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      insert = `${s.to}:${parts.map((p) => `${eol}${indent}${p}`).join('')}`;
    }
  }
  return [{ start, end, insert }];
}

/** How a material is written (spec: solstice-format.md#material). */
export type Sides =
  | { kind: 'single' }
  /** `front` and `back`; `same` when both descriptors read alike. */
  | { kind: 'double'; same: boolean; present: ('front' | 'back')[] }
  /** Neither: left to the YAML tab. */
  | { kind: 'other' };

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

/**
 * Source of a pair in a block mapping: from its key to the end of its last
 * line, trailing comment included; in a flow mapping, the pair alone.
 */
function pairSource(text: string, map: YAMLMap, pair: Pair): [number, number] {
  const [start, end] = pairSpan(text, pair);
  if (map.flow) return [start, end];
  let e = lineEnd(text, end);
  while (e > end && /[\r\n]/.test(text[e - 1] ?? '')) e--;
  return [start, e];
}

/** `source` with its lines after the first moved by `delta` columns. */
function reindent(source: string, delta: number): string {
  if (delta === 0) return source;
  return source.replace(/(\r?\n)([ ]*)(?=[^\r\n])/g, (_, eol: string, sp: string) =>
    delta > 0
      ? `${eol}${sp}${' '.repeat(delta)}`
      : `${eol}${sp.slice(Math.min(-delta, sp.length))}`,
  );
}

function column(text: string, at: number): number {
  return at - lineStart(text, at);
}

/** The descriptor pair of a side (`front: {mirror: …}`), or why not. */
function sideDescriptor(map: YAMLMap, side: string): { inner: YAMLMap; pair: Pair } {
  const pair = pairOf(map, side);
  if (!pair) throw new Error(`no \`${side}\` here`);
  if (isAlias(pair.value)) throw new Error(`\`${side}\` is shared through *${pair.value.source}`);
  const inner = pair.value;
  const pairs = isMap(inner) ? inner.items.filter(isPair) : [];
  if (!isMap(inner) || pairs.length !== 1 || !pairs[0])
    throw new Error(`\`${side}\` is not a single descriptor`);
  return { inner, pair: pairs[0] };
}

/** JSON replacer writing mappings with sorted keys, so that key order does not count. */
function sortedKeys(_: string, value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const entries = Object.entries(value as Record<string, unknown>);
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** Whether the material at `path` is single- or double-sided. */
export function readSides(base: YAMLMap, path: readonly string[], shared?: Document): Sides {
  const s = readMap(base, path, shared);
  if (s.kind !== 'map') return { kind: 'other' };
  const keys = s.map.items.filter(isPair).map((p) => (isScalar(p.key) ? String(p.key.value) : ''));
  const present = (['front', 'back'] as const).filter((k) => keys.includes(k));
  if (present.length === 0) return keys.length === 1 ? { kind: 'single' } : { kind: 'other' };
  // Another key next to the sides is an error already: left to the YAML tab (review #50).
  if (keys.some((k) => k !== 'front' && k !== 'back')) return { kind: 'other' };
  // Compared as data, key order aside, for the choice offered only: nothing is written from it.
  const data = present.map((side) => {
    const value = getValue(s.map, side);
    return isMap(value) ? JSON.stringify(value.toJSON(), sortedKeys) : undefined;
  });
  const same = present.length === 2 && data[0] !== undefined && data[0] === data[1];
  return { kind: 'double', same, present: [...present] };
}

/**
 * Patches making the single-sided material at `path` double-sided: its
 * descriptor is written as both `front` and `back`, so its meaning does not
 * change (a single descriptor applies to both sides). Refused when the
 * descriptor declares an anchor: a copy would define it twice.
 */
export function toDoubleSided(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  shared?: Document,
): Patch[] {
  const map = mapAt(base, path, shared);
  const pairs = map?.items.filter(isPair) ?? [];
  const pair = pairs[0];
  if (!map || pairs.length !== 1 || !pair) throw new Error('not a single descriptor');
  const key = isScalar(pair.key) ? String(pair.key.value) : '';
  if (key === 'front' || key === 'back') return [];
  checkNoAnchor(pair.value, key);
  const [start, end] = pairSource(text, map, pair);
  const source = text.slice(start, end);
  if (map.flow) {
    return [{ start, end, insert: `front: {${source}}, back: {${source}}` }];
  }
  const col = column(text, start);
  const eol = eolOf(text);
  const pad = (n: number) => ' '.repeat(n);
  const side = `${eol}${pad(col + 2)}${reindent(source, 2)}`;
  return [{ start, end, insert: `front:${side}${eol}${pad(col)}back:${side}` }];
}

/**
 * Patches making the double-sided material at `path` single-sided with the
 * descriptor of `keep`; the other side goes. Refused when a pair that
 * goes declares an anchor, or when the kept side is an alias or carries one
 * on its own mapping. A comment on the kept side's key line (`front: # …`)
 * goes with that line; Undo restores it.
 */
export function toSingleSided(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  keep: 'front' | 'back',
  shared?: Document,
): Patch[] {
  const map = mapAt(base, path, shared);
  if (!map) throw new Error('not a mapping');
  const { inner, pair } = sideDescriptor(map, keep);
  if (inner.anchor) throw new Error(`\`${keep}\` declares the anchor &${inner.anchor}`);
  const pairs = map.items.filter(isPair);
  // Every pair but the kept side goes: the other side, and any stray key (review #50).
  for (const p of pairs) {
    const key = isScalar(p.key) ? String(p.key.value) : '';
    if (key !== keep) checkNoAnchor(p.value, key);
  }
  const first = pairs[0];
  const last = pairs[pairs.length - 1];
  if (!first || !last) return [];
  const [descStart, descEnd] = pairSource(text, inner, pair);
  const source = text.slice(descStart, descEnd);
  const start = pairSpan(text, first)[0];
  const end = pairSource(text, map, last)[1];
  if (map.flow) return [{ start, end, insert: source }];
  // Block: the descriptor takes the sides' column; a flow side is one line.
  const insert = inner.flow
    ? source
    : reindent(source, column(text, start) - column(text, descStart));
  return [{ start, end, insert }];
}
