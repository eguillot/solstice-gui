import {
  isAlias,
  isMap,
  isPair,
  isScalar,
  isSeq,
  visit,
  type Document,
  type Node,
  type Pair,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { locate } from '../model/locate';
import { siblingNames } from '../model/names';
import { deref, getText, getValue, nodeRange, scalarText } from '../yaml/nodes';
import { anchorsIn, checkBindings } from './alias';
import {
  anchorsBefore,
  appendTo,
  checkUnused,
  copyAfter,
  itemSpan,
  removeItem,
  slotIn,
  type ListSlot,
} from './lists';
import type { Patch } from './patch';
import type { NewShared } from './shared';
import { stringScalar } from './scalar';
import { removePair } from './structure';

/**
 * Adding, duplicating and removing the entities and templates of a scene (M5), as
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
  top?: 'entity' | 'template' | 'geometry' | NewShared;
}

/** Undefined when `id` is not that of an entity or of a top-level item but the sun and the atmosphere. */
export function entityItem(doc: Document, id: string): EntityItem | undefined {
  const top = /^(\d+)\/(entity|template|geometry|material|medium|spectrum)$/.exec(id);
  if (top) {
    const list = doc.contents;
    const index = Number(top[1]);
    const item: unknown = isSeq(list) ? list.items[index] : undefined;
    const key = top[2] as NonNullable<EntityItem['top']>;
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

/** The first of `heliostat_2`, `heliostat_3`… not in `taken` (`H1` is followed by `H2`). */
export function nextName(name: string, taken: ReadonlySet<string>): string {
  const m = /^(.*?)(\d{1,9})$/.exec(name);
  const stem = m ? (m[1] ?? '') : `${name}_`;
  for (let n = m ? Number(m[2]) + 1 : 2; ; n++) {
    const next = stem + String(n).padStart(m?.[2]?.length ?? 1, '0');
    if (!taken.has(next)) return next;
  }
}

export function anchorNames(doc: Document): Set<string> {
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
 * - a top-level geometry, material, medium or spectrum gets the next free
 *   anchor, like a template;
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
    if (at.top && at.top !== 'entity') {
      throw new Error(`It is only another mention of *${at.value.source}: duplicate that one`);
    }
    throw new Error(
      `Both copies of *${at.value.source} would have the same name; duplicate the entity that holds it instead`,
    );
  }
  const entity = at.value;
  const named = at.top === undefined || at.top === 'entity';
  if (!isMap(entity) && !(isSeq(entity) && !named && at.top !== 'template')) {
    throw new Error('not an entity');
  }
  const span = itemSpan(text, at.list, at.index);
  const [start, end] = span;
  checkBindings(doc, at.item, end);

  const edits: Patch[] = [];
  for (const a of anchorsIn(text, at.item, start)) {
    if (!named && a.node === entity) {
      const next = nextName(a.name, anchorNames(doc));
      edits.push({ start: a.token[0], end: a.token[1], insert: `&${next}` });
    } else {
      edits.push({ start: a.cut[0], end: a.cut[1], insert: '' });
    }
  }
  if (named && isMap(entity)) {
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
  const newId = at.top
    ? `${at.index + 1}/${at.top}`
    : id.replace(/\d+$/, (n) => String(Number(n) + 1));
  return { patches: [copyAfter(text, at.list, span, edits)], id: newId };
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
  checkUnused(doc, last && !isAlias(pair?.value) ? pair?.value : at.item);
  if (last && parent) {
    if (!pair || isAlias(pair.value))
      throw new Error('Not deleted: it is the only child of a shared list');
    return [removePair(text, parent, pair)];
  }
  return [removeItem(text, list, index)];
}

/** What a new entity holds: nothing, or an instance of the template `&template`. */
interface NewEntity {
  name: string;
  template?: string;
}

/** The place of a new entity: at the end of the file's list, or of a `children` list. */
interface Slot extends ListSlot<NewEntity> {
  /** Outline id it gets. */
  id: string;
  /** The mapping whose `children` it joins; absent at the top level. */
  parent?: YAMLMap;
  /** Names of its siblings-to-be. */
  taken: Set<string>;
}

/** A name as a scalar that reads back as itself, in block and flow style. */
const nameText = (name: string) => stringScalar(name, undefined, true);

const flowEntity = (e: NewEntity) =>
  `{name: ${nameText(e.name)}${e.template ? `, children: [*${e.template}]` : ''}}`;

/** Lines of the pairs of a new entity, for a block mapping. */
const blockEntity = (e: NewEntity) => [
  `name: ${nameText(e.name)}`,
  ...(e.template ? [`children: [*${e.template}]`] : []),
];

function namesIn(doc: Document, entities: readonly unknown[]): Set<string> {
  const names = new Set<string>();
  for (const raw of entities) {
    const { node } = deref(doc, raw);
    const name = isMap(node) ? getText(doc, node, 'name') : undefined;
    if (name !== undefined) names.add(name);
  }
  return names;
}

function slotFor(text: string, doc: Document, parentId?: string): Slot {
  if (parentId === undefined) {
    const list = doc.contents;
    if (!isSeq(list)) throw new Error('Not added: the file is not a list of items');
    return {
      id: `${list.items.length}/entity`,
      taken: namesIn(
        doc,
        list.items.map((i) => (isMap(i) ? getValue(i, 'entity') : undefined)),
      ),
      ...appendTo(
        text,
        list,
        (e) => ['- entity:', ...blockEntity(e).map((l) => `    ${l}`)],
        (e) => `{entity: ${flowEntity(e)}}`,
      ),
    };
  }
  const lines = (e: NewEntity) => blockEntity(e).map((l, i) => (i === 0 ? '- ' : '  ') + l);
  const slot = slotIn(text, doc, parentId, 'children', lines, flowEntity);
  return { ...slot, taken: namesIn(doc, slot.items) };
}

/** Whether `node` is `root` or inside it, as written (aliases not followed). */
function holds(root: Node, node: unknown): boolean {
  let found = false;
  visit(root, {
    Node(_, n) {
      if (n !== node) return undefined;
      found = true;
      return visit.BREAK;
    },
  });
  return found;
}

/** Templates that an alias written in `slot` can name, except the one that would then contain itself. */
function templatesBefore(doc: Document, { at, parent }: Slot): string[] {
  // By node, not by range: a slot at the end of a block template is at the end of its range.
  return anchorsBefore(doc, 'template', at)
    .filter((t) => !parent || !holds(t.node, parent))
    .map((t) => t.name);
}

/**
 * Templates that can be instantiated in a new entity of `parentId` (of the
 * file without it), by anchor: an alias must follow its anchor.
 */
export function templatesFor(text: string, doc: Document, parentId?: string): string[] {
  try {
    return templatesBefore(doc, slotFor(text, doc, parentId));
  } catch {
    return []; // `addEntity` says why
  }
}

/**
 * Add an entity at the end of the file, or of the children of `parentId`. It
 * has a free name and nothing else, which is valid (spec:
 * solstice-format.md#entity), or an instance of a template as its child: the
 * entity then gives the instance its own name and transform.
 */
export function addEntity(
  text: string,
  doc: Document,
  parentId?: string,
  template?: string,
): { patches: Patch[]; id: string } {
  const slot = slotFor(text, doc, parentId);
  if (template !== undefined && !templatesBefore(doc, slot).includes(template)) {
    throw new Error(`Not added: &${template} is not a template defined before this place`);
  }
  // An anchor may hold a dot, a name may not.
  const stem = template !== undefined && !/[.\s]/.test(template) ? template : 'entity';
  const name = nextName(`${stem}_0`, slot.taken);
  return {
    patches: [slot.write({ name, ...(template === undefined ? {} : { template }) })],
    id: slot.id,
  };
}
