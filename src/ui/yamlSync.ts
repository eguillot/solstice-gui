import type { Patch } from '../edit/patch';
import type { OutlineNode } from '../model/outline';

/** The part of CodeMirror's `ChangeSet` used here (kept structural: no CodeMirror import). */
export interface Changes {
  iterChanges(
    f: (
      fromA: number,
      toA: number,
      fromB: number,
      toB: number,
      inserted: { toString(): string },
    ) => void,
  ): void;
}

/**
 * The changes of one CodeMirror transaction as patches applied in order.
 * CodeMirror gives them in positions of the old document, in increasing
 * order: applied last first, none of them moves another.
 */
export function patchesOf(changes: Changes): Patch[] {
  const out: Patch[] = [];
  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    out.unshift({ start: fromA, end: toA, insert: inserted.toString() });
  });
  return out;
}

/**
 * The deepest outline node whose source contains `pos`, for selecting the
 * node under the cursor of the YAML pane, or at the place of a solver error.
 * Where one node ends and the next starts, the one that starts. Nodes reached through an alias are
 * skipped with their subtree: their range is the anchored node's, which the
 * anchored node itself already covers where it is written.
 */
export function nodeAt(nodes: readonly OutlineNode[], pos: number): OutlineNode | undefined {
  const written = nodes.filter((n) => !n.viaAlias && n.range && pos >= n.range[0]);
  const hit =
    written.find((n) => n.range && pos < n.range[1]) ??
    written.find((n) => n.range && pos === n.range[1]);
  return hit && (nodeAt(hit.children, pos) ?? hit);
}
