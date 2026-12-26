import { describe, expect, it } from 'vitest';
import type { OutlineNode } from '../src/model/outline';
import { rowsToDraw, treeRows } from '../src/model/treeRows';
import { DEFAULT_TREE_VIEW, setOpen } from '../src/model/treeView';

const node = (id: string, children: OutlineNode[] = []): OutlineNode => ({
  id,
  kind: 'entity',
  label: id,
  children,
});
const leaves = (n: number) => Array.from({ length: n }, (_, i) => node(`leaf${i}`));

describe('treeRows', () => {
  const nodes = [node('a', [node('b', [node('c')]), node('d')]), node('e')];

  it('lists the lines top to bottom, with their level and place', () => {
    const rows = treeRows(nodes, DEFAULT_TREE_VIEW);
    expect(rows.map((r) => [r.node.id, r.level, r.rank, r.siblings, r.open])).toEqual([
      ['a', 1, 1, 2, true],
      ['b', 2, 1, 2, true],
      ['c', 3, 1, 1, undefined],
      ['d', 2, 2, 2, undefined],
      ['e', 1, 2, 2, undefined],
    ]);
  });

  it('leaves out what is under a closed node', () => {
    const rows = treeRows(nodes, setOpen(DEFAULT_TREE_VIEW, 'a', false));
    expect(rows.map((r) => r.node.id)).toEqual(['a', 'e']);
  });
});

describe('rowsToDraw', () => {
  // 0: opens and closes, 1 to 100: nothing for the Tab key, 101: opens and closes.
  const rows = treeRows([node('a', leaves(100)), node('z', [node('last')])], DEFAULT_TREE_VIEW);

  it('gives the range, and the nearest lines the Tab key goes to on each side', () => {
    expect(rowsToDraw(rows, { first: 10, end: 13 }, [])).toEqual([0, 10, 11, 12, 101]);
  });

  it('keeps the lines asked for, with the ones the Tab key goes to around them', () => {
    expect(rowsToDraw(rows, { first: 0, end: 2 }, [50])).toEqual([0, 1, 50, 101]);
    expect(rowsToDraw(rows, { first: 40, end: 41 }, [101])).toEqual([0, 40, 101]);
  });

  it('stays within the list, scrolled past it or shortened', () => {
    expect(rowsToDraw(rows, { first: -20, end: 1 }, [])).toEqual([0, 101]);
    expect(rowsToDraw(rows, { first: 500, end: 600 }, [-1, 999])).toEqual([101]);
    expect(rowsToDraw([], { first: 0, end: 60 }, [])).toEqual([]);
  });
});
