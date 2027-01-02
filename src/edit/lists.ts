import {
  isAlias,
  isCollection,
  isMap,
  isNode,
  isScalar,
  isSeq,
  visit,
  type Document,
  type Node,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { locate } from '../model/locate';
import { anchorsInForce, deref, getValue, nodeRange } from '../yaml/nodes';
import { anchorsIn } from './alias';
import { mentionsOf } from './originals';
import { insertPair } from './params';
import type { Patch } from './patch';
import { afterBlock } from './stateBlocks';

/**
 * Items of the lists of a scene (top level, `children`, `geometry`) as text:
 * where an item starts and ends, where a new one goes, and which anchors
 * its text holds. Shared by `entities.ts`,
 * `geometry.ts` and `shared.ts`.
 */

const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;

/** End of the line holding `at`, after its line break. */
function lineEnd(text: string, at: number): number {
  const nl = text.indexOf('\n', at);
  return nl < 0 ? text.length : nl + 1;
}

/** Span of a flow item, or the whole lines of a block item, from its dash. */
export function itemSpan(text: string, list: YAMLSeq, index: number): [number, number] {
  const item: unknown = list.items[index];
  const range = nodeRange(item);
  if (!range) throw new Error('item without a source range');
  let end = range[1];
  while (end > range[0] && /\s/.test(text[end - 1] ?? '')) end--;
  // An item's own `&name` stands before its range.
  if (list.flow) {
    const previous = nodeRange(list.items[index - 1])?.[1] ?? nodeRange(list)?.[0] ?? 0;
    const own = anchorsIn(text, item, previous).find((a) => a.node === item);
    return [own ? own.token[0] : range[0], end];
  }
  const tokens = list.srcToken?.type === 'block-seq' ? list.srcToken.items[index]?.start : [];
  const dash = tokens?.find((t) => t.type === 'seq-item-ind')?.offset;
  if (dash === undefined || text.slice(lineStart(text, dash), dash).trim() !== '') {
    throw new Error('this item does not start its own line');
  }
  const start = lineStart(text, dash);
  let after = lineEnd(text, end);
  // Comments below it, indented deeper than its dash, are about it (review #75).
  for (;;) {
    const comment = /^( *)#/.exec(text.slice(after, lineEnd(text, after)));
    if ((comment?.[1]?.length ?? 0) <= dash - start) return [start, after];
    after = lineEnd(text, after);
  }
}

export const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

/** The place of a new item in a list. */
export interface ListSlot<T> {
  /** Offset it is written at. */
  at: number;
  write: (item: T) => Patch;
}

/** The end of `list`, written in its style: `lines` for a block item, `flow` for a flow one. */
export function appendTo<T>(
  text: string,
  list: YAMLSeq,
  lines: (e: T) => string[],
  flow: (e: T) => string,
): Pick<ListSlot<T>, 'at' | 'write'> {
  const last = list.items.length - 1;
  if (list.flow) {
    const at = last < 0 ? (nodeRange(list)?.[0] ?? 0) + 1 : itemSpan(text, list, last)[1];
    const sep = last < 0 ? '' : ', ';
    return { at, write: (e) => ({ start: at, end: at, insert: sep + flow(e) }) };
  }
  const [start, end] = itemSpan(text, list, last);
  const pad = /^ */.exec(text.slice(start))?.[0] ?? '';
  const at = afterBlock(text, itemSpan(text, list, 0)[0] + pad.length, end);
  const eol = eolOf(text);
  const open = !text.slice(0, at).endsWith('\n'); // the file's last line has no break
  return {
    at,
    write: (e) => {
      const body = lines(e)
        .map((l) => pad + l)
        .join(eol);
      return { start: at, end: at, insert: open ? eol + body : body + eol };
    },
  };
}

/**
 * Columns between a key and the dashes of its block list, as the file
 * already writes them: like the first list of the same key, else like the
 * first list.
 */
function listIndent(text: string, doc: Document, key: string): number {
  let first: number | undefined;
  let same: number | undefined;
  visit(doc, {
    Pair(_, { key: k, value }) {
      if (!isScalar(k) || !isSeq(value) || value.flow || !k.range || !value.range) return undefined;
      const column = (at: number) => at - lineStart(text, at);
      const indent = Math.max(0, column(value.range[0]) - column(k.range[0]));
      first ??= indent;
      if (k.value !== key) return undefined;
      same = indent;
      return visit.BREAK;
    },
  });
  return same ?? first ?? 0;
}

/**
 * The end of the list `key` of the mapping at outline id `parentId`, added
 * when it is missing. `lines` is a block item, from its dash.
 */
export function slotIn<T>(
  text: string,
  doc: Document,
  parentId: string,
  key: string,
  lines: (e: T) => string[],
  flow: (e: T) => string,
): ListSlot<T> & { id: string; parent: YAMLMap; items: readonly unknown[] } {
  const parent = locate(doc, parentId)?.node;
  if (!isMap(parent)) throw new Error('Not added: the parent is not a mapping');
  const raw = getValue(parent, key);
  const list = deref(doc, raw).node;
  if (isSeq(list)) {
    const { items } = list;
    const id = `${parentId}/${key}/${items.length}`;
    return { id, parent, items, ...appendTo(text, list, lines, flow) };
  }
  const at = { id: `${parentId}/${key}/0`, parent, items: [] };
  if (raw !== undefined) {
    // `key:` with no value.
    const range = nodeRange(raw);
    if (!isScalar(raw) || raw.value !== null || !range) {
      throw new Error(`Not added: \`${key}\` is not a list`);
    }
    const [start, end] = range;
    const pad = text[start - 1] === ':' ? ' ' : '';
    return { ...at, at: start, write: (e) => ({ start, end, insert: `${pad}[${flow(e)}]` }) };
  }
  const pair = insertPair(text, parent, key, '');
  const write = (e: T): Patch => {
    if (parent.flow || parent.items.length === 0) {
      return insertPair(text, parent, key, `[${flow(e)}]`);
    }
    // A block list under its key, indented like the file's others.
    const head = pair.insert.trimEnd();
    const column = head.length - `${key}:`.length - eolOf(text).length;
    const pad = ' '.repeat(column + listIndent(text, doc, key));
    return {
      ...pair,
      insert:
        head +
        lines(e)
          .map((l) => eolOf(text) + pad + l)
          .join(''),
    };
  };
  return { ...at, at: pair.start, write };
}

/** Patch removing item `index` of a list that has others. */
export function removeItem(text: string, list: YAMLSeq, index: number): Patch {
  const [start, end] = itemSpan(text, list, index);
  if (!list.flow) return { start, end, insert: '' };
  if (index + 1 < list.items.length) {
    return { start, end: itemSpan(text, list, index + 1)[0], insert: '' };
  }
  return { start: itemSpan(text, list, index - 1)[1], end, insert: '' };
}

/** Text of a copy of `[start, end)` with `edits` applied, written right after it. */
export function copyAfter(
  text: string,
  list: YAMLSeq,
  [start, end]: readonly [number, number],
  edits: readonly Patch[],
): Patch {
  let copy = text.slice(start, end);
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    copy = copy.slice(0, e.start - start) + e.insert + copy.slice(e.end - start);
  }
  if (list.flow) copy = `, ${copy}`;
  else if (!text.slice(0, end).endsWith('\n')) copy = eolOf(text) + copy; // the file's last line has no break
  return { start: end, end, insert: copy };
}

/** Anchors declared in `removed` that aliases outside it use, with their number. */
function usedOutside(doc: Document, removed: unknown): Map<string, number> {
  const declared = new Set<unknown>();
  const inside = new Set<unknown>();
  if (isNode(removed)) {
    visit(removed, {
      Node(_, node) {
        if (isAlias(node)) inside.add(node);
        else if (node.anchor) declared.add(node);
      },
    });
  }
  const used = new Map<string, number>();
  visit(doc, {
    Alias(_, alias) {
      if (inside.has(alias) || !declared.has(deref(doc, alias).node)) return;
      used.set(alias.source, (used.get(alias.source) ?? 0) + 1);
    },
  });
  return used;
}

/**
 * Throws when an alias outside `removed` uses an anchor declared in it: it
 * would dangle. So would one in the original lines of a heliostat that is off,
 * which could not be turned on again (ADR 0010).
 */
export function checkUnused(
  text: string,
  doc: Document,
  removed: unknown,
  prefix = 'Not deleted',
): void {
  const used = usedOutside(doc, removed);
  if (used.size === 0) {
    checkOriginals(text, removed, prefix);
    return;
  }
  const names = [...used].map(([name, n]) => `*${name} (${n} time${n === 1 ? '' : 's'})`);
  throw new Error(`${prefix}: the file still uses it through ${names.join(', ')}`);
}

function checkOriginals(text: string, removed: unknown, prefix: string): void {
  const range = nodeRange(removed);
  if (!range || !isNode(removed)) return;
  const declared: Node[] = [];
  visit(removed, {
    Node(_, node) {
      if (!isAlias(node) && node.anchor) declared.push(node);
    },
  });
  if (declared.length === 0) return;
  for (const [node, mentions] of mentionsOf(text, declared)) {
    // Those of a block inside what goes, or around it, go with it.
    const left = mentions.filter(
      ({ start, block, declares }) =>
        !declares &&
        !(start >= range[0] && start < range[1]) &&
        !(range[0] >= block.start && range[0] < block.end),
    );
    if (left.length === 0 || isAlias(node)) continue;
    throw new Error(
      `${prefix}: heliostats that are off need *${node.anchor} to be turned on again (${left.length} time${left.length === 1 ? '' : 's'})`,
    );
  }
}

/** Top-level items that the file refers to through aliases. */
export type SharedKind = 'template' | 'material' | 'medium' | 'spectrum';

/**
 * Anchors of the top-level items `key` that an alias
 * written at `at` can name: whole before it, and the last `&name` before it.
 */
export function anchorsBefore(
  doc: Document,
  key: SharedKind,
  at: number,
): { name: string; node: Node }[] {
  const root = doc.contents;
  if (!isSeq(root)) return [];
  const inForce = anchorsInForce(doc, at);
  const found: { name: string; node: Node }[] = [];
  for (const item of root.items) {
    const node = isMap(item) ? getValue(item, key) : undefined;
    if (!isCollection(node) || !node.anchor || (nodeRange(node)?.[1] ?? Infinity) > at) continue;
    if (inForce.get(node.anchor) === node) found.push({ name: node.anchor, node });
  }
  return found;
}
