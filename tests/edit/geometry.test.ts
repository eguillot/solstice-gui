import { isMap, parseDocument } from 'yaml';
import { describe, expect, it } from 'vitest';
import { duplicateEntity, removeEntity } from '../../src/edit/entities';
import { addObject, duplicateObject, removeGeometry, removeObject } from '../../src/edit/geometry';
import { applyPatches } from '../../src/edit/patch';
import { setValue, sharedFor } from '../../src/edit/shared';
import { switchKind } from '../../src/edit/structure';
import { locate } from '../../src/model/locate';
import { buildOutline, findNode, SHAPE_KEYS } from '../../src/model/outline';
import { buildSceneModel } from '../../src/model/scene';
import { formSections } from '../../src/schema/forms';
import { PARSE_OPTIONS } from '../../src/yaml/load';
import { readExample } from '../helpers';

const parse = (text: string) => {
  const doc = parseDocument(text, PARSE_OPTIONS);
  expect(doc.errors).toEqual([]);
  return doc;
};
const add = (text: string, owner: string, shape = 'sphere') => {
  const r = addObject(text, parse(text), owner, shape);
  const after = applyPatches(text, r.patches);
  expect(findNode(buildOutline(parse(after)), r.id)?.label).toBe(shape);
  return after;
};
const removeObj = (text: string, id: string) =>
  applyPatches(text, removeObject(text, parse(text), id));
const objectAt = (text: string, id: string) => {
  const doc = parse(text);
  const node = locate(doc, id)?.node;
  if (!isMap(node)) throw new Error('no object');
  return { doc, node };
};
const material = (text: string, id: string, value: string) => {
  const { doc, node } = objectAt(text, id);
  const after = applyPatches(text, setValue(text, doc, node, 'material', value));
  parse(after);
  return after;
};

// spec: solstice-format.md#geometry — a list of objects.
describe('addObject', () => {
  it('adds the geometry of an entity, then a second object', () => {
    const one = add('- entity:\n    name: a\n', '0/entity');
    expect(one).toBe('- entity:\n    name: a\n    geometry:\n    - sphere: {}\n');
    expect(add(one, '0/entity', 'cuboid')).toBe(`${one}    - cuboid: {}\n`);
    expect(add('- entity: {name: a}\n', '0/entity')).toBe(
      '- entity: {name: a, geometry: [{sphere: {}}]}\n',
    );
  });

  it('adds to a top-level geometry', () => {
    expect(add('- geometry: &g\n  - sphere: {radius: 1}\n- sun: {dni: 1}\n', '0')).toBe(
      '- geometry: &g\n  - sphere: {radius: 1}\n  - sphere: {}\n- sun: {dni: 1}\n',
    );
  });

  it('refuses an entity that holds a pivot', () => {
    expect(() =>
      add('- entity: {name: a, x_pivot: {target: {position: [0, 0, 1]}}}\n', '0/entity'),
    ).toThrow('not both');
  });

  it('reports what is left to fill in, for every shape', () => {
    for (const shape of SHAPE_KEYS) {
      const text = add('- sun: {dni: 1}\n- entity: {name: a}\n', '1/entity', shape);
      const messages = buildSceneModel(parse(text)).diagnostics.map((d) => d.message);
      expect(messages).toContain(`a ${shape}: missing required \`material\``);
      expect(messages.some((m) => m.includes('primary'))).toBe(true);
    }
  });
});

describe('duplicate and remove objects', () => {
  const text =
    '- entity:\n    name: a\n    primary: 0\n    geometry:\n    - sphere: {radius: &r 1}  # s\n      material: {virtual: }\n    - cuboid: {size: [1, 1, 1]}\n      material: {virtual: }\n';

  it('copies an object after itself, without its anchors', () => {
    const r = duplicateObject(text, parse(text), '0/entity/geometry/0');
    const after = applyPatches(text, r.patches);
    expect(r.id).toBe('0/entity/geometry/1');
    expect(after).toContain(
      '    - sphere: {radius: &r 1}  # s\n      material: {virtual: }\n    - sphere: {radius: 1}  # s\n      material: {virtual: }\n    - cuboid',
    );
    expect(removeObj(after, r.id)).toBe(text);
  });

  // spec: solstice-format.md#entity — `primary` is forbidden without a geometry.
  it('takes the geometry and `primary` along with the last object', () => {
    const one = removeObj(text, '0/entity/geometry/0');
    expect(one).not.toContain('sphere');
    expect(removeObj(one, '0/entity/geometry/0')).toBe('- entity:\n    name: a\n');
    const flow = '- entity: {name: a, primary: 0, geometry: [{sphere: {radius: 1}}]}\n';
    expect(removeObj(flow, '0/entity/geometry/0')).toBe('- entity: {name: a}\n');
  });

  it('takes `primary` along when it is written after the geometry', () => {
    const block =
      '- entity:\n    name: a\n    geometry:\n    - sphere: {radius: 1}\n    primary: 1\n    transform: {translation: [1, 2, 3]}\n';
    expect(removeObj(block, '0/entity/geometry/0')).toBe(
      '- entity:\n    name: a\n    transform: {translation: [1, 2, 3]}\n',
    );
    for (const flow of [
      '- entity: {name: a, geometry: [{sphere: {radius: 1}}], primary: 1}\n',
      '- entity: {geometry: [{sphere: {radius: 1}}], primary: 1, name: a}\n',
    ]) {
      expect(removeObj(flow, '0/entity/geometry/0')).toBe('- entity: {name: a}\n');
    }
  });

  it('removes the geometry of an entity, not the shared one it names', () => {
    const shared =
      '- geometry: &g\n  - sphere: {radius: 1}\n- entity: {name: a, primary: 0, geometry: *g}\n';
    expect(applyPatches(shared, removeGeometry(shared, parse(shared), '1/entity'))).toBe(
      '- geometry: &g\n  - sphere: {radius: 1}\n- entity: {name: a}\n',
    );
    expect(() => removeObj(shared, '0/geometry/0')).toThrow('only object');
    expect(() => removeObj(shared, '1/entity/geometry/0')).toThrow('shared geometry');
    expect(() => removeEntity(shared, parse(shared), '0/geometry')).toThrow('*g (1 time)');
    const copy = duplicateEntity(shared, parse(shared), '0/geometry');
    expect(applyPatches(shared, copy.patches)).toContain('- geometry: &g_2\n');
  });
});

describe('material of an object', () => {
  const text =
    '- material: &m {virtual: }\n- entity:\n    name: a\n    primary: 0\n    geometry:\n    - sphere: {radius: 1}\n- material: &late {virtual: }\n';
  const id = '1/entity/geometry/0';

  it('offers the materials defined before', () => {
    const { doc, node } = objectAt(text, id);
    expect(sharedFor(text, doc, node, 'material', 'material')).toEqual(['m']);
  });

  it('adds, changes and keeps the rest', () => {
    const one = material(text, id, '*m');
    expect(one).toContain('    - sphere: {radius: 1}\n      material: *m\n- material: &late');
    expect(material(one, id, '*m')).toBe(one);
    const own = material(one, id, '{matte: {}}');
    expect(own).toContain('      material: {matte: {}}\n- material');
    const block = one.replace(
      'material: *m',
      'material:  # c\n        front: {virtual: }\n        back: {virtual: }  # d',
    );
    // The comments inside the old material go with it, not the one after it.
    const after = '- material: &late';
    expect(material(block.replace(after, `# next\n${after}`), id, '*m')).toBe(
      one.replace(after, `# next\n${after}`),
    );
  });

  it('refuses to drop an anchor used elsewhere', () => {
    const used =
      '- entity: {name: a, primary: 0, geometry: [{sphere: {radius: 1}, material: &x {virtual: }}, {sphere: {radius: 2}, material: *x}]}\n';
    expect(() => material(used, '0/entity/geometry/0', '{matte: {}}')).toThrow('*x (1 time)');
    expect(material(used, '0/entity/geometry/1', '{matte: {}}')).toContain(
      'material: {matte: {}}}]}',
    );
  });
});

// spec: solstice-format.md#clip — the same list on every quadric.
it('switches the shape of an object, keeping its clip and its material', () => {
  const text =
    '- entity:\n    name: a\n    primary: 0\n    geometry:\n    - plane:\n        clip:\n        - {operation: AND, circle: {radius: 1}}\n      material: {virtual: }\n';
  const to = (before: string, shape: string) => {
    const { doc, node } = objectAt(before, '0/entity/geometry/0');
    const choice = formSections('object', node, doc, '0/entity/geometry/0').find(
      (s) => s.choice?.label === 'shape',
    )?.choice;
    const from = choice?.current;
    if (!choice || !from) throw new Error('no shape');
    const after = applyPatches(
      before,
      switchKind(before, node, {
        path: choice.path,
        from,
        to: shape,
        carry: choice.carry(from, shape),
        empty: choice.empty(shape),
      }),
    );
    expect(objectAt(after, '0/entity/geometry/0').node.has(shape)).toBe(true);
    return after;
  };
  expect(to(text, 'parabol')).toBe(text.replace('plane:', 'parabol:'));
  const cuboid = to(text, 'cuboid');
  expect(cuboid).not.toContain('clip');
  expect(cuboid).toContain('material: {virtual: }');
});

it('builds a valid scene from nothing but a sun and a material', () => {
  let text = '- sun: {dni: 1}\n- material: &m {virtual: }\n- entity: {name: a}\n';
  text = add(text, '2/entity');
  text = material(text, '2/entity/geometry/0', '*m');
  text = text
    .replace('sphere: {}', 'sphere: {radius: 1}')
    .replace('name: a', 'name: a, primary: 0');
  expect(buildSceneModel(parse(text)).diagnostics).toEqual([]);
});

it('gives each example back when a duplicated object is removed', () => {
  for (const file of ['heliostat-field.yaml', 'quadrics.yaml', 'microsolr.yaml']) {
    const text = readExample(file);
    const doc = parse(text);
    for (const top of buildOutline(doc)) {
      const id = top.kind === 'geometry' ? `${top.id}/0` : `${top.id}/geometry/0`;
      if (locate(doc, id)?.viaAliases.length !== 0) continue;
      const r = duplicateObject(text, doc, id);
      const after = applyPatches(text, r.patches);
      expect(removeObj(after, r.id), `${file} ${id}`).toBe(text);
    }
  }
});
