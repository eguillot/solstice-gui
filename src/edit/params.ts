import { isAlias, isMap, isPair, isScalar, isSeq, Scalar, type YAMLMap } from 'yaml';
import { arity } from '../schema/fields';
import type { ParamSpec } from '../schema/params';
import { getValue, nodeRange, scalarText } from '../yaml/nodes';
import type { Patch } from './patch';
import { stringScalar } from './scalar';

/**
 * Form fields → text patches (ADR 0002, ADR 0007). A field is a parameter at
 * a key path under a mapping, e.g. `['transform', 'translation']` under an
 * entity. Edits touch only the changed scalars; a missing key is inserted in
 * the local style (flow or block mapping, indentation, line endings).
 */

export type FieldState =
  /** Source text of each component, as a reader of the YAML sees it. */
  | { kind: 'value'; texts: string[] }
  /** The key (or a mapping above it) is absent: the default applies. */
  | { kind: 'absent' }
  /** Present but not the expected shape (e.g. 2 numbers for a real3): rewritten whole. */
  | { kind: 'invalid' }
  /** Reached through `*alias`: shared text, not edited from a form yet (M3 alias policy). */
  | { kind: 'alias'; alias: string };

/** Current state of the field at `path` under `base`. */
export function readField(base: YAMLMap, path: readonly string[], spec: ParamSpec): FieldState {
  let map: YAMLMap = base;
  for (const [i, key] of path.entries()) {
    const raw = getValue(map, key);
    if (raw === undefined) return { kind: 'absent' };
    if (isAlias(raw)) return { kind: 'alias', alias: raw.source };
    if (i < path.length - 1) {
      if (!isMap(raw)) return { kind: 'absent' };
      map = raw;
      continue;
    }
    if (arity(spec) === 1) {
      const t = scalarText(raw);
      return t === undefined || (isScalar(raw) && raw.value === null)
        ? { kind: 'invalid' }
        : { kind: 'value', texts: [t] };
    }
    if (!isSeq(raw) || raw.items.length !== arity(spec)) return { kind: 'invalid' };
    const texts: string[] = [];
    for (const item of raw.items) {
      if (isAlias(item)) return { kind: 'alias', alias: item.source };
      const t = scalarText(item);
      if (t === undefined) return { kind: 'invalid' };
      texts.push(t);
    }
    return { kind: 'value', texts };
  }
  return { kind: 'absent' };
}

/**
 * YAML text of a new field value: a scalar, or a flow sequence. A string is
 * written so that it reads back as itself even in a flow mapping (quoted
 * when a plain `,`, `[`, `]`, `{` or `}` would end or split it).
 */
export function valueText(spec: ParamSpec, texts: readonly string[]): string {
  const parts = texts.map((t) => t.trim());
  if (spec.type === 'string') return stringScalar(parts[0] ?? '', undefined, true);
  return arity(spec) === 1 ? (parts[0] ?? '') : `[${parts.join(', ')}]`;
}

/**
 * Patches setting the field at `path` under `base` to `texts` (one per
 * component, already validated). Empty when nothing changes. Throws on a
 * field reached through an alias: the caller offers that edit only once the
 * alias policy decides between all usages and a local copy.
 */
export function setField(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  spec: ParamSpec,
  texts: readonly string[],
): Patch[] {
  let map: YAMLMap = base;
  for (const [i, key] of path.entries()) {
    const rest = path.slice(i + 1);
    const nested = nest(rest, valueText(spec, texts));
    const raw = getValue(map, key);
    if (raw === undefined) return [insertPair(text, map, key, nested)];
    if (isAlias(raw)) throw new Error(`\`${key}\` is shared through *${raw.source}`);
    if (rest.length > 0) {
      if (!isMap(raw)) return [replaceNode(text, raw, nested)];
      map = raw;
      continue;
    }
    const state = readField(map, [key], spec);
    if (state.kind === 'alias') throw new Error(`\`${key}\` is shared through *${state.alias}`);
    if (state.kind !== 'value') return [replaceNode(text, raw, nested)];
    const items = arity(spec) === 1 ? [raw] : (raw as { items: unknown[] }).items;
    const patches: Patch[] = [];
    items.forEach((item, c) => {
      const next = (texts[c] ?? '').trim();
      const range = nodeRange(item);
      if (!range || next === state.texts[c]) return;
      patches.push({
        start: range[0],
        end: range[1],
        insert: scalarInsert(text, item, next, spec, map.flow ?? false),
      });
    });
    // Last first: each patch applies to the text the previous one produced.
    return patches.reverse();
  }
  return [];
}

/**
 * Text replacing the scalar `item` by `next`. Numbers are written as typed
 * (checkComponent accepts only plain decimals). A string keeps the item's
 * quoting and is quoted when plain text would not read back as itself in
 * its mapping (flow or block). The line breaks a block scalar's span ends
 * with are kept.
 */
function scalarInsert(
  text: string,
  item: unknown,
  next: string,
  spec: ParamSpec,
  flow: boolean,
): string {
  if (spec.type !== 'string' || !isScalar(item)) return next;
  const block = item.type === Scalar.BLOCK_LITERAL || item.type === Scalar.BLOCK_FOLDED;
  const out = stringScalar(next, block ? undefined : item.type, flow);
  const range = nodeRange(item);
  const old = range ? text.slice(range[0], range[1]) : '';
  return block ? out + (/(\r?\n)*$/.exec(old)?.[0] ?? '') : out;
}

/** `{ a: { b: value } }` for the keys still missing below an inserted key. */
function nest(keys: readonly string[], value: string): string {
  return keys.reduceRight((inner, k) => `{ ${k}: ${inner} }`, value);
}

/** Replace a value node's text (a `key:` with no value gets a space first). */
function replaceNode(text: string, node: unknown, insert: string): Patch {
  const range = nodeRange(node);
  if (!range) throw new Error('node without a source range');
  const [start, end] = range;
  const pad = start === end && text[start - 1] === ':' ? ' ' : '';
  return { start, end, insert: pad + insert };
}

/** Insert `key: value` as the mapping's last pair, in its style. */
function insertPair(text: string, map: YAMLMap, key: string, value: string): Patch {
  const pairs = map.items.filter(isPair);
  const last = pairs[pairs.length - 1];
  const lastEnd = last && (nodeRange(last.value)?.[1] ?? nodeRange(last.key)?.[1]);
  if (map.flow || last === undefined || lastEnd === undefined) {
    if (lastEnd !== undefined)
      return { start: lastEnd, end: lastEnd, insert: `, ${key}: ${value}` };
    return replaceNode(text, map, `{ ${key}: ${value} }`);
  }
  // Block mapping: a new line after the last pair, at the column of the first key.
  const firstKey = nodeRange(pairs[0]?.key)?.[0] ?? lastEnd;
  const column = firstKey - (text.lastIndexOf('\n', firstKey - 1) + 1);
  let q = lastEnd;
  while (q > 0 && /\s/.test(text[q - 1] ?? '')) q--;
  let at = text.indexOf('\n', q);
  if (at < 0) at = text.length;
  if (text[at - 1] === '\r') at--;
  // The file's own line ending, also at the end of a file without a final newline.
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return { start: at, end: at, insert: `${eol}${' '.repeat(column)}${key}: ${value}` };
}
