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

/** Refuse to drop text that declares an anchor: its aliases would dangle. */
function checkNoAnchor(value: unknown, key: string): void {
  if (!isNode(value)) return;
  let found: string | undefined;
  visit(value, (_, node) => {
    if (isNode(node) && !isAlias(node) && node.anchor) {
      found = node.anchor;
      return visit.BREAK;
    }
    return undefined;
  });
  if (found) throw new Error(`\`${key}\` declares the anchor &${found}, used elsewhere`);
}

/** Source span of a pair, from its key to the end of its value (no trailing space). */
function span(text: string, pair: Pair): [number, number] {
  const k = nodeRange(pair.key);
  if (!k) throw new Error('pair without a source range');
  let end = Math.max(k[1], nodeRange(pair.value)?.[1] ?? k[1]);
  // A block collection's range runs to the start of the next line.
  while (end > k[1] && /\s/.test(text[end - 1] ?? '')) end--;
  return [k[0], end];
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
function removePair(text: string, map: YAMLMap, pair: Pair): Patch {
  const pairs = map.items.filter(isPair);
  const i = pairs.indexOf(pair);
  const [start, end] = span(text, pair);
  if (pairs.length === 1) {
    const whole = map.flow ? nodeRange(map) : undefined;
    return whole ? { start: whole[0], end: whole[1], insert: '{}' } : { start, end, insert: '{}' };
  }
  const next = pairs[i + 1];
  if (map.flow) {
    if (next) return { start, end: span(text, next)[0], insert: '' };
    const prev = pairs[i - 1];
    return { start: prev ? span(text, prev)[1] : start, end, insert: '' };
  }
  // Block mapping: whole lines, unless the key shares its line (`- key: …`).
  const ls = lineStart(text, start);
  const own = text.slice(ls, start).trim() === '';
  if (!own && next) return { start, end: span(text, next)[0], insert: '' };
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
  if (!map) throw new Error('nothing to switch here');
  const old = s.from === undefined ? undefined : pairOf(map, s.from);
  if (s.to === undefined) {
    if (!old || s.from === undefined) return [];
    checkNoAnchor(old.value, s.from);
    return [removePair(text, map, old)];
  }
  if (!old) return [insertPair(text, map, s.to, s.empty)];
  checkNoAnchor(old.value, s.from ?? '');
  const value = old.value;
  const carried = isMap(value)
    ? value.items.filter(
        (p): p is Pair => isPair(p) && isScalar(p.key) && s.carry.includes(String(p.key.value)),
      )
    : [];
  const [start, valueEnd] = span(text, old);
  // A block value's last line goes whole: its trailing comment is carried or dropped with it.
  let end = valueEnd;
  if (isMap(value) && !value.flow) {
    end = lineEnd(text, valueEnd);
    while (end > valueEnd && /[\r\n]/.test(text[end - 1] ?? '')) end--;
  }
  let insert = `${s.to}: ${s.empty}`;
  if (isMap(value) && carried.length > 0) {
    if (value.flow) {
      const parts = carried.map((p) => text.slice(...span(text, p)));
      insert = `${s.to}: { ${parts.join(', ')} }`;
    } else {
      // Block pairs: whole lines, with their trailing comment.
      const parts = carried.map((p) => {
        const [a, b] = span(text, p);
        return text.slice(a, lineEnd(text, b)).replace(/\r?\n$/, '');
      });
      const first = span(text, carried[0] as Pair)[0];
      const indent = ' '.repeat(first - lineStart(text, first));
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      insert = `${s.to}:${parts.map((p) => `${eol}${indent}${p}`).join('')}`;
    }
  }
  return [{ start, end, insert }];
}
