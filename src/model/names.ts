import { isMap, isSeq, visit, type Document, type YAMLMap } from 'yaml';
import { deref, getText, getValue } from '../yaml/nodes';

/**
 * Names of the siblings of an entity, a template or an anchor (spec:
 * solstice-format.md#entity, #anchors): the other items of every list that
 * holds it, directly or through an alias, and for a top-level entity the
 * other top-level entities. A template has no top-level siblings (the parser
 * defers templates), but it is registered among the children of every
 * entity that uses it (`parse_children`), so their names count (review #51).
 */
export function siblingNames(doc: Document, node: YAMLMap): string[] {
  const lists: unknown[][] = [];
  const root = doc.contents;
  if (isSeq(root) && root.items.some((i) => isMap(i) && getValue(i, 'entity') === node)) {
    lists.push(root.items.map((i) => (isMap(i) ? getValue(i, 'entity') : undefined)));
  }
  visit(doc, {
    Seq(_, seq) {
      if (seq.items.some((i) => deref(doc, i).node === node)) lists.push(seq.items);
    },
  });
  const names = new Set<string>();
  for (const list of lists) {
    for (const item of list) {
      const m = deref(doc, item).node;
      if (m === node || !isMap(m)) continue;
      const name = getText(doc, m, 'name');
      if (name !== undefined) names.add(name);
    }
  }
  return [...names];
}
