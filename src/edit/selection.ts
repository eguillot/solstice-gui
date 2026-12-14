import type { OutlineNode } from '../model/outline';
import { mapOffset, type Patch } from './patch';

/** Outline nodes from a root to the node with this id, or undefined. */
function pathTo(nodes: readonly OutlineNode[], id: string): OutlineNode[] | undefined {
  for (const n of nodes) {
    if (n.id === id) return [n];
    const rest = pathTo(n.children, id);
    if (rest) return [n, ...rest];
  }
  return undefined;
}

/** Where a source range lands after the patches, or undefined if it was edited away. */
function mapRange(
  range: readonly [number, number],
  patches: readonly Patch[],
): [number, number] | undefined {
  let [start, end] = range;
  for (const p of patches) {
    // Text inserted exactly at a node's edges belongs outside it.
    start = mapOffset(start, p, 1);
    end = mapOffset(end, p, -1);
  }
  return end > start || range[1] === range[0] ? [start, end] : undefined;
}

/**
 * The id the selected node has after an edit, or null if it no longer exists.
 *
 * Outline ids are usage paths (`1/entity`): an insertion above the selection
 * gives its id to another node. So the selected node is followed by its
 * source text instead: every node on its outline path is matched, level by
 * level, to the node of the same kind whose range is its range mapped through
 * the patches. Following the whole path keeps the right usage of a template
 * (its instances share one range, under different parents).
 */
export function mapSelection(
  before: readonly OutlineNode[],
  after: readonly OutlineNode[],
  id: string,
  patches: readonly Patch[],
): string | null {
  const path = pathTo(before, id);
  if (!path) return null;
  let level: readonly OutlineNode[] = after;
  let found: OutlineNode | undefined;
  for (const [depth, node] of path.entries()) {
    const siblings: readonly OutlineNode[] =
      depth === 0 ? before : (path[depth - 1]?.children ?? []);
    let range: [number, number] | undefined;
    if (node.range) {
      range = mapRange(node.range, patches);
      if (!range) return null; // its text was edited away
    }
    found = range
      ? (level.find(
          (n) => n.kind === node.kind && n.range?.[0] === range[0] && n.range[1] === range[1],
        ) ??
        // Typing at the very end of a node that ends the file (no trailing
        // newline) extends it past its mapped end: same kind, same start.
        level.find((n) => n.kind === node.kind && n.range?.[0] === range[0]))
      : // No source range (rare): same kind at the same position.
        level.find((n, i) => n.kind === node.kind && i === siblings.indexOf(node));
    if (!found) return null;
    level = found.children;
  }
  return found?.id ?? null;
}
