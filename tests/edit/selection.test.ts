import { describe, expect, it } from 'vitest';
import { applyPatches, type Patch } from '../../src/edit/patch';
import { mapSelection } from '../../src/edit/selection';
import { buildOutline, type OutlineNode } from '../../src/model/outline';
import { loadYaml } from '../../src/yaml/load';

// ADR 0007: the selection follows its node through an edit (ids are usage paths).

const outline = (text: string) => buildOutline(loadYaml(text).doc);

function find(nodes: readonly OutlineNode[], pred: (n: OutlineNode) => boolean): OutlineNode {
  for (const n of nodes) {
    if (pred(n)) return n;
    const inner = n.children.length ? safeFind(n.children, pred) : undefined;
    if (inner) return inner;
  }
  throw new Error('not found');
}
function safeFind(nodes: readonly OutlineNode[], pred: (n: OutlineNode) => boolean) {
  try {
    return find(nodes, pred);
  } catch {
    return undefined;
  }
}

/** Apply patches, then map the selection of `label` (first match, or a predicate). */
function follow(text: string, patches: Patch[], select: (n: OutlineNode) => boolean) {
  const before = outline(text);
  const after = applyPatches(text, patches);
  const afterOutline = outline(after);
  const id = mapSelection(before, afterOutline, find(before, select).id, patches);
  return { id, node: id === null ? undefined : find(afterOutline, (n) => n.id === id) };
}

const TWO = '- entity: {name: a, primary: 0}\n- entity: {name: b, primary: 0}\n';

describe('mapSelection', () => {
  it('follows a node when an insertion above shifts its id (review repro)', () => {
    const r = follow(
      TWO,
      [{ start: 0, end: 0, insert: '- entity: {name: z, primary: 0}\n' }],
      (n) => n.label === 'b',
    );
    expect(r.node?.label).toBe('b');
    expect(r.id).toBe('2/entity');
  });

  it('keeps a node edited inside', () => {
    const at = TWO.indexOf('b,');
    const r = follow(TWO, [{ start: at, end: at + 1, insert: 'bravo' }], (n) => n.label === 'b');
    expect(r.node?.label).toBe('bravo');
  });

  it('drops a node that was deleted', () => {
    const at = TWO.indexOf('- entity: {name: b');
    const r = follow(TWO, [{ start: at, end: TWO.length, insert: '' }], (n) => n.label === 'b');
    expect(r.id).toBeNull();
  });

  it('does not move to the node that takes the place of a deleted one', () => {
    const three = TWO + '- entity: {name: c, primary: 0}\n';
    const start = three.indexOf('- entity: {name: b');
    const end = three.indexOf('- entity: {name: c');
    const r = follow(three, [{ start, end, insert: '' }], (n) => n.label === 'b');
    expect(r.id).toBeNull();
  });

  it('keeps the selected usage of a template (instances share one range)', () => {
    const text =
      '- template: &t {name: t, primary: 0, geometry: [{material: {virtual: {}}, cuboid: {size: [1, 1, 1]}}]}\n' +
      '- entity: {name: e1, primary: 0, children: [*t]}\n' +
      '- entity: {name: e2, primary: 0, children: [*t]}\n';
    const before = outline(text);
    const e2 = find(before, (n) => n.label === 'e2');
    const usage = e2.children[0];
    expect(usage?.viaAlias).toBe('t');
    const at = text.indexOf('- entity: {name: e1');
    const patches = [{ start: at, end: at, insert: '- sun: {dni: 1}\n' }];
    const afterOutline = outline(applyPatches(text, patches));
    const id = mapSelection(before, afterOutline, usage?.id ?? '', patches);
    const parent = afterOutline.find((n) => n.children.some((c) => c.id === id));
    expect(parent?.label).toBe('e2');
  });

  it('keeps a node typed at the very end of a file without a final newline', () => {
    const text = '- entity:\n    name: a\n    primary: 0\n- entity:\n    name: b\n    primary: 0';
    const r = follow(
      text,
      [{ start: text.length, end: text.length, insert: '1' }],
      (n) => n.label === 'b',
    );
    expect(r.node?.label).toBe('b');
  });

  it('returns null for an unknown id', () => {
    expect(mapSelection(outline(TWO), outline(TWO), 'nope', [])).toBeNull();
  });
});
