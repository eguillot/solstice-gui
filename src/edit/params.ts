import {
  isAlias,
  isMap,
  isPair,
  isScalar,
  isSeq,
  Scalar,
  type Alias,
  type Document,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { arity } from '../schema/fields';
import type { ParamSpec } from '../schema/params';
import { deref, getValue, nodeRange, scalarText } from '../yaml/nodes';
import type { Patch } from './patch';
import { stringScalar } from './scalar';
import { afterBlock } from './stateBlocks';

/**
 * Form fields → text patches (ADR 0002, ADR 0007). A field is a parameter at
 * a key path under a mapping, e.g. `['transform', 'translation']` under an
 * entity. Edits touch only the changed scalars; a missing key is inserted in
 * the local style (flow or block mapping, indentation, line endings).
 *
 * Aliases (M3 alias policy): by default a field reached through `*alias` is
 * reported, not edited. Passing the Document (`shared`) follows aliases and
 * edits the anchored text, i.e. every usage ("edit for all"); the other
 * choice, a local copy, is `duplicateAlias` in `alias.ts`.
 */

export type FieldState =
  /** Source text of each component, as a reader of the YAML sees it. */
  | { kind: 'value'; texts: string[] }
  /** The key (or a mapping above it) is absent: the default applies. */
  | { kind: 'absent' }
  /** Present but not the expected shape (e.g. 2 numbers for a real3): rewritten whole. */
  | { kind: 'invalid' }
  /** A structure the form does not edit, e.g. a spectrum list where a real may stand. */
  | { kind: 'structured'; what: string }
  /** Reached through `*alias` (in `parent`): shared text, edited only by choice. */
  | { kind: 'alias'; alias: string; node: Alias; parent: YAMLMap | YAMLSeq };

/**
 * Current state of the field at `path` under `base`. With `shared` (the
 * Document), aliases are followed to their anchored nodes instead of reported.
 */
export function readField(
  base: YAMLMap,
  path: readonly string[],
  spec: ParamSpec,
  shared?: Document,
): FieldState {
  let map: YAMLMap = base;
  for (const [i, key] of path.entries()) {
    let raw = getValue(map, key);
    if (raw === undefined) return { kind: 'absent' };
    if (isAlias(raw)) {
      if (!shared) return { kind: 'alias', alias: raw.source, node: raw, parent: map };
      raw = deref(shared, raw).node;
    }
    if (i < path.length - 1) {
      if (!isMap(raw)) return { kind: 'absent' };
      map = raw;
      continue;
    }
    if (spec.spectrum && (isSeq(raw) || isMap(raw)))
      return { kind: 'structured', what: 'a spectrum' };
    if (arity(spec) === 1) {
      const t = scalarText(raw);
      return t === undefined || (isScalar(raw) && raw.value === null)
        ? { kind: 'invalid' }
        : { kind: 'value', texts: [t] };
    }
    if (!isSeq(raw) || raw.items.length !== arity(spec)) return { kind: 'invalid' };
    const texts: string[] = [];
    for (const item of raw.items) {
      let it: unknown = item;
      if (isAlias(item)) {
        if (!shared) return { kind: 'alias', alias: item.source, node: item, parent: raw };
        it = deref(shared, item).node;
      }
      const t = scalarText(it);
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
 * component, already validated). Empty when nothing changes. Without
 * `shared`, throws on a field reached through an alias; with it (the
 * Document), patches the anchored text: every usage changes.
 */
export function setField(
  text: string,
  base: YAMLMap,
  path: readonly string[],
  spec: ParamSpec,
  texts: readonly string[],
  shared?: Document,
): Patch[] {
  const follow = (raw: unknown, key: string): unknown => {
    if (!isAlias(raw)) return raw;
    if (!shared) throw new Error(`\`${key}\` is shared through *${raw.source}`);
    return deref(shared, raw).node;
  };
  let map: YAMLMap = base;
  for (const [i, key] of path.entries()) {
    const rest = path.slice(i + 1);
    const nested = nest(rest, valueText(spec, texts));
    const found = getValue(map, key);
    if (found === undefined) return [insertPair(text, map, key, nested)];
    const raw = follow(found, key);
    if (rest.length > 0) {
      if (!isMap(raw)) return [replaceNode(text, raw, nested)];
      map = raw;
      continue;
    }
    const state = readField(map, [key], spec, shared);
    if (state.kind === 'alias') throw new Error(`\`${key}\` is shared through *${state.alias}`);
    if (state.kind === 'structured') throw new Error(`\`${key}\` is ${state.what}`);
    if (state.kind !== 'value') return [replaceNode(text, raw, nested)];
    const items = arity(spec) === 1 ? [raw] : (raw as YAMLSeq).items.map((it) => follow(it, key));
    // Where the scalar stands: in this mapping, or, through an alias, at its
    // anchor (unknown here, so written to read back in a flow collection too).
    const flow = isAlias(found) ? true : (map.flow ?? false);
    const patches: Patch[] = [];
    items.forEach((item, c) => {
      const next = (texts[c] ?? '').trim();
      const range = nodeRange(item);
      if (range && next !== state.texts[c])
        patches.push({
          start: range[0],
          end: range[1],
          insert: scalarInsert(text, item, next, spec, flow),
        });
    });
    // Last in the text first: each patch applies to the text the previous one
    // produced. (Components shared through one alias may share a range: the
    // first one wins, the others then already hold the same text.)
    return dedupe(patches).sort((a, b) => b.start - a.start);
  }
  return [];
}

/**
 * Text replacing the scalar `item` by `next`. Numbers are written as typed
 * (checkComponent accepts only plain decimals). A string keeps the item's
 * quoting and is quoted when plain text would not read back as itself
 * where it stands (`flow`). The line breaks a block scalar's span ends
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

/** One patch per range. */
function dedupe(patches: Patch[]): Patch[] {
  const seen = new Set<string>();
  return patches.filter((p) => {
    const k = `${p.start}:${p.end}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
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
export function insertPair(text: string, map: YAMLMap, key: string, value: string): Patch {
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
  else {
    const after = afterBlock(text, firstKey, at + 1);
    if (after > at + 1) at = text[after - 1] === '\n' ? after - 1 : after;
  }
  if (text[at - 1] === '\r') at--;
  // The file's own line ending, also at the end of a file without a final newline.
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return { start: at, end: at, insert: `${eol}${' '.repeat(column)}${key}: ${value}` };
}
