import {
  isAlias,
  isMap,
  isNode,
  isPair,
  isScalar,
  isSeq,
  visit,
  type Document,
  type Pair,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { locate } from '../model/locate';
import { siblingNames } from '../model/names';
import { deref, getValue, nodeRange, scalarText } from '../yaml/nodes';
import { anchorsIn, checkBindings } from './alias';
import type { Patch } from './patch';
import { stringScalar } from './scalar';
import { removePair } from './structure';

/**
 * Duplicating and removing the entities and templates of a scene (M5), as
 * text patches: the item of the top-level list (`- entity: …`) or of a
 * `children` list is copied after itself, or its lines go
 * (spec: solstice-format.md#entity). The rest of the file is untouched.
 */

/** The list item an outline id of an entity or a template stands for. */
export interface EntityItem {
  list: YAMLSeq;
  index: number;
  /** Item as written: `entity: …`, the entity's mapping, or an alias to a template. */
  item: unknown;
  /** The mapping holding `children`, for a child. */
  parent?: YAMLMap;
  /** The entity as written: an alias, or its mapping. */
  value: unknown;
  /** Aliases above the item: its text is then shared by every usage of theirs. */
  via: string[];
  top?: 'entity' | 'template';
}

/** Undefined when `id` is not that of an entity or a template. */
export function entityItem(doc: Document, id: string): EntityItem | undefined {
  const top = /^(\d+)\/(entity|template)$/.exec(id);
  if (top) {
    const list = doc.contents;
    const index = Number(top[1]);
    const item: unknown = isSeq(list) ? list.items[index] : undefined;
    const key = top[2] as 'entity' | 'template';
    if (!isSeq(list) || !isMap(item)) return undefined;
    return { list, index, item, value: getValue(item, key), via: [], top: key };
  }
  const child = /^(.+)\/children\/(\d+)$/.exec(id);
  if (!child?.[1]) return undefined;
  const parent = locate(doc, child[1])?.node;
  const at = locate(doc, `${child[1]}/children`);
  const index = Number(child[2]);
  if (!at || !isMap(parent) || !isSeq(at.node) || !at.node.items[index]) return undefined;
  const item: unknown = at.node.items[index];
  return { list: at.node, index, item, parent, value: item, via: at.viaAliases };
}

const lineStart = (text: string, at: number) => text.lastIndexOf('\n', at - 1) + 1;

/** End of the line holding `at`, after its line break. */
function lineEnd(text: string, at: number): number {
  const nl = text.indexOf('\n', at);
  return nl < 0 ? text.length : nl + 1;
}

/** Span of a flow item, or the whole lines of a block item, from its dash. */
function itemSpan(text: string, list: YAMLSeq, index: number): [number, number] {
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
  return [lineStart(text, dash), lineEnd(text, end)];
}

/** The first of `heliostat_2`, `heliostat_3`… not in `taken` (`H1` is followed by `H2`). */
export function nextName(name: string, taken: ReadonlySet<string>): string {
  const m = /^(.*?)(\d{1,9})$/.exec(name);
  const stem = m ? (m[1] ?? '') : `${name}_`;
  for (let n = m ? Number(m[2]) + 1 : 2; ; n++) {
    const next = stem + String(n).padStart(m?.[2]?.length ?? 1, '0');
    if (!taken.has(next)) return next;
  }
}

function anchorNames(doc: Document): Set<string> {
  const names = new Set<string>();
  visit(doc, {
    Node(_, node) {
      if (!isAlias(node) && node.anchor) names.add(node.anchor);
    },
  });
  return names;
}

export interface Duplicate {
  patches: Patch[];
  /** Outline id of the copy. */
  id: string;
}

/**
 * Copy an entity or a template after itself, its text and comments kept:
 * - an entity gets the next free name, since siblings must have different
 *   ones (spec: solstice-format.md#entity);
 * - a template keeps its name, which only counts where it is used, and gets
 *   the next free anchor, which is how the file refers to it;
 * - the other anchors are left out: a second `&x` would capture the aliases
 *   written after the copy, whose own aliases still name the originals.
 *
 * Refused for an instance (`- *template`): its name is the template's, so the
 * copy would be a second sibling of that name.
 */
export function duplicateEntity(text: string, doc: Document, id: string): Duplicate {
  const at = entityItem(doc, id);
  if (!at) throw new Error('not an entity');
  if (isAlias(at.value)) {
    throw new Error(
      `Both copies of *${at.value.source} would have the same name; duplicate the entity that holds it instead`,
    );
  }
  const entity = at.value;
  if (!isMap(entity)) throw new Error('not an entity');
  const [start, end] = itemSpan(text, at.list, at.index);
  checkBindings(doc, at.item, end);

  const edits: Patch[] = [];
  const template = at.top === 'template';
  for (const a of anchorsIn(text, at.item, start)) {
    if (template && a.node === entity) {
      const next = nextName(a.name, anchorNames(doc));
      edits.push({ start: a.token[0], end: a.token[1], insert: `&${next}` });
    } else {
      edits.push({ start: a.cut[0], end: a.cut[1], insert: '' });
    }
  }
  if (!template) {
    const raw = getValue(entity, 'name');
    const name = scalarText(deref(doc, raw).node);
    const range = nodeRange(raw);
    // Without a name (an error already reported), the copy has none either.
    if (name !== undefined && range) {
      const next = nextName(name, new Set([...siblingNames(doc, entity), name]));
      const style = isScalar(raw) ? raw.type : undefined;
      edits.push({
        start: range[0],
        end: range[1],
        insert: stringScalar(next, style, entity.flow === true),
      });
    }
  }
  let copy = text.slice(start, end);
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    copy = copy.slice(0, e.start - start) + e.insert + copy.slice(e.end - start);
  }
  const newId = at.top
    ? `${at.index + 1}/${at.top}`
    : id.replace(/\d+$/, (n) => String(Number(n) + 1));
  if (at.list.flow) copy = `, ${copy}`;
  else if (!text.slice(0, end).endsWith('\n')) {
    copy = (text.includes('\r\n') ? '\r\n' : '\n') + copy; // the file's last line has no break
  }
  return { patches: [{ start: end, end, insert: copy }], id: newId };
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
 * Patches removing an entity, a template or an instance (`- *template`), its
 * lines with their comments; the last child takes the `children` key along.
 * Refused when an alias elsewhere uses an anchor declared in it: the file
 * could not be read any more. A pivot target that names it is then reported
 * by the diagnostics.
 */
export function removeEntity(text: string, doc: Document, id: string): Patch[] {
  const at = entityItem(doc, id);
  if (!at) throw new Error('not an entity');
  const { list, index, parent } = at;
  const last = list.items.length === 1;
  const pair = parent?.items.find(
    (p): p is Pair => isPair(p) && isScalar(p.key) && p.key.value === 'children',
  );
  if (last && !parent) throw new Error('Not deleted: it is the only item of the file');
  const used = usedOutside(doc, last && !isAlias(pair?.value) ? pair?.value : at.item);
  if (used.size > 0) {
    const names = [...used].map(([name, n]) => `*${name} (${n} time${n === 1 ? '' : 's'})`);
    throw new Error(`Not deleted: the file still uses it through ${names.join(', ')}`);
  }
  if (last && parent) {
    if (!pair || isAlias(pair.value))
      throw new Error('Not deleted: it is the only child of a shared list');
    return [removePair(text, parent, pair)];
  }
  const [start, end] = itemSpan(text, list, index);
  if (!list.flow) return [{ start, end, insert: '' }];
  if (index + 1 < list.items.length) {
    return [{ start, end: itemSpan(text, list, index + 1)[0], insert: '' }];
  }
  return [{ start: itemSpan(text, list, index - 1)[1], end, insert: '' }];
}
