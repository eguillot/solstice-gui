import { describe, expect, it } from 'vitest';
import { isMap, parseDocument, type Document, type YAMLMap } from 'yaml';
import {
  addPolyclip,
  movePolyclip,
  readClipList,
  readVertices,
  removePolyclip,
  setVertex,
  writeVertices,
} from '../../src/edit/clips';
import { applyPatches, type Patch } from '../../src/edit/patch';
import { locate } from '../../src/model/locate';
import { readClips } from '../../src/schema/clip';
import { PARSE_OPTIONS } from '../../src/yaml/load';
import { getValue } from '../../src/yaml/nodes';

// spec: solstice-format.md#clip — polyclip lists edited as text patches.

const parse = (t: string) => parseDocument(t, PARSE_OPTIONS);
function mapAt(doc: Document, id: string): YAMLMap {
  const node = locate(doc, id)?.node;
  if (!isMap(node)) throw new Error(`no mapping at ${id}`);
  return node;
}
const OBJ = '0/geometry/0';
const PATH = ['plane', 'clip'];
function run(text: string, f: (doc: Document, base: YAMLMap) => Patch[]): string {
  const doc = parse(text);
  const out = applyPatches(text, f(doc, mapAt(doc, OBJ)));
  expect(parse(out).errors).toEqual([]);
  return out;
}
/** The polyclip mapping `i` of the plane at OBJ. */
function item(doc: Document, i: number): YAMLMap {
  const s = readClipList(mapAt(doc, OBJ), PATH, doc);
  const it = s.kind === 'list' ? s.items[i] : undefined;
  if (it?.kind !== 'map') throw new Error(`no polyclip ${i}`);
  return it.map;
}

const BLOCK =
  '- geometry:\n' +
  '    - plane:\n' +
  '        clip:\n' +
  '        - operation: AND\n' +
  '          circle: {radius: 2}   # outer\n' +
  '        - {operation: SUB, circle: {radius: 0.5}}\n' +
  '        slices: 4\n';
const FLOW = '- geometry:\n    - plane: {clip: [{operation: AND, circle: {radius: 2}}]}\n';

describe('readClipList', () => {
  it('reads items, contours, aliases and what it cannot edit', () => {
    const doc = parse(
      '- geometry:\n' +
        '    - plane:\n' +
        '        clip: [{operation: AND, vertices: [[0, 0], [1, 0], [0, 1]]}, *c, 3, {operation: SUB}]\n',
    );
    const s = readClipList(mapAt(doc, OBJ), PATH);
    expect(s.kind).toBe('list');
    if (s.kind !== 'list') return;
    expect(s.items.map((i) => (i.kind === 'map' ? (i.contour ?? 'none') : i.kind))).toEqual([
      'vertices',
      'alias',
      'invalid',
      'none',
    ]);
  });

  it('reports a list shared through an alias, unless editing all usages', () => {
    const text =
      '- clips: &c [{operation: AND, circle: {radius: 1}}]\n- geometry:\n    - plane: {clip: *c}\n';
    const doc = parse(text);
    const base = mapAt(doc, '1/geometry/0');
    expect(readClipList(base, PATH).kind).toBe('alias');
    expect(readClipList(base, PATH, doc).kind).toBe('list');
  });

  it('tells an absent list (hemisphere: the clip is optional)', () => {
    const doc = parse('- geometry:\n    - hemisphere: {radius: 1}\n');
    expect(readClipList(mapAt(doc, OBJ), ['hemisphere', 'clip']).kind).toBe('absent');
  });
});

describe('addPolyclip', () => {
  it('appends a block item at the dash column', () => {
    const out = run(BLOCK, (_, b) => addPolyclip(BLOCK, b, PATH, 'SUB'));
    expect(out).toBe(
      BLOCK.replace('{radius: 0.5}}\n', '{radius: 0.5}}\n        - {operation: SUB}\n'),
    );
  });

  it('appends to a flow list', () => {
    const out = run(FLOW, (_, b) => addPolyclip(FLOW, b, PATH, 'AND'));
    expect(out).toBe(FLOW.replace('}}]}', '}}, {operation: AND}]}'));
  });

  it('adds a missing list, and fills an empty one', () => {
    const t = '- geometry:\n    - hemisphere:\n        radius: 1\n';
    const out = run(t, (_, b) => addPolyclip(t, b, ['hemisphere', 'clip'], 'SUB'));
    expect(out).toBe(`${t}        clip: [{operation: SUB}]\n`);
    const e = '- geometry:\n    - plane: {clip: []}\n';
    expect(run(e, (_, b) => addPolyclip(e, b, PATH, 'AND'))).toBe(
      '- geometry:\n    - plane: {clip: [{operation: AND}]}\n',
    );
  });

  it('writes nothing invented: the new polyclip reports its missing contour', () => {
    const out = run(FLOW, (_, b) => addPolyclip(FLOW, b, PATH, 'SUB'));
    const doc = parse(out);
    const raw = getValue(mapAt(doc, OBJ).items[0]?.value as YAMLMap, 'clip');
    const r = readClips(doc, raw, 'plane');
    expect(r.diagnostics.map((d) => d.message)).toEqual([
      'plane: clip[1]: missing contour (`circle` or `vertices`)',
    ]);
  });

  it('refuses a list shared through an alias', () => {
    const t =
      '- clips: &c [{operation: AND, circle: {radius: 1}}]\n- geometry:\n    - plane: {clip: *c}\n';
    const doc = parse(t);
    expect(() => addPolyclip(t, mapAt(doc, '1/geometry/0'), PATH, 'AND')).toThrow(/\*c/);
  });
});

describe('removePolyclip', () => {
  it('removes a block item with its lines and comment', () => {
    const out = run(BLOCK, (_, b) => removePolyclip(BLOCK, b, PATH, 0));
    expect(out).toBe(
      '- geometry:\n    - plane:\n        clip:\n        - {operation: SUB, circle: {radius: 0.5}}\n        slices: 4\n',
    );
  });

  it('removes a flow item and its comma', () => {
    const t = '- geometry:\n    - plane: {clip: [{operation: AND}, {operation: SUB}, 7]}\n';
    expect(run(t, (_, b) => removePolyclip(t, b, PATH, 1))).toBe(
      '- geometry:\n    - plane: {clip: [{operation: AND}, 7]}\n',
    );
    expect(run(t, (_, b) => removePolyclip(t, b, PATH, 2))).toBe(
      '- geometry:\n    - plane: {clip: [{operation: AND}, {operation: SUB}]}\n',
    );
  });

  it('refuses the only polyclip and one that declares an anchor', () => {
    const doc = parse(FLOW);
    expect(() => removePolyclip(FLOW, mapAt(doc, OBJ), PATH, 0)).toThrow(/only/);
    const t =
      '- geometry:\n    - plane: {clip: [{operation: AND, vertices: &v [[0, 0], [1, 0], [0, 1]]}, {operation: SUB}]}\n';
    const d2 = parse(t);
    expect(() => removePolyclip(t, mapAt(d2, OBJ), PATH, 0)).toThrow(/&v/);
  });
});

describe('movePolyclip', () => {
  it('swaps two items, the order deciding what is clipped', () => {
    const out = run(BLOCK, (_, b) => movePolyclip(BLOCK, b, PATH, 1, -1));
    expect(out).toBe(
      '- geometry:\n' +
        '    - plane:\n' +
        '        clip:\n' +
        '        - {operation: SUB, circle: {radius: 0.5}}\n' +
        '        - operation: AND\n' +
        '          circle: {radius: 2}   # outer\n' +
        '        slices: 4\n',
    );
    // And back: the text is the original.
    expect(run(out, (_, b) => movePolyclip(out, b, PATH, 0, 1))).toBe(BLOCK);
  });

  it('moves a block item with its trailing comment', () => {
    const t =
      '- geometry:\n    - plane:\n        clip:\n        - {operation: AND}  # outer\n        - {operation: SUB}  # hole\n        slices: 4\n';
    expect(run(t, (_, b) => movePolyclip(t, b, PATH, 0, 1))).toBe(
      '- geometry:\n    - plane:\n        clip:\n        - {operation: SUB}  # hole\n        - {operation: AND}  # outer\n        slices: 4\n',
    );
  });

  it('refuses to move an anchor after its aliases', () => {
    const t =
      '- geometry:\n    - plane: {clip: [{operation: AND, vertices: &v [[0, 0], [1, 0], [0, 1]]}, {operation: SUB, vertices: *v}]}\n';
    const doc = parse(t);
    expect(() => movePolyclip(t, mapAt(doc, OBJ), PATH, 0, 1)).toThrow(/&v/);
  });
});

describe('vertices', () => {
  const T =
    '- geometry:\n    - plane: {clip: [{operation: AND, vertices: [[-1, -1], [1, -1], [1, 1]]}]}\n';
  it('reads rows as their texts', () => {
    const doc = parse(T);
    const s = readVertices(item(doc, 0));
    expect(s.kind === 'list' && s.rows).toEqual([
      ['-1', '-1'],
      ['1', '-1'],
      ['1', '1'],
    ]);
  });

  it('sets one coordinate in place', () => {
    const out = run(T, (doc) => setVertex(T, item(doc, 0), 2, 1, '2.5'));
    expect(out).toBe(T.replace('[1, 1]', '[1, 2.5]'));
  });

  it('rewrites a flow list, keeping its anchor', () => {
    const t = T.replace('vertices: [', 'vertices: &sq [');
    const out = run(t, (doc) =>
      writeVertices(t, item(doc, 0), [
        ['0', '0'],
        ['2', '0'],
        ['2', '2'],
        ['0', '2'],
      ]),
    );
    expect(out).toContain('vertices: &sq [[0, 0], [2, 0], [2, 2], [0, 2]]}');
  });

  it('rewrites a block list in block style', () => {
    const t =
      '- geometry:\n    - plane:\n        clip:\n        - operation: AND\n          vertices:\n          - [0, 0]\n          - [1, 0]\n          - [0, 1]\n';
    const out = run(t, (doc) =>
      writeVertices(t, item(doc, 0), [
        ['0', '0'],
        ['1', '0'],
        ['1', '1'],
        ['0', '1'],
      ]),
    );
    expect(out).toBe(t.replace('- [0, 1]\n', '- [1, 1]\n          - [0, 1]\n'));
  });

  it('fills a new `vertices: []`', () => {
    const t = '- geometry:\n    - plane: {clip: [{operation: AND, vertices: []}]}\n';
    const out = run(t, (doc) => writeVertices(t, item(doc, 0), [['0', '0']]));
    expect(out).toBe(t.replace('[]', '[[0, 0]]'));
  });

  it('reports a list shared through an alias, and edits it for every usage', () => {
    const t =
      '- geometry:\n    - plane: {clip: [{operation: AND, vertices: &v [[0, 0], [1, 0], [0, 1]]}, {operation: SUB, vertices: *v}]}\n';
    const doc = parse(t);
    expect(readVertices(item(doc, 1)).kind).toBe('alias');
    const out = run(t, (d) => setVertex(t, item(d, 1), 0, 0, '0.5', d));
    expect(out).toBe(t.replace('[[0, 0]', '[[0.5, 0]'));
  });
});
