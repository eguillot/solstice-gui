import { isAlias, isMap, isPair, isScalar, isSeq, parseDocument } from 'yaml';
import type { Document, Pair, YAMLMap, YAMLSeq } from 'yaml';
import { locate } from '../model/locate';
import { PARSE_OPTIONS } from '../yaml/load';
import { getValue } from '../yaml/nodes';
import { anchorsIn, checkBindings } from './alias';
import { checkUnused, copyAfter, itemSpan, removeItem, slotIn } from './lists';
import { applyPatches, type Patch } from './patch';
import { removePair } from './structure';

/**
 * The objects of a geometry (M5), as text patches: add, duplicate and
 * remove (spec: solstice-format.md#geometry). Nothing is
 * invented: a new object has a shape without parameters and no material,
 * reported until they are filled in.
 */

interface ObjectItem {
  list: YAMLSeq;
  index: number;
  /** Outline id of the mapping that holds `geometry`. */
  ownerId: string;
  /** Aliases above the item: its text is then shared by every usage of theirs. */
  via: string[];
}

/** Undefined when `id` is not that of an object. */
export function objectItem(doc: Document, id: string): ObjectItem | undefined {
  const m = /^((.+)\/geometry)\/(\d+)$/.exec(id);
  if (!m?.[1] || !m[2]) return undefined;
  const at = locate(doc, m[1]);
  const index = Number(m[3]);
  if (!at || !isSeq(at.node) || at.node.items[index] === undefined) return undefined;
  return { list: at.node, index, ownerId: m[2], via: at.viaAliases };
}

/** Add `- <shape>: {}` at the end of the geometry of the mapping `ownerId`, added if missing. */
export function addObject(
  text: string,
  doc: Document,
  ownerId: string,
  shape: string,
): { patches: Patch[]; id: string } {
  const item = `${shape}: {}`;
  const slot = slotIn<string>(
    text,
    doc,
    ownerId,
    'geometry',
    (o) => [`- ${o}`],
    (o) => `{${o}}`,
  );
  // spec: solstice-format.md#entity — at most one of geometry, x_pivot, zx_pivot.
  if (['x_pivot', 'zx_pivot'].some((k) => getValue(slot.parent, k) !== undefined)) {
    throw new Error('Not added: an entity holds a geometry or a pivot, not both');
  }
  return { patches: [slot.write(item)], id: slot.id };
}

/** Copy an object after itself, without its anchors (see `duplicateEntity`). */
export function duplicateObject(
  text: string,
  doc: Document,
  id: string,
): { patches: Patch[]; id: string } {
  const at = objectItem(doc, id);
  if (!at) throw new Error('not an object');
  const { list, index } = at;
  const span = itemSpan(text, list, index);
  const item: unknown = list.items[index];
  checkBindings(doc, item, span[1]);
  const edits = anchorsIn(text, item, span[0]).map(({ cut: [start, end] }) => ({
    start,
    end,
    insert: '',
  }));
  return {
    patches: [copyAfter(text, list, span, edits)],
    id: `${at.ownerId}/geometry/${index + 1}`,
  };
}

function pairOf(map: YAMLMap, key: string): Pair | undefined {
  return map.items.find((p): p is Pair => isPair(p) && isScalar(p.key) && p.key.value === key);
}

/**
 * Patches removing the geometry of the entity `ownerId`, with its `primary`,
 * which is forbidden without a geometry (spec: solstice-format.md#entity).
 */
export function removeGeometry(text: string, doc: Document, ownerId: string): Patch[] {
  const owner = locate(doc, ownerId)?.node;
  const pair = isMap(owner) ? pairOf(owner, 'geometry') : undefined;
  if (!isMap(owner) || !pair) throw new Error('no geometry here');
  // The only key of a top-level item: the item itself would have to go.
  if (owner.items.length === 1)
    throw new Error('Not deleted: it is the only object of the geometry');
  checkUnused(text, doc, pair.value);
  const patches = [removePair(text, owner, pair)];
  // `primary` is found again in the text without the geometry: the spans may touch.
  const after = applyPatches(text, patches);
  const next = parseDocument(after, PARSE_OPTIONS);
  const entity = locate(next, ownerId)?.node;
  const primary = isMap(entity) ? pairOf(entity, 'primary') : undefined;
  if (isMap(entity) && primary) {
    checkUnused(after, next, primary.value);
    patches.push(removePair(after, entity, primary));
  }
  return patches;
}

/** Patches removing an object; the last one takes the entity's geometry along. */
export function removeObject(text: string, doc: Document, id: string): Patch[] {
  const at = objectItem(doc, id);
  if (!at) throw new Error('not an object');
  const { list, index } = at;
  if (list.items.length === 1) {
    const owner = locate(doc, at.ownerId)?.node;
    if (isMap(owner) && isAlias(getValue(owner, 'geometry'))) {
      throw new Error('Not deleted: it is the only object of a shared geometry');
    }
    return removeGeometry(text, doc, at.ownerId);
  }
  checkUnused(text, doc, list.items[index]);
  return [removeItem(text, list, index)];
}
