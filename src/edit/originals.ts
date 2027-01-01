import { isAlias, isNode, visit, type Node } from 'yaml';
import { loadYaml } from '../yaml/load';
import { deref, nodeRange } from '../yaml/nodes';
import { ownAnchor } from './alias';
import { readBlocks, withoutBlocks, type StateBlock } from './stateBlocks';

/**
 * The original lines of the heliostats that are off are comments (ADR 0010),
 * which the document does not show: an edit of an anchor has to look at them
 * too, or they could not come back.
 */
export interface Mention {
  /** Span in the file of `*name`, or of `&name` when the original declares it too. */
  start: number;
  end: number;
  declares: boolean;
  block: StateBlock;
}

/** Offset in the file of `at`, in the original lines of `b` (from the start of the line with `text`). */
function inComment(b: StateBlock, at: number): number {
  const inside = at - b.at;
  const line = b.original.slice(0, inside).split('\n').length;
  return b.start + b.text.indexOf('\n') + 1 + inside + 2 * line; // each line has a `#|`
}

/** Where the original lines of `text` name the anchor of each of `nodes`. */
export function mentionsOf(text: string, nodes: readonly Node[]): Map<Node, Mention[]> {
  const found = new Map<Node, Mention[]>();
  const blocks = readBlocks(text);
  if (blocks.every((b) => b.original === '')) return found;
  const before = withoutBlocks(text, blocks);
  const original = loadYaml(before).doc;
  const blockAt = (at: number) => blocks.find((b) => at >= b.at && at < b.at + b.original.length);
  const places = new Map<number, Node>();
  for (const node of nodes) {
    const token = ownAnchor(text, node, 0);
    if (token) places.set(token[0], node);
  }
  /** The one of `nodes` that `target`, of the file with every block undone, stands for. */
  const same = (target: Node): Node | undefined => {
    const token = ownAnchor(before, target, 0);
    if (!token || isAlias(target)) return undefined;
    const block = blockAt(token[0]);
    if (block) {
      // Written again in the lines of the block.
      for (const [at, node] of places) {
        if (at >= block.start && at < block.end && !isAlias(node) && node.anchor === target.anchor)
          return node;
      }
      return undefined;
    }
    const shift = blocks
      .filter((b) => b.at <= token[0])
      .reduce((n, b) => n + b.text.length - b.original.length, 0);
    return places.get(token[0] + shift);
  };
  const known = new Map<Node, Node | undefined>();
  const stands = (target: Node) => {
    if (!known.has(target)) known.set(target, same(target));
    return known.get(target);
  };
  visit(original, {
    Node(_, n) {
      const target = isAlias(n) ? deref(original, n).node : n;
      if (!isNode(target) || isAlias(target) || !target.anchor) return;
      const at = isAlias(n) ? nodeRange(n)?.[0] : ownAnchor(before, n, 0)?.[0];
      const block = at === undefined ? undefined : blockAt(at);
      const node = block && stands(target);
      if (at === undefined || !block || !node) return;
      const start = inComment(block, at);
      const end = start + target.anchor.length + 1;
      const mention = { start, end, declares: !isAlias(n), block };
      found.set(node, [...(found.get(node) ?? []), mention]);
    },
  });
  return found;
}
