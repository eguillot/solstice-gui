import {
  isAlias,
  isMap,
  isPair,
  isScalar,
  isSeq,
  type Alias,
  type Document,
  type Pair,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import type { SpectrumRow } from '../schema/spectrumTable';
import { deref, getValue, nodeRange, scalarText } from '../yaml/nodes';
import { insertPair } from './params';
import type { Patch } from './patch';

/**
 * Spectrum lists ↔ text patches (spec: solstice-format.md#spectrum). A list
 * is written one `{wavelength: …, data: …}` item per point, numbers as typed,
 * in the local style: a block list stays block, a flow list stays flow, a
 * new list follows its mapping. Aliases follow the M3 policy: reported
 * unless `shared` (the Document) is given, then the anchored list changes.
 */

export type SpectrumState =
  | { kind: 'list'; rows: SpectrumRow[]; node: YAMLSeq }
  /** A list the table cannot show as is (aliases or extra keys inside, …). */
  | { kind: 'complex'; why: string }
  /** A single real where `<mtl-data>` may stand. */
  | { kind: 'scalar' }
  | { kind: 'absent' }
  | { kind: 'invalid' }
  | { kind: 'alias'; alias: string; node: Alias; parent: YAMLMap | YAMLSeq };

interface Located {
  map: YAMLMap;
  key: string;
  /** The value, aliases resolved (with `shared`). */
  value: unknown;
  /** The value was reached through `*alias`: its position is unknown here. */
  viaAlias: boolean;
}

function locate(
  base: YAMLMap,
  path: readonly string[],
  shared?: Document,
): Located | Extract<SpectrumState, { kind: 'alias' | 'absent' | 'invalid' }> {
  let map = base;
  for (const [i, key] of path.entries()) {
    const raw = getValue(map, key);
    const last = i === path.length - 1;
    if (raw === undefined)
      return last ? { map, key, value: undefined, viaAlias: false } : { kind: 'absent' };
    let value: unknown = raw;
    if (isAlias(raw)) {
      if (!shared) return { kind: 'alias', alias: raw.source, node: raw, parent: map };
      value = deref(shared, raw).node;
    }
    if (last) return { map, key, value, viaAlias: isAlias(raw) };
    if (!isMap(value)) return { kind: 'invalid' };
    map = value;
  }
  return { kind: 'invalid' };
}

/** What the table shows for the spectrum at `path` under `base`. */
export function readSpectrum(
  base: YAMLMap,
  path: readonly string[],
  shared?: Document,
): SpectrumState {
  const at = locate(base, path, shared);
  if ('kind' in at) return at;
  const { value } = at;
  if (value === undefined) return { kind: 'absent' };
  if (isScalar(value)) return value.value === null ? { kind: 'absent' } : { kind: 'scalar' };
  if (!isSeq(value)) return { kind: 'invalid' };
  const rows: SpectrumRow[] = [];
  for (const item of value.items) {
    if (isAlias(item)) return { kind: 'complex', why: `a point is shared through *${item.source}` };
    if (!isMap(item)) return { kind: 'invalid' };
    const keys = item.items.filter(isPair).map((p) => scalarText(p.key));
    if (keys.length !== 2 || !keys.includes('wavelength') || !keys.includes('data'))
      return { kind: 'complex', why: 'a point is not exactly {wavelength, data}' };
    const w = getValue(item, 'wavelength');
    const d = getValue(item, 'data');
    if (isAlias(w) || isAlias(d)) return { kind: 'complex', why: 'a value is an alias' };
    rows.push({ wavelength: scalarText(w) ?? '', data: scalarText(d) ?? '' });
  }
  return { kind: 'list', rows, node: value };
}

const point = (r: SpectrumRow) => `{wavelength: ${r.wavelength.trim()}, data: ${r.data.trim()}}`;
const flowList = (rows: readonly SpectrumRow[]) => `[${rows.map(point).join(', ')}]`;

function eolOf(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function lineStart(text: string, at: number): number {
  return text.lastIndexOf('\n', at - 1) + 1;
}

/** End of a node without the line breaks and blanks its range runs over. */
function trimmedEnd(text: string, start: number, end: number): number {
  let e = end;
  while (e > start && /\s/.test(text[e - 1] ?? '')) e--;
  return e;
}

function pairOf(map: YAMLMap, key: string): Pair | undefined {
  return map.items.find((p) => isPair(p) && isScalar(p.key) && p.key.value === key);
}

/** Block items at `indent`, the first one without it (it follows the patch start). */
function blockItems(rows: readonly SpectrumRow[], indent: string, eol: string): string {
  return rows.map((r, i) => `${i === 0 ? '' : eol + indent}- ${point(r)}`).join('');
}

/**
 * Patches writing `rows` as the spectrum at `path` under `base`, replacing
 * a list or a single real, or adding the key. One patch: one undo step.
 */
export function writeSpectrum(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  rows: readonly SpectrumRow[],
  shared?: Document,
): Patch[] {
  const at = locate(base, path, shared);
  if ('kind' in at) {
    if (at.kind === 'alias') throw new Error(`shared through *${at.alias}`);
    throw new Error('not a mapping here: edit it in the YAML tab');
  }
  const eol = eolOf(text);
  const { map, key, value } = at;
  const range = nodeRange(value);
  if (isSeq(value) && range) {
    const end = trimmedEnd(text, range[0], range[1]);
    const key = nodeRange(pairOf(map, at.key)?.key);
    if (value.items.length === 0 && rows.length > 0 && !map.flow && !at.viaAlias && key) {
      // `key: []`, a list never filled in: one line per point, like a new one.
      let start = range[0];
      while (/[ \t]/.test(text[start - 1] ?? '')) start--;
      const indent = ' '.repeat(key[0] - lineStart(text, key[0]) + 2);
      return [{ start, end, insert: eol + indent + blockItems(rows, indent, eol) }];
    }
    if (value.flow || rows.length === 0)
      return [{ start: range[0], end, insert: rows.length === 0 ? '[]' : flowList(rows) }];
    const indent = ' '.repeat(range[0] - lineStart(text, range[0]));
    return [{ start: range[0], end, insert: blockItems(rows, indent, eol) }];
  }
  // A single real, an empty value or no key: the list follows the mapping's style.
  const block = !map.flow && !at.viaAlias && rows.length > 0;
  const pair = pairOf(map, key);
  const keyRange = nodeRange(pair?.key);
  if (!pair || !keyRange) {
    if (!block) return [insertPair(text, map, key, rows.length === 0 ? '[]' : flowList(rows))];
    const p = insertPair(text, map, key, '\u0000');
    // Not a new block line (an empty mapping is written `{ key: … }`): flow.
    if (!p.insert.startsWith(eol))
      return [{ ...p, insert: p.insert.replace('\u0000', flowList(rows)) }];
    const column = p.insert.length - p.insert.trimStart().length - eol.length;
    const indent = ' '.repeat(Math.max(column, 0) + 2);
    return [
      {
        ...p,
        insert: p.insert.replace(': \u0000', `:${eol}${indent}${blockItems(rows, indent, eol)}`),
      },
    ];
  }
  const colon = text.indexOf(':', keyRange[1]);
  const valueEnd = range ? trimmedEnd(text, range[0], range[1]) : colon + 1;
  if (at.viaAlias) {
    // Edit all usages: the anchored scalar becomes the list, its `&anchor`
    // (outside its range) staying, so every `*alias` reads the list.
    const start = range && range[1] > range[0] ? range[0] : colon + 1;
    const pad = start === colon + 1 ? ' ' : '';
    return [{ start, end: Math.max(valueEnd, start), insert: pad + flowList(rows) }];
  }
  // From the colon: a tag typed the real (`!!float`) and goes with it; an
  // anchor stays, so that its aliases read the list too (review #37).
  const anchor = isScalar(value) && value.anchor ? `&${value.anchor}` : '';
  const end = Math.max(valueEnd, colon + 1);
  if (!block) {
    const list = rows.length === 0 ? '[]' : flowList(rows);
    return [{ start: colon + 1, end, insert: ` ${anchor ? `${anchor} ` : ''}${list}` }];
  }
  const indent = ' '.repeat(keyRange[0] - lineStart(text, keyRange[0]) + 2);
  return [
    {
      start: colon + 1,
      end,
      insert: `${anchor ? ` ${anchor}` : ''}${eol}${indent}${blockItems(rows, indent, eol)}`,
    },
  ];
}

/**
 * Patches setting one cell of a list shown by `readSpectrum`: only that
 * scalar changes, so comments and layout around it stay.
 */
export function setPoint(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  index: number,
  field: 'wavelength' | 'data',
  value: string,
  shared?: Document,
): Patch[] {
  const state = readSpectrum(base, path, shared);
  if (state.kind !== 'list') throw new Error('not a spectrum list');
  const item = state.node.items[index];
  const scalar = isMap(item) ? getValue(item, field) : undefined;
  const range = nodeRange(scalar);
  if (!range) throw new Error(`no ${field} at row ${index + 1}`);
  const next = value.trim();
  if (text.slice(range[0], range[1]) === next) return [];
  return [{ start: range[0], end: range[1], insert: next }];
}
