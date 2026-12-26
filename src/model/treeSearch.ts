import type { OutlineNode } from './outline';

/** `nodes` and everything under them, in the order the tree shows them. */
function flatten(nodes: readonly OutlineNode[], out: OutlineNode[] = []): OutlineNode[] {
  for (const n of nodes) {
    out.push(n);
    flatten(n.children, out);
  }
  return out;
}

export interface TreeSearch {
  /** Nodes found, in the order of the tree, those under closed lines included. */
  count: number;
  /** Rank of a node among those found, from 1; undefined when it is not one. */
  rankOf: (id: string | null) => number | undefined;
  /** The node found after `id` (or before it), then around the end; from the start without one. */
  next: (id: string | null, back?: boolean) => string | undefined;
}

/**
 * The nodes whose name or anchor contains `query`, whatever the case. `nodes`
 * are the top-level items in the order shown (`groupByKind` changes it).
 */
export function searchTree(nodes: readonly OutlineNode[], query: string): TreeSearch {
  const wanted = query.trim().toLowerCase();
  const all = wanted === '' ? [] : flatten(nodes);
  const places = new Map(all.map((n, i) => [n.id, i]));
  const found = all.filter((n) =>
    [n.label, n.anchor?.name].some((name) => name?.toLowerCase().includes(wanted)),
  );
  const ranks = new Map(found.map((n, i) => [n.id, i + 1]));
  const placeOf = (id: string | null) => (id === null ? undefined : places.get(id));
  return {
    count: found.length,
    rankOf: (id) => (id === null ? undefined : ranks.get(id)),
    next: (id, back = false) => {
      const from = placeOf(id);
      const beyond = (n: OutlineNode) => {
        const place = places.get(n.id) ?? 0;
        return from === undefined || (back ? place < from : place > from);
      };
      return (back ? (found.findLast(beyond) ?? found.at(-1)) : (found.find(beyond) ?? found[0]))
        ?.id;
    },
  };
}
