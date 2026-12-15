import { describe, expect, it } from 'vitest';
import { isMap, parseDocument, type Document, type YAMLMap } from 'yaml';
import { locate } from '../../src/model/locate';
import { applyPatches } from '../../src/edit/patch';
import { readMap, removeKey, switchKind, type KindSwitch } from '../../src/edit/structure';
import { PARSE_OPTIONS } from '../../src/yaml/load';

const parse = (text: string) => parseDocument(text, PARSE_OPTIONS);
function mapAt(doc: Document, id: string): YAMLMap {
  const node = locate(doc, id)?.node;
  if (!isMap(node)) throw new Error(`no mapping at ${id}`);
  return node;
}
/** The mapping of the first top-level item's value. */
function base(text: string): YAMLMap {
  const doc = parse(text);
  const root = doc.contents;
  const item = isMap(root) ? root : (root as { items: unknown[] }).items[0];
  const value = isMap(item) ? (item.items[0]?.value as unknown) : undefined;
  if (!isMap(value)) throw new Error('no mapping');
  return value;
}
const remove = (text: string, path: string[]) =>
  applyPatches(text, removeKey(text, base(text), path));
const sw = (text: string, s: KindSwitch) => applyPatches(text, switchKind(text, base(text), s));

describe('removeKey', () => {
  it('removes a flow pair and its separator', () => {
    const t = '- entity: {name: a, transform: {translation: [1, 2, 3], rotation: [0, 0, 9]}}\n';
    expect(remove(t, ['transform', 'translation'])).toBe(
      '- entity: {name: a, transform: {rotation: [0, 0, 9]}}\n',
    );
    expect(remove(t, ['transform', 'rotation'])).toBe(
      '- entity: {name: a, transform: {translation: [1, 2, 3]}}\n',
    );
  });

  it('leaves `{}` when the last pair goes', () => {
    const t = '- entity: {name: a, transform: {rotation: [0, 0, 9]}}\n';
    expect(remove(t, ['transform', 'rotation'])).toBe('- entity: {name: a, transform: {}}\n');
    const b = '- entity:\n    name: a\n    transform:\n      rotation: [0, 0, 9]\n';
    expect(remove(b, ['transform', 'rotation'])).toBe(
      '- entity:\n    name: a\n    transform:\n      {}\n',
    );
  });

  it('removes whole block lines, trailing comment included, keeping other comments', () => {
    const t =
      '- entity:\n    name: a\n    transform:\n      # pose\n      translation: [1, 2, 3]  # moved\n' +
      '      rotation:\n        - 0\n        - 0\n        - 9\n    primary: 0\n';
    expect(remove(t, ['transform', 'translation'])).toBe(
      '- entity:\n    name: a\n    transform:\n      # pose\n' +
        '      rotation:\n        - 0\n        - 0\n        - 9\n    primary: 0\n',
    );
    expect(remove(t, ['transform', 'rotation'])).toBe(
      '- entity:\n    name: a\n    transform:\n      # pose\n      translation: [1, 2, 3]  # moved\n' +
        '    primary: 0\n',
    );
  });

  it('keeps CRLF line endings and a file without a final newline', () => {
    const t = '- entity:\r\n    name: a\r\n    primary: 0';
    expect(remove(t, ['primary'])).toBe('- entity:\r\n    name: a\r\n');
    expect(remove('- entity:\r\n    primary: 0\r\n    name: a\r\n', ['primary'])).toBe(
      '- entity:\r\n    name: a\r\n',
    );
  });

  it('joins `- key:` with the next key when the first pair of an item goes', () => {
    const t = '- sun:\n    dni: 1\n- geometry:\n  - microfacet: X\n    plane: {}\n';
    const map = mapAt(parse(t), '1/geometry/0');
    expect(applyPatches(t, removeKey(t, map, ['microfacet']))).toBe(
      '- sun:\n    dni: 1\n- geometry:\n  - plane: {}\n',
    );
  });

  it('does nothing for an absent key', () => {
    const t = '- entity: {name: a}\n';
    expect(removeKey(t, base(t), ['transform', 'rotation'])).toEqual([]);
  });

  it('refuses through an alias, and follows it when shared', () => {
    const t = '- entity: {name: a, transform: *t}\n';
    const text = `- template: &x {name: x, transform: &t {rotation: [0, 0, 1], translation: [1, 1, 1]}}\n${t}`;
    const doc = parse(text);
    const entity = mapAt(doc, '1/entity');
    expect(() => removeKey(text, entity, ['transform', 'rotation'])).toThrow('*t');
    expect(applyPatches(text, removeKey(text, entity, ['transform', 'rotation'], doc))).toBe(
      `- template: &x {name: x, transform: &t {translation: [1, 1, 1]}}\n${t}`,
    );
  });

  it('refuses to drop an anchor', () => {
    const t = '- entity: {name: a, transform: {rotation: &r [0, 0, 1]}}\n';
    expect(() => removeKey(t, base(t), ['transform', 'rotation'])).toThrow('&r');
  });
});

describe('switchKind', () => {
  const MAT = { path: [] as string[], carry: [] as string[], empty: '{}' };

  it('replaces a flow descriptor, carrying the shared keys', () => {
    const t = '- material: {mirror: {reflectivity: 0.9, slope_error: 0, microfacet: PILLBOX}}\n';
    expect(sw(t, { ...MAT, from: 'mirror', to: 'matte', carry: ['reflectivity'] })).toBe(
      '- material: {matte: { reflectivity: 0.9 }}\n',
    );
    expect(sw(t, { ...MAT, from: 'mirror', to: 'virtual', empty: '""' })).toBe(
      '- material: {virtual: ""}\n',
    );
  });

  it('keeps a block descriptor in block style, with the carried text as is', () => {
    const t =
      '- material:\n    mirror:\n      reflectivity:   # spectral\n        - {wavelength: 1, data: 0.9}\n' +
      '      slope_error: 0\n  # next\n- sun: {dni: 1}\n';
    expect(sw(t, { ...MAT, from: 'mirror', to: 'matte', carry: ['reflectivity'] })).toBe(
      '- material:\n    matte:\n      reflectivity:   # spectral\n        - {wavelength: 1, data: 0.9}\n' +
        '  # next\n- sun: {dni: 1}\n',
    );
    expect(sw(t, { ...MAT, from: 'mirror', to: 'dielectric' })).toBe(
      '- material:\n    dielectric: {}\n  # next\n- sun: {dni: 1}\n',
    );
  });

  it('carries a trailing comment once, and drops the comment of a dropped last pair', () => {
    const t = '- material:\n    mirror:\n      slope_error: 0\n      reflectivity: 1  # r\n';
    expect(sw(t, { ...MAT, from: 'mirror', to: 'matte', carry: ['reflectivity'] })).toBe(
      '- material:\n    matte:\n      reflectivity: 1  # r\n',
    );
    const u = '- material:\n    mirror:\n      reflectivity: 1\n      slope_error: 0  # s\r\n';
    expect(sw(u, { ...MAT, from: 'mirror', to: 'virtual', empty: '""' })).toBe(
      '- material:\n    virtual: ""\r\n',
    );
  });

  it('switches from an empty `virtual` to a descriptor', () => {
    const t = '- material: {virtual: ""}\n';
    expect(sw(t, { ...MAT, from: 'virtual', to: 'matte' })).toBe('- material: {matte: {}}\n');
  });

  it('adds and removes an optional kind (sun shape)', () => {
    const t = '- sun: {dni: 1}\n';
    expect(sw(t, { ...MAT, to: 'buie' })).toBe('- sun: {dni: 1, buie: {}}\n');
    const b = '- sun:\n    dni: 1\n    pillbox: {half_angle: 0.2}\n';
    expect(sw(b, { ...MAT, from: 'pillbox', to: 'gaussian' })).toBe(
      '- sun:\n    dni: 1\n    gaussian: {}\n',
    );
    expect(sw(b, { ...MAT, from: 'pillbox' })).toBe('- sun:\n    dni: 1\n');
  });

  it('refuses to drop an anchored descriptor value', () => {
    const t = '- material: {mirror: &m {reflectivity: 1, slope_error: 0}}\n';
    expect(() => switchKind(t, base(t), { ...MAT, from: 'mirror', to: 'matte' })).toThrow('&m');
  });

  it('reads the mapping a switch applies to', () => {
    const t = '- material: {front: *f, back: {virtual: ""}}\n';
    expect(readMap(base(t), ['front']).kind).toBe('alias');
    expect(readMap(base(t), ['back']).kind).toBe('map');
    expect(readMap(base(t), ['side']).kind).toBe('absent');
  });
});
