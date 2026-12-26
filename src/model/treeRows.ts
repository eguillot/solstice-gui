import type { OutlineNode } from './outline';
import { isOpen, type TreeView } from './treeView';

/** A line of the outline tree. */
export interface TreeRow {
  node: OutlineNode;
  /** 1 for the nodes given, 2 for their children… */
  level: number;
  /** Rank among its siblings, from 1, and their number. */
  rank: number;
  siblings: number;
  /** Undefined for a node without children. */
  open?: boolean;
}

/** The lines the tree shows for `nodes`, top to bottom: none under a closed node. */
export function treeRows(nodes: readonly OutlineNode[], view: TreeView): TreeRow[] {
  const rows: TreeRow[] = [];
  const add = (siblings: readonly OutlineNode[], level: number): void => {
    siblings.forEach((node, i) => {
      const row: TreeRow = { node, level, rank: i + 1, siblings: siblings.length };
      rows.push(row);
      if (node.children.length === 0) return;
      row.open = isOpen(view, node);
      if (row.open) add(node.children, level + 1);
    });
  };
  add(nodes, 1);
  return rows;
}

/** Whether the Tab key stops on a line: it opens and closes, or has a button to a definition. */
const takesFocus = ({ node, open }: TreeRow): boolean =>
  open !== undefined || node.definition !== undefined || node.material?.definition !== undefined;

/**
 * Indices of the lines to draw, in order: those from `first` up to `end`
 * (excluded), those in `keep` (the selected one, the one with the focus), and
 * the nearest line on each side where the Tab key stops, for it to go on.
 */
export function rowsToDraw(
  rows: readonly TreeRow[],
  { first, end }: { first: number; end: number },
  keep: readonly number[],
): number[] {
  const from = Math.max(0, Math.min(first, rows.length));
  const to = Math.max(from, Math.min(end, rows.length));
  const kept = keep.filter((i) => rows[i] !== undefined);
  const drawn = new Set(kept);
  for (let i = from; i < to; i++) drawn.add(i);
  const nearest = (start: number, step: 1 | -1): void => {
    for (let i = start; rows[i] !== undefined; i += step)
      if (takesFocus(rows[i] as TreeRow)) return void drawn.add(i);
  };
  nearest(from - 1, -1);
  nearest(to, 1);
  for (const i of kept) {
    nearest(i - 1, -1);
    nearest(i + 1, 1);
  }
  return [...drawn].sort((a, b) => a - b);
}
