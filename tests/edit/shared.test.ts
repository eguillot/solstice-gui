import { isMap, parseDocument } from 'yaml';
import { describe, expect, it } from 'vitest';
import { addEntity, duplicateEntity, removeEntity } from '../../src/edit/entities';
import { addObject } from '../../src/edit/geometry';
import { applyPatches } from '../../src/edit/patch';
import { addShared, setValue, sharedFor, type NewShared } from '../../src/edit/shared';
import { writeSpectrum } from '../../src/edit/spectrum';
import { locate } from '../../src/model/locate';
import { buildOutline, findNode, MATERIAL_KEYS } from '../../src/model/outline';
import { buildSceneModel } from '../../src/model/scene';
import { formSections } from '../../src/schema/forms';
import { PARSE_OPTIONS } from '../../src/yaml/load';
import { readExample } from '../helpers';

const parse = (text: string) => {
  const doc = parseDocument(text, PARSE_OPTIONS);
  expect(doc.errors).toEqual([]);
  return doc;
};
const add = (text: string, kind: NewShared, descriptor?: string) => {
  const r = addShared(text, parse(text), kind, descriptor);
  const after = applyPatches(text, r.patches);
  expect(findNode(buildOutline(parse(after)), r.id)?.kind).toBe(kind);
  return { after, id: r.id };
};
const messages = (text: string) =>
  buildSceneModel(parse(text)).diagnostics.map((d) => `${d.severity}: ${d.message}`);
const mapAt = (text: string, id: string) => {
  const doc = parse(text);
  const node = locate(doc, id)?.node;
  if (!isMap(node)) throw new Error('no mapping');
  return { doc, node };
};

// spec: solstice-format.md#top-level — any order, but an alias follows its anchor.
describe('addShared', () => {
  const text = '# scene\n\n# the sun\n- sun: {dni: 1}\n\n# tower\n- entity: {name: a}\n';

  it('goes before what can use it, comments staying with their item', () => {
    expect(add(text, 'material').after).toBe(
      '# scene\n\n# the sun\n- sun: {dni: 1}\n- material: &material_1\n    matte: {}\n\n# tower\n- entity: {name: a}\n',
    );
    expect(add(text, 'medium').after).toContain('{dni: 1}\n- medium: &medium_1 {}\n\n# tower');
    expect(add(text, 'spectrum').after).toBe(
      text.replace('# the sun', '- spectrum: &spectrum_1 []\n# the sun'),
    );
  });

  it('keeps the header of the file first', () => {
    expect(add('# scene\n- sun: {dni: 1}\n', 'spectrum').after).toBe(
      '# scene\n- spectrum: &spectrum_1 []\n- sun: {dni: 1}\n',
    );
  });

  it('orders spectra, media and materials', () => {
    let after = add(text, 'material').after;
    after = add(after, 'medium').after;
    after = add(after, 'spectrum').after;
    after = add(after, 'material', 'mirror').after;
    const kinds = buildOutline(parse(after)).map((n) => n.label);
    expect(kinds).toEqual(['spectrum_1', 'sun', 'medium_1', 'material_1', 'material_2', 'a']);
  });

  it('follows the style of the file', () => {
    expect(add('[{sun: {dni: 1}}, {entity: {name: a}}]', 'material').after).toBe(
      '[{sun: {dni: 1}}, {material: &material_1 {matte: {}}}, {entity: {name: a}}]',
    );
    expect(add('[{sun: {dni: 1}}]', 'spectrum').after).toBe(
      '[{spectrum: &spectrum_1 []}, {sun: {dni: 1}}]',
    );
    expect(add('  - sun: {dni: 1}\r\n  - entity: {name: a}\r\n', 'medium').after).toBe(
      '  - sun: {dni: 1}\r\n  - medium: &medium_1 {}\r\n  - entity: {name: a}\r\n',
    );
    expect(add('- sun: {dni: 1}', 'medium').after).toBe('- sun: {dni: 1}\n- medium: &medium_1 {}');
  });

  // spec: solstice-format.md#material, #medium, #spectrum — required parameters.
  it('reports what is left to fill in', () => {
    for (const descriptor of MATERIAL_KEYS) {
      const found = messages(add(text, 'material', descriptor).after);
      if (descriptor === 'virtual') expect(found).toEqual([]);
      else expect(found.length, descriptor).toBeGreaterThan(0);
    }
    expect(messages(add(text, 'medium').after)).toEqual([
      'error: medium &medium_1: missing required parameter `refractive_index`',
      'error: medium &medium_1: missing required parameter `extinction`',
    ]);
    expect(messages(add(text, 'spectrum').after)).toHaveLength(1);
  });

  it('changes nothing else in the examples, and deletes back', () => {
    for (const file of ['heliostat-field.yaml', 'quadrics.yaml', 'microsolr.yaml']) {
      const example = readExample(file);
      for (const kind of ['material', 'medium', 'spectrum'] as const) {
        const { after, id } = add(example, kind, 'virtual');
        expect(applyPatches(after, removeEntity(after, parse(after), id)), file).toBe(example);
      }
    }
  });
});

describe('duplicate and delete', () => {
  const text =
    '- spectrum: &s\n  - {wavelength: 1, data: 1}\n- sun: {dni: 1, spectrum: *s}\n- material: &m {matte: {reflectivity: 1}}\n- material: *m\n';

  it('copies under the next free anchor', () => {
    const copy = (id: string) => applyPatches(text, duplicateEntity(text, parse(text), id).patches);
    expect(copy('0/spectrum')).toContain('- spectrum: &s_2\n  - {wavelength: 1, data: 1}\n- sun');
    expect(copy('2/material')).toContain('- material: &m_2 {matte: {reflectivity: 1}}\n');
    expect(() => copy('3/material')).toThrow('another mention of *m');
  });

  it('refuses to delete what the file uses', () => {
    expect(() => removeEntity(text, parse(text), '0/spectrum')).toThrow('*s (1 time)');
    expect(() => removeEntity(text, parse(text), '1/sun')).toThrow();
  });
});

describe('references to shared items', () => {
  const text =
    '- medium: &air {refractive_index: 1, extinction: 0}\n- spectrum: &s []\n- material: &m\n    dielectric: {}\n- medium: &late {refractive_index: 1, extinction: 0}\n';

  // spec: solstice-format.md#medium — `medium_i` and `medium_t` are required.
  it('offers the media defined before, for both sides', () => {
    const { doc, node } = mapAt(text, '2/material');
    const sections = formSections('material', node, doc);
    expect(sections.map((s) => s.reference?.path.join('.')).filter(Boolean)).toEqual([
      'dielectric.medium_i',
      'dielectric.medium_t',
    ]);
    const { node: descriptor } = mapAt(text, '2/material/dielectric');
    expect(sharedFor(text, doc, descriptor, 'medium_i', 'medium')).toEqual(['air']);
    expect(sharedFor(text, doc, descriptor, 'medium_i', 'spectrum')).toEqual(['s']);
  });

  it('writes both sides, and the new material is then valid', () => {
    let after = text;
    for (const key of ['medium_i', 'medium_t']) {
      const { doc, node } = mapAt(after, '2/material/dielectric');
      after = applyPatches(after, setValue(after, doc, node, key, '*air'));
    }
    expect(after).toContain('dielectric: { medium_i: *air, medium_t: *air }\n');
    expect(messages(after).filter((m) => m.includes('&m'))).toEqual([]);
  });
});

it('fills an empty spectrum with one line per point', () => {
  const text = '- spectrum: &s []  # c\n- sun: {dni: 1}\n';
  const { node } = mapAt(text, '0');
  const rows = [
    { wavelength: '1', data: '2' },
    { wavelength: '3', data: '4' },
  ];
  const after = applyPatches(text, writeSpectrum(text, node, ['spectrum'], rows));
  expect(after).toBe(
    '- spectrum: &s\n    - {wavelength: 1, data: 2}\n    - {wavelength: 3, data: 4}  # c\n- sun: {dni: 1}\n',
  );
  parse(after);
});

// review #74: a new list is indented like the file's others.
describe('indentation of a new list', () => {
  const object = (text: string, id: string) =>
    applyPatches(text, addObject(text, parse(text), id, 'sphere').patches);
  const other = (list: string) => `- sun: {dni: 1}\n- entity:\n    name: b\n${list}`;

  it('indents `geometry` like another list', () => {
    const indented = other('    anchors:\n      - {name: c, position: [0, 0, 0]}\n');
    expect(object(indented, '1/entity')).toBe(`${indented}    geometry:\n      - sphere: {}\n`);
    const flush = other('    anchors:\n    - {name: c, position: [0, 0, 0]}\n');
    expect(object(flush, '1/entity')).toBe(`${flush}    geometry:\n    - sphere: {}\n`);
  });

  it('prefers the lists of the same key', () => {
    const text =
      '- geometry: &g\n    - sphere: {radius: 1}\n- entity:\n    name: b\n    children:\n    - name: c\n';
    const after = applyPatches(text, addEntity(text, parse(text), '1/entity/children/0').patches);
    expect(after).toBe(`${text}      children:\n      - name: entity_1\n`);
    expect(object(text, '1/entity')).toContain('    geometry:\n      - sphere: {}\n');
  });
});
