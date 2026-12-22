import { parseDocument } from 'yaml';
import { describe, expect, it } from 'vitest';
import { duplicateEntity, nextName, removeEntity } from '../../src/edit/entities';
import { applyPatches } from '../../src/edit/patch';
import { buildOutline, findNode } from '../../src/model/outline';
import { buildSceneModel } from '../../src/model/scene';
import { PARSE_OPTIONS } from '../../src/yaml/load';
import { LARGE_SCENE_TIMEOUT, maxCases, readExample } from '../helpers';

const parse = (text: string) => parseDocument(text, PARSE_OPTIONS);
const js = (text: string): unknown => {
  const doc = parse(text);
  expect(doc.errors).toEqual([]);
  return doc.toJS({ maxAliasCount: -1 });
};
const duplicate = (text: string, id: string) => {
  const r = duplicateEntity(text, parse(text), id);
  return { text: applyPatches(text, r.patches), id: r.id };
};
const remove = (text: string, id: string) =>
  applyPatches(text, removeEntity(text, parse(text), id));

describe('nextName', () => {
  it.each([
    ['tower', [], 'tower_2'],
    ['tower', ['tower_2'], 'tower_3'],
    ['H1', ['H2'], 'H3'],
    ['h09', [], 'h10'],
    ['h01', [], 'h02'],
  ])('%s', (name, taken, next) => expect(nextName(name, new Set(taken))).toBe(next));
});

// spec: solstice-format.md#entity — names are unique among siblings.
describe('duplicateEntity', () => {
  it('copies a top-level entity after itself, comments included', () => {
    const text =
      '- entity:  # one\n    name: a  # its name\n    children:\n    - name: b\n\n# next\n- entity: {name: a_2}\n';
    const r = duplicate(text, '0/entity');
    expect(r.id).toBe('1/entity');
    expect(r.text).toBe(
      '- entity:  # one\n    name: a  # its name\n    children:\n    - name: b\n' +
        '- entity:  # one\n    name: a_3  # its name\n    children:\n    - name: b\n\n# next\n- entity: {name: a_2}\n',
    );
  });

  it('copies a child in a block and in a flow list', () => {
    expect(
      duplicate('- entity:\n    name: a\n    children:\n    - name: "b"', '0/entity/children/0')
        .text,
    ).toBe('- entity:\n    name: a\n    children:\n    - name: "b"\n    - name: "b_2"\n'.trimEnd());
    expect(
      duplicate('- entity: {name: a, children: [{name: b}, {name: c}]}\n', '0/entity/children/0')
        .text,
    ).toBe('- entity: {name: a, children: [{name: b}, {name: b_2}, {name: c}]}\n');
  });

  it('keeps CRLF line endings', () => {
    expect(duplicate('- entity:\r\n    name: a', '0/entity').text).toBe(
      '- entity:\r\n    name: a\r\n- entity:\r\n    name: a_2',
    );
  });

  it('leaves the anchors to the original', () => {
    const text =
      '- entity: &e\n    name: a\n    geometry: &g\n    - material: &m {virtual: }\n      sphere: {radius: 1}\n    primary: 0\n- geometry: *g\n';
    const r = duplicate(text, '0/entity').text;
    expect(r.match(/&/g)).toHaveLength(3);
    expect(r).toContain('- entity:\n    name: a_2\n    geometry:\n    - material: {virtual: }\n');
  });

  it('gives a template a new anchor and keeps its name', () => {
    const text = '- template: &t\n    name: x\n- entity: {name: a, children: [*t]}\n';
    const r = duplicate(text, '0/template');
    expect(r.text).toBe(
      '- template: &t\n    name: x\n- template: &t_2\n    name: x\n- entity: {name: a, children: [*t]}\n',
    );
    expect(r.id).toBe('1/template');
  });

  it('refuses an instance, whose name is its template’s', () => {
    const text = '- template: &t {name: x}\n- entity: {name: a, children: [*t]}\n';
    expect(() => duplicate(text, '1/entity/children/0')).toThrow(/same name/);
  });

  it('refuses when an alias of the copy would name another anchor', () => {
    const text =
      '- material: &m {virtual: }\n- entity:\n    name: a\n    primary: 0\n    geometry:\n    - material: *m\n      sphere: {radius: &m 1}\n';
    expect(() => duplicate(text, '1/entity')).toThrow(/redefined/);
  });
});

describe('removeEntity', () => {
  it('removes the lines of an entity, not the comments around', () => {
    const text = '- sun: {dni: 1}\n# a\n- entity:\n    name: a  # x\n# b\n- entity: {name: b}\n';
    expect(remove(text, '1/entity')).toBe('- sun: {dni: 1}\n# a\n# b\n- entity: {name: b}\n');
    expect(remove(text, '2/entity')).toBe(
      '- sun: {dni: 1}\n# a\n- entity:\n    name: a  # x\n# b\n',
    );
  });

  it('removes an instance only, and `children` with the last child', () => {
    const text = '- template: &t {name: x}\n- entity: {name: a, children: [*t, {name: b}]}\n';
    const one = remove(text, '1/entity/children/0');
    expect(one).toBe('- template: &t {name: x}\n- entity: {name: a, children: [{name: b}]}\n');
    expect(remove(text, '1/entity/children/1')).toContain('children: [*t]}');
    expect(remove(one, '1/entity/children/0')).toContain('- entity: {name: a}\n');
  });

  it('refuses what an alias elsewhere uses, unless both go', () => {
    const text =
      '- template: &t {name: x}\n- entity: {name: a, children: [*t]}\n- entity: {name: b, children: [*t]}\n';
    expect(() => remove(text, '0/template')).toThrow('*t (2 times)');
    expect(
      remove('- sun: {dni: 1}\n- entity: {name: &n a, children: [{name: *n}]}\n', '1/entity'),
    ).toBe('- sun: {dni: 1}\n');
  });

  it('refuses the only item of the file', () => {
    expect(() => remove('- entity: {name: a}\n', '0/entity')).toThrow('only item');
  });

  it('finds the dash of an anchored item', () => {
    const text =
      '- entity:\n    name: a\n    children:\n    - &x-y\n      name: b\n    - name: c\n';
    expect(remove(text, '0/entity/children/0')).toBe(
      '- entity:\n    name: a\n    children:\n    - name: c\n',
    );
  });
});

// On the demo scenes: a duplicate is valid and equal to the original but for
// its name, and removing it gives the original text back.
describe('on the examples', () => {
  it.each(['heliostat-field.yaml', 'quadrics.yaml', 'microsolr.yaml', 'linear-fresnel.yaml'])(
    '%s',
    (file) => {
      const text = readExample(file);
      const before = js(text) as Record<string, object>[];
      const errors = (t: string) =>
        buildSceneModel(parse(t)).diagnostics.filter((d) => d.severity === 'error');
      const top = buildOutline(parse(text)).filter(
        (n) => (n.kind === 'entity' || n.kind === 'template') && !n.viaAlias,
      );
      expect(top.length).toBeGreaterThan(0);
      const known = errors(text);
      for (const n of top.slice(0, maxCases(text) / 2)) {
        const r = duplicate(text, n.id);
        const after = js(r.text) as Record<string, object>[];
        const i = Number(n.id.split('/')[0]);
        const strip = (o: unknown) => JSON.stringify(o).replace(/"name":"[^"]*"/, '');
        expect(strip(after[i + 1])).toBe(strip(before[i]));
        expect(findNode(buildOutline(parse(r.text)), r.id)?.kind).toBe(n.kind);
        expect(errors(r.text)).toEqual(known);
        expect(remove(r.text, r.id)).toBe(text);
      }
    },
    LARGE_SCENE_TIMEOUT,
  );
});
