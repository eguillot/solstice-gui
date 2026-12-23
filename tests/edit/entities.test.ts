import { parseDocument } from 'yaml';
import { describe, expect, it } from 'vitest';
import {
  addEntity,
  duplicateEntity,
  nextName,
  removeEntity,
  templatesFor,
} from '../../src/edit/entities';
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

const add = (text: string, parent?: string, template?: string) => {
  const r = addEntity(text, parse(text), parent, template);
  const after = applyPatches(text, r.patches);
  js(after);
  expect(findNode(buildOutline(parse(after)), r.id)?.kind).toBe('entity');
  return after;
};

// spec: solstice-format.md#entity — an entity may hold nothing but its name.
describe('addEntity', () => {
  it('adds a top-level entity at the end, with a free name', () => {
    expect(add('- sun: {dni: 1}  # s\n# end\n')).toBe(
      '- sun: {dni: 1}  # s\n- entity:\n    name: entity_1\n# end\n',
    );
    expect(add('- entity: {name: entity_1}\r\n- sun: {dni: 1}')).toBe(
      '- entity: {name: entity_1}\r\n- sun: {dni: 1}\r\n- entity:\r\n    name: entity_2',
    );
    expect(add('[{sun: {dni: 1}}]\n')).toBe('[{sun: {dni: 1}}, {entity: {name: entity_1}}]\n');
  });

  it('adds a child in the style of the list, or a new list', () => {
    const e = '- entity:\n    name: a\n';
    const one = add(e, '0/entity');
    expect(one).toBe(`${e}    children:\n    - name: entity_1\n`);
    expect(add(one, '0/entity')).toBe(`${one}    - name: entity_2\n`);
    expect(add(one, '0/entity/children/0')).toBe(`${one}      children:\n      - name: entity_1\n`);
    expect(add('- entity: {name: a}\n', '0/entity')).toBe(
      '- entity: {name: a, children: [{name: entity_1}]}\n',
    );
    expect(add('- entity: {name: a, children: []}\n', '0/entity')).toBe(
      '- entity: {name: a, children: [{name: entity_1}]}\n',
    );
    expect(add('- entity: {name: a, children: [{name: b}]}\n', '0/entity')).toBe(
      '- entity: {name: a, children: [{name: b}, {name: entity_1}]}\n',
    );
    expect(add(`${e}    children:\n`, '0/entity')).toBe(`${e}    children: [{name: entity_1}]\n`);
  });

  it('holds an instance of a template in an entity of its own', () => {
    const text = '- template: &t {name: x}\n- entity: {name: t_1}\n';
    expect(add(text, undefined, 't')).toBe(`${text}- entity:\n    name: t_2\n    children: [*t]\n`);
    expect(add(text, '1/entity', 't')).toContain(
      '{name: t_1, children: [{name: t_1, children: [*t]}]}',
    );
  });

  it('offers only the templates defined before, not the one being edited', () => {
    const text =
      '- template: &a {name: a}\n- entity: {name: e}\n- template: &b\n    name: b\n- template: {name: no_anchor}\n';
    const offered = (id?: string) => templatesFor(text, parse(text), id);
    expect(offered()).toEqual(['a', 'b']);
    expect(offered('1/entity')).toEqual(['a']);
    expect(offered('2/template')).toEqual(['a']);
    expect(offered('0/template')).toEqual([]);
    expect(() => add(text, '2/template', 'b')).toThrow('not a template defined before');
  });

  // Review #73: the slot is then at the very end of the template's range.
  it('never offers a block template to itself', () => {
    const block = '- template: &t\n    name: p\n    children:\n    - name: c\n';
    const offered = (text: string, id?: string) => templatesFor(text, parse(text), id);
    for (const text of [block, `${block}- entity: {name: e}\n`]) {
      expect(offered(text, '0/template')).toEqual([]);
      expect(offered(text, '0/template/children/0')).toEqual([]);
      expect(() => add(text, '0/template', 't')).toThrow('not a template defined before');
    }
    // As the last item, it is still offered to the top level.
    expect(offered(block)).toEqual(['t']);
    // Reached through an instance ("edit all usages"), the text is the template's.
    expect(offered(`${block}- entity: {name: e, children: [*t]}\n`, '1/entity/children/0')).toEqual(
      [],
    );

    const field = readExample('heliostat-field.yaml');
    const id = buildOutline(parse(field)).find((n) => n.kind === 'template')?.id;
    expect(offered(field, id)).toEqual([]);
    expect(offered(field)).toEqual(['heliostat']);
  });

  it('does not offer a template whose anchor was redefined', () => {
    const text = '- template: &t {name: x}\n- material: &t {virtual: }\n';
    expect(templatesFor(text, parse(text))).toEqual([]);
  });

  it('refuses a `children` that is not a list', () => {
    expect(() => add('- entity: {name: a, children: 3}\n', '0/entity')).toThrow('not a list');
  });

  it('adds nothing to report to the examples', () => {
    for (const file of ['heliostat-field.yaml', 'microsolr.yaml']) {
      const text = readExample(file);
      const before = buildSceneModel(parse(text)).diagnostics;
      for (const t of [undefined, ...templatesFor(text, parse(text))]) {
        const after = add(text, undefined, t);
        expect(
          buildSceneModel(parse(after)).diagnostics.filter((d) => d.severity === 'error'),
        ).toEqual(before.filter((d) => d.severity === 'error'));
        const r = parse(after);
        expect(applyPatches(after, removeEntity(after, r, buildOutline(r).at(-1)?.id ?? ''))).toBe(
          text,
        );
      }
    }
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

// review #76: the comment is about `transform`.
it('leaves the comment below the last child to the next key', () => {
  const head = '- entity:\n    name: a\n';
  const tail = '    # about the next key\n    transform: {translation: [1, 0, 0]}\n';
  for (const child of [
    '    children:\n    - name: b\n',
    '    children:\n      - name: b\n        # b\n',
  ]) {
    const text = head + child + tail;
    const doc = parseDocument(text, PARSE_OPTIONS);
    expect(applyPatches(text, removeEntity(text, doc, '0/entity/children/0'))).toBe(head + tail);
  }
});
