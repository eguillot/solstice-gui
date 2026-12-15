import {
  isAlias,
  isMap,
  isScalar,
  isSeq,
  type Alias,
  type Document,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { deref, getValue, nodeRange, scalarText } from '../yaml/nodes';
import { insertPair } from './params';
import type { Patch } from './patch';
import { checkNoAnchor } from './structure';

/**
 * Polyclip lists ↔ text patches (spec: solstice-format.md#clip). The list
 * at `path` under the form base (`[shape, 'clip']`) gains, loses and
 * reorders polyclips; a `vertices` contour is a table of `[x, y]` rows.
 * Nothing is invented: a new polyclip is `{operation: AND}` or `{operation:
 * SUB}`, its contour then chosen and filled in, and reported until it is.
 * Aliases follow the M3 policy: reported unless `shared` (the Document) is
 * given, then the anchored text changes.
 */

type AliasState = { kind: 'alias'; alias: string; node: Alias; parent: YAMLMap | YAMLSeq };

export type PolyclipItem =
  | { kind: 'map'; map: YAMLMap; contour?: 'circle' | 'vertices' }
  | AliasState
  /** Not a mapping: left to the YAML tab. */
  | { kind: 'invalid' };

export type ClipListState =
  | { kind: 'list'; node: YAMLSeq; items: PolyclipItem[] }
  /** No `clip` key (or an empty value): only `hemisphere` may have none. */
  | { kind: 'absent' }
  | { kind: 'invalid' }
  | AliasState;

interface Located {
  map: YAMLMap;
  key: string;
  value: unknown;
}

function locate(
  base: YAMLMap,
  path: readonly string[],
  shared?: Document,
): Located | AliasState | { kind: 'absent' | 'invalid' } {
  let map = base;
  for (const [i, key] of path.entries()) {
    let value = getValue(map, key);
    if (isAlias(value)) {
      if (!shared) return { kind: 'alias', alias: value.source, node: value, parent: map };
      value = deref(shared, value).node;
    }
    if (i === path.length - 1) return { map, key, value };
    if (value === undefined) return { kind: 'absent' };
    if (!isMap(value)) return { kind: 'invalid' };
    map = value;
  }
  return { kind: 'invalid' };
}

function contourOf(map: YAMLMap): 'circle' | 'vertices' | undefined {
  const keys = map.items.map((p) => scalarText(p.key));
  const circle = keys.includes('circle');
  const vertices = keys.includes('vertices');
  // Both is an error already reported: no contour to edit here.
  if (circle === vertices) return undefined;
  return circle ? 'circle' : 'vertices';
}

/** The polyclip list at `path` under `base`. */
export function readClipList(
  base: YAMLMap,
  path: readonly string[],
  shared?: Document,
): ClipListState {
  const at = locate(base, path, shared);
  if ('kind' in at) return at;
  const { value } = at;
  if (value === undefined || (isScalar(value) && value.value === null)) return { kind: 'absent' };
  if (!isSeq(value)) return { kind: 'invalid' };
  const items = value.items.map((item): PolyclipItem => {
    let it: unknown = item;
    if (isAlias(item)) {
      if (!shared) return { kind: 'alias', alias: item.source, node: item, parent: value };
      it = deref(shared, item).node;
    }
    if (!isMap(it)) return { kind: 'invalid' };
    const contour = contourOf(it);
    return contour ? { kind: 'map', map: it, contour } : { kind: 'map', map: it };
  });
  return { kind: 'list', node: value, items };
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

function lineStart(text: string, at: number): number {
  return text.lastIndexOf('\n', at - 1) + 1;
}

function lineEnd(text: string, at: number): number {
  const nl = text.indexOf('\n', at);
  return nl < 0 ? text.length : nl + 1;
}

/** Source span of a node without the blanks and line breaks its range runs over. */
function trimmed(text: string, node: unknown): [number, number] {
  const range = nodeRange(node);
  if (!range) throw new Error('node without a source range');
  let end = range[1];
  while (end > range[0] && /\s/.test(text[end - 1] ?? '')) end--;
  return [range[0], end];
}

function listAt(text: string, base: YAMLMap, path: readonly string[], shared?: Document) {
  const state = readClipList(base, path, shared);
  if (state.kind === 'alias') throw new Error(`shared through *${state.alias}`);
  if (state.kind !== 'list') throw new Error('not a polyclip list here');
  const range = trimmed(text, state.node);
  return { ...state, range };
}

/**
 * Patches appending the polyclip `{operation: <op>}` to the list at `path`,
 * in its style; a missing list is added as `clip: [{…}]`.
 */
export function addPolyclip(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  operation: 'AND' | 'SUB',
  shared?: Document,
): Patch[] {
  const item = `{operation: ${operation}}`;
  const state = readClipList(base, path, shared);
  if (state.kind === 'alias') throw new Error(`shared through *${state.alias}`);
  if (state.kind === 'invalid') throw new Error('not a polyclip list here');
  if (state.kind === 'absent') {
    const at = locate(base, path, shared);
    if ('kind' in at) throw new Error('no shape mapping here');
    const raw = getValue(at.map, at.key);
    if (raw === undefined) return [insertPair(text, at.map, at.key, `[${item}]`)];
    // `clip:` with no value.
    const range = nodeRange(raw);
    if (!range) throw new Error('node without a source range');
    const pad = text[range[0] - 1] === ':' ? ' ' : '';
    return [{ start: range[0], end: range[1], insert: `${pad}[${item}]` }];
  }
  const { node } = state;
  const [start, end] = trimmed(text, node);
  const last = node.items[node.items.length - 1];
  if (node.flow || last === undefined) {
    if (last === undefined) return [{ start, end, insert: `[${item}]` }];
    const lastEnd = trimmed(text, last)[1];
    return [{ start: lastEnd, end: lastEnd, insert: `, ${item}` }];
  }
  // Block list: a new `- ` line at the column of the first item's dash.
  const first = trimmed(text, node.items[0])[0];
  const dash = text.lastIndexOf('-', first);
  const indent = ' '.repeat(dash - lineStart(text, dash));
  return [{ start: end, end, insert: `${eolOf(text)}${indent}- ${item}` }];
}

/**
 * Patches removing polyclip `index`. Refused for the only one (the list
 * would be empty: remove the `clip` key instead, where it is optional) and
 * for a polyclip that declares an anchor (its aliases would dangle).
 */
export function removePolyclip(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  index: number,
  shared?: Document,
): Patch[] {
  const { node } = listAt(text, base, path, shared);
  const items = node.items;
  const item = items[index];
  if (item === undefined) return [];
  if (items.length === 1) throw new Error('the only polyclip');
  checkNoAnchor(item, `polyclip ${index + 1}`);
  const [start, end] = trimmed(text, item);
  if (node.flow) {
    const next = items[index + 1];
    if (next !== undefined) return [{ start, end: trimmed(text, next)[0], insert: '' }];
    const prev = items[index - 1];
    return [{ start: trimmed(text, prev)[1], end, insert: '' }];
  }
  // Block list: the item's lines, from its dash, trailing comment included.
  const dash = text.lastIndexOf('-', start);
  return [{ start: lineStart(text, dash), end: lineEnd(text, end), insert: '' }];
}

/**
 * Patches swapping polyclips `index` and `index + delta` (±1): the order
 * matters, each polyclip clipping what the previous ones left. Refused when
 * either declares an anchor, since an alias must follow its anchor.
 */
export function movePolyclip(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  index: number,
  delta: -1 | 1,
  shared?: Document,
): Patch[] {
  const { node } = listAt(text, base, path, shared);
  const a = node.items[index];
  const b = node.items[index + delta];
  if (a === undefined || b === undefined) return [];
  checkNoAnchor(a, `polyclip ${index + 1}`);
  checkNoAnchor(b, `polyclip ${index + delta + 1}`);
  const [first, second] = delta > 0 ? [a, b] : [b, a];
  // In a block list, an item's trailing comment (`- {…}  # note`) moves with it.
  const span = (item: unknown): [number, number] => {
    const [start, end] = trimmed(text, item);
    if (node.flow) return [start, end];
    const rest = /^[ \t]*#[^\r\n]*/.exec(text.slice(end));
    return [start, end + (rest?.[0].length ?? 0)];
  };
  const r1 = span(first);
  const r2 = span(second);
  // The later span first: each patch applies to the text the previous one left.
  return [
    { start: r2[0], end: r2[1], insert: text.slice(...r1) },
    { start: r1[0], end: r1[1], insert: text.slice(...r2) },
  ];
}

/** One vertex as written: the source text of `x` and `y`. */
export type VertexRow = [string, string];

export type VerticesState =
  | { kind: 'list'; rows: VertexRow[]; node: YAMLSeq }
  /** A list the table cannot show as is (an alias or not two scalars in a row). */
  | { kind: 'complex'; why: string }
  | { kind: 'absent' }
  | { kind: 'invalid' }
  | AliasState;

/** The `vertices` of polyclip `map`, as rows. */
export function readVertices(map: YAMLMap, shared?: Document): VerticesState {
  let value = getValue(map, 'vertices');
  if (value === undefined) return { kind: 'absent' };
  if (isAlias(value)) {
    if (!shared) return { kind: 'alias', alias: value.source, node: value, parent: map };
    value = deref(shared, value).node;
  }
  if (!isSeq(value)) return { kind: 'invalid' };
  const rows: VertexRow[] = [];
  for (const item of value.items) {
    if (isAlias(item))
      return { kind: 'complex', why: `a vertex is shared through *${item.source}` };
    if (!isSeq(item) || item.items.length !== 2)
      return { kind: 'complex', why: 'a vertex is not [x, y]' };
    const [x, y] = item.items;
    if (!isScalar(x) || !isScalar(y)) return { kind: 'complex', why: 'a coordinate is an alias' };
    rows.push([scalarText(x) ?? '', scalarText(y) ?? '']);
  }
  return { kind: 'list', rows, node: value };
}

const vertexText = (r: VertexRow) => `[${r[0].trim()}, ${r[1].trim()}]`;

/**
 * Patches writing `rows` as the `vertices` of polyclip `map`, in the list's
 * style (a flow list stays flow, a block list stays block); an anchor on
 * the list stays, so that its aliases read the new rows. One patch.
 */
export function writeVertices(
  text: string,
  map: YAMLMap,
  rows: readonly VertexRow[],
  shared?: Document,
): Patch[] {
  const state = readVertices(map, shared);
  if (state.kind === 'alias') throw new Error(`shared through *${state.alias}`);
  const flow = `[${rows.map(vertexText).join(', ')}]`;
  if (state.kind === 'absent') return [insertPair(text, map, 'vertices', flow)];
  const raw = shared ? deref(shared, getValue(map, 'vertices')).node : getValue(map, 'vertices');
  const [start, end] = trimmed(text, raw);
  if (!isSeq(raw) || raw.flow || rows.length === 0) return [{ start, end, insert: flow }];
  const indent = ' '.repeat(start - lineStart(text, start));
  const eol = eolOf(text);
  const insert = rows.map((r, i) => `${i === 0 ? '' : eol + indent}- ${vertexText(r)}`).join('');
  return [{ start, end, insert }];
}

/** Patches setting coordinate `c` (0 = x, 1 = y) of vertex `row`: only that scalar changes. */
export function setVertex(
  text: string,
  map: YAMLMap,
  row: number,
  c: 0 | 1,
  value: string,
  shared?: Document,
): Patch[] {
  const state = readVertices(map, shared);
  if (state.kind !== 'list') throw new Error('not a vertex list');
  const item = state.node.items[row];
  const scalar = isSeq(item) ? item.items[c] : undefined;
  const range = nodeRange(scalar);
  if (!range) throw new Error(`no coordinate at row ${row + 1}`);
  const next = value.trim();
  if (text.slice(range[0], range[1]) === next) return [];
  return [{ start: range[0], end: range[1], insert: next }];
}
