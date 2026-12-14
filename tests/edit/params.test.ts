import { describe, expect, it } from 'vitest';
import { isMap, parseDocument, type YAMLMap } from 'yaml';
import { readField, setField } from '../../src/edit/params';
import { applyPatches } from '../../src/edit/patch';
import { locate } from '../../src/model/locate';
import { PARSE_OPTIONS } from '../../src/yaml/load';
import { CUBOID, CYLINDER, STL } from '../../src/schema/shapes';
import { TRANSFORM } from '../../src/schema/transform';
import type { ParamSchema, ParamSpec } from '../../src/schema/params';

function param(schema: ParamSchema, key: string): ParamSpec {
  const p = schema[key];
  if (!p) throw new Error(`no parameter ${key}`);
  return p;
}
const translation = param(TRANSFORM, 'translation');
const rotation = param(TRANSFORM, 'rotation');

function at(text: string, id: string): YAMLMap {
  const doc = parseDocument(text, PARSE_OPTIONS);
  const node = locate(doc, id)?.node;
  if (!isMap(node)) throw new Error(`no mapping at ${id}`);
  return node;
}

function edit(text: string, id: string, path: string[], spec = translation, texts: string[]) {
  const patches = setField(text, at(text, id), path, spec, texts);
  return applyPatches(text, patches);
}

const ENTITY = `- entity:
    name: a
    transform: { translation: [1, 2.0, 3], rotation: [0, 0, 90] }  # pose
    geometry:
      - cuboid: { size: [1, 1, 1] }
`;

describe('readField', () => {
  it('reads component texts as written', () => {
    expect(readField(at(ENTITY, '0/entity'), ['transform', 'translation'], translation)).toEqual({
      kind: 'value',
      texts: ['1', '2.0', '3'],
    });
  });
  it('reports absent keys and absent parent mappings', () => {
    const text = '- entity:\n    name: a\n';
    expect(readField(at(text, '0/entity'), ['transform', 'rotation'], rotation).kind).toBe(
      'absent',
    );
  });
  it('reports a wrong shape as invalid', () => {
    const text = '- entity: { name: a, transform: { translation: [1, 2] } }\n';
    expect(readField(at(text, '0/entity'), ['transform', 'translation'], translation).kind).toBe(
      'invalid',
    );
  });
  it('reports an aliased value', () => {
    const text =
      '- entity: { name: a, transform: { translation: &t [1, 2, 3] } }\n- entity: { name: b, transform: { translation: *t } }\n';
    expect(
      readField(at(text, '1/entity'), ['transform', 'translation'], translation),
    ).toMatchObject({ kind: 'alias', alias: 't' });
  });
  it('follows aliases when editing for all', () => {
    const text =
      '- entity: { name: a, transform: { translation: &t [1, 2, 3] } }\n- entity: { name: b, transform: { translation: *t } }\n';
    const doc = parseDocument(text, PARSE_OPTIONS);
    const b = locate(doc, '1/entity')?.node as YAMLMap;
    expect(readField(b, ['transform', 'translation'], translation, doc)).toEqual({
      kind: 'value',
      texts: ['1', '2', '3'],
    });
  });
});

describe('setField', () => {
  it('patches only the changed component, keeping the others and the comment', () => {
    const out = edit(ENTITY, '0/entity', ['transform', 'translation'], translation, [
      '1',
      '2.0',
      '-4.5',
    ]);
    expect(out).toBe(ENTITY.replace('[1, 2.0, 3]', '[1, 2.0, -4.5]'));
  });

  it('patches several components in one step', () => {
    const out = edit(ENTITY, '0/entity', ['transform', 'rotation'], rotation, ['10', '0', '45']);
    expect(out).toBe(ENTITY.replace('[0, 0, 90]', '[10, 0, 45]'));
  });

  it('returns no patch when nothing changed', () => {
    const map = at(ENTITY, '0/entity');
    expect(
      setField(ENTITY, map, ['transform', 'translation'], translation, ['1', '2.0', '3']),
    ).toEqual([]);
  });

  it('patches block sequences item by item', () => {
    const text =
      '- entity:\n    name: a\n    transform:\n      translation:\n        - 1\n        - 2\n        - 3\n';
    const out = edit(text, '0/entity', ['transform', 'translation'], translation, ['1', '5', '3']);
    expect(out).toBe(text.replace('- 2', '- 5'));
  });

  it('patches a scalar in place', () => {
    const text = '- geometry:\n    - cylinder:\n        height: 2   # m\n        radius: 0.5\n';
    const out = edit(text, '0/geometry/0', ['cylinder', 'height'], param(CYLINDER, 'height'), [
      '3.25',
    ]);
    expect(out).toBe(text.replace('height: 2 ', 'height: 3.25 '));
  });

  it('inserts a missing key in a block mapping, at the key column', () => {
    const text =
      '- geometry:\n    - cylinder:\n        height: 2\n        radius: 0.5 # r\n- sun: { dni: 1 }\n';
    const out = edit(text, '0/geometry/0', ['cylinder', 'slices'], param(CYLINDER, 'slices'), [
      '32',
    ]);
    expect(out).toBe(text.replace('radius: 0.5 # r\n', 'radius: 0.5 # r\n        slices: 32\n'));
  });

  it('inserts a missing key in a flow mapping', () => {
    const text = '- entity: { name: a, transform: { rotation: [0, 0, 1] } }\n';
    const out = edit(text, '0/entity', ['transform', 'translation'], translation, ['1', '2', '3']);
    expect(out).toBe(
      '- entity: { name: a, transform: { rotation: [0, 0, 1], translation: [1, 2, 3] } }\n',
    );
  });

  it('inserts a missing parent mapping as a flow mapping', () => {
    const text = '- entity:\n    name: a\n    children: []\n';
    const out = edit(text, '0/entity', ['transform', 'rotation'], rotation, ['0', '0', '30']);
    expect(out).toBe(
      '- entity:\n    name: a\n    children: []\n    transform: { rotation: [0, 0, 30] }\n',
    );
  });

  it('keeps CRLF line endings and a missing final newline', () => {
    const text = '- entity:\r\n    name: a';
    const out = edit(text, '0/entity', ['transform', 'translation'], translation, ['0', '0', '1']);
    expect(out).toBe('- entity:\r\n    name: a\r\n    transform: { translation: [0, 0, 1] }');
  });

  it('fills an empty value after its colon', () => {
    const text = '- entity:\n    name: a\n    transform:\n';
    const out = edit(text, '0/entity', ['transform', 'translation'], translation, ['1', '1', '1']);
    expect(out).toBe('- entity:\n    name: a\n    transform: { translation: [1, 1, 1] }\n');
  });

  it('rewrites a value of the wrong shape whole', () => {
    const text = '- geometry:\n    - cuboid: { size: [1, 2] }\n';
    const out = edit(text, '0/geometry/0', ['cuboid', 'size'], param(CUBOID, 'size'), [
      '1',
      '2',
      '3',
    ]);
    expect(out).toBe('- geometry:\n    - cuboid: { size: [1, 2, 3] }\n');
  });

  it('quotes a string that would split a flow mapping, so the path reads back whole', () => {
    // `{path: room,v2.stl}` would read as `path: room` plus a key `v2.stl`.
    const text = '- geometry:\n    - stl: {path: room.stl}\n';
    const path = param(STL, 'path');
    for (const typed of ['room,v2.stl', 'a[1].stl', 'x}.stl', 'mesh/part 1.stl']) {
      const out = edit(text, '0/geometry/0', ['stl', 'path'], path, [typed]);
      const doc = parseDocument(out, PARSE_OPTIONS);
      expect(doc.errors).toEqual([]);
      expect(doc.toJS()).toEqual([{ geometry: [{ stl: { path: typed } }] }]);
    }
    expect(edit(text, '0/geometry/0', ['stl', 'path'], path, ['room,v2.stl'])).toBe(
      '- geometry:\n    - stl: {path: "room,v2.stl"}\n',
    );
    expect(edit(text, '0/geometry/0', ['stl', 'path'], path, ['mesh/part 1.stl'])).toBe(
      '- geometry:\n    - stl: {path: mesh/part 1.stl}\n',
    );
  });

  it('keeps a string plain in a block mapping, and keeps its quotes', () => {
    const path = param(STL, 'path');
    const block = '- geometry:\n    - stl:\n        path: room.stl\n';
    expect(edit(block, '0/geometry/0', ['stl', 'path'], path, ['room,v2.stl'])).toBe(
      block.replace('room.stl', 'room,v2.stl'),
    );
    const quoted = "- geometry:\n    - stl: {path: 'room.stl'}\n";
    expect(edit(quoted, '0/geometry/0', ['stl', 'path'], path, ["it's.stl"])).toBe(
      "- geometry:\n    - stl: {path: 'it''s.stl'}\n",
    );
  });

  it('inserts a missing string key quoted when a flow mapping needs it', () => {
    const text = '- geometry:\n    - stl: {}\n';
    const out = edit(text, '0/geometry/0', ['stl', 'path'], param(STL, 'path'), ['a,b.stl']);
    expect(out).toBe('- geometry:\n    - stl: { path: "a,b.stl" }\n');
    expect(parseDocument(out, PARSE_OPTIONS).toJS()).toEqual([
      { geometry: [{ stl: { path: 'a,b.stl' } }] },
    ]);
  });

  it('refuses a value shared through an alias', () => {
    const text =
      '- entity: { name: a, transform: { translation: &t [1, 2, 3] } }\n- entity: { name: b, transform: { translation: *t } }\n';
    expect(() =>
      setField(text, at(text, '1/entity'), ['transform', 'translation'], translation, [
        '0',
        '0',
        '0',
      ]),
    ).toThrow(/\*t/);
  });

  it('edits the anchored text for all usages when asked', () => {
    const text =
      '- entity: { name: a, transform: { translation: &t [1, 2, 3] } }\n- entity: { name: b, transform: { translation: *t } }\n';
    const doc = parseDocument(text, PARSE_OPTIONS);
    const b = locate(doc, '1/entity')?.node as YAMLMap;
    const patches = setField(
      text,
      b,
      ['transform', 'translation'],
      translation,
      ['1', '5', '3'],
      doc,
    );
    expect(applyPatches(text, patches)).toBe(text.replace('[1, 2, 3]', '[1, 5, 3]'));
  });

  it('edits through aliased components and mappings for all', () => {
    const text =
      '- x: &one 1\n- y: &tr { rotation: [*one, 0, 0] }\n- entity: { name: a, transform: *tr }\n';
    const doc = parseDocument(text, PARSE_OPTIONS);
    const e = locate(doc, '2/entity')?.node as YAMLMap;
    const out = applyPatches(
      text,
      setField(text, e, ['transform', 'rotation'], rotation, ['2', '0', '9'], doc),
    );
    expect(out).toBe(
      '- x: &one 2\n- y: &tr { rotation: [*one, 0, 9] }\n- entity: { name: a, transform: *tr }\n',
    );
    const inserted = applyPatches(
      text,
      setField(text, e, ['transform', 'translation'], translation, ['0', '0', '1'], doc),
    );
    expect(inserted).toContain('&tr { rotation: [*one, 0, 0], translation: [0, 0, 1] }');
  });

  it('produces YAML whose value reads back', () => {
    const out = edit(ENTITY, '0/entity', ['transform', 'translation'], translation, [
      '7',
      '8',
      '9',
    ]);
    const doc = parseDocument(out, PARSE_OPTIONS);
    expect(doc.errors).toEqual([]);
    expect(readField(at(out, '0/entity'), ['transform', 'translation'], translation)).toEqual({
      kind: 'value',
      texts: ['7', '8', '9'],
    });
  });
});
