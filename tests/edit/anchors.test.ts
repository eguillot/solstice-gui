import { parseDocument } from 'yaml';
import { describe, expect, it } from 'vitest';
import { anchorError, renameAnchor } from '../../src/edit/anchors';
import { removeEntity } from '../../src/edit/entities';
import { applyPatches } from '../../src/edit/patch';
import { addShared } from '../../src/edit/shared';
import { writeSpectrum } from '../../src/edit/spectrum';
import { buildOutline, type OutlineNode } from '../../src/model/outline';
import { buildSceneModel } from '../../src/model/scene';
import { PARSE_OPTIONS } from '../../src/yaml/load';
import { isMap, isSeq } from 'yaml';
import { readExample } from '../helpers';

const parse = (text: string) => {
  const doc = parseDocument(text, PARSE_OPTIONS);
  expect(doc.errors).toEqual([]);
  return doc;
};
const rename = (text: string, id: string, name: string) =>
  applyPatches(text, renameAnchor(text, parse(text), id, name));

/** The scene without its positions in the text, which a longer name shifts. */
const scene = (text: string) =>
  JSON.stringify(buildSceneModel(parse(text)).roots, (key, value: unknown) =>
    key === 'range' ? undefined : value,
  );

describe('renameAnchor', () => {
  it('renames the anchor and its aliases, in block and flow', () => {
    expect(
      rename(
        '- material: &m {virtual: }\n- geometry: &mm\n  - {sphere: {radius: 1}, material: *m}\n  - sphere: {radius: 2}\n    material: *m  # *m\n',
        '0/material',
        'mirror-2',
      ),
    ).toBe(
      '- material: &mirror-2 {virtual: }\n- geometry: &mm\n  - {sphere: {radius: 1}, material: *mirror-2}\n  - sphere: {radius: 2}\n    material: *mirror-2  # *m\n',
    );
  });

  it('is not misled by a comment that mentions the anchor', () => {
    expect(rename('# &m\n- material: &m  # &m\n    # &m\n    virtual:\n', '0/material', 'n')).toBe(
      '# &m\n- material: &n  # &m\n    # &m\n    virtual:\n',
    );
  });

  // spec: solstice-format.md#yaml-dialect — `*name` is the last `&name` before it.
  it('leaves the aliases of another anchor of the same name', () => {
    const text =
      '- material: &m {virtual: }\n- geometry: [{material: *m}]\n- material: &m {matte: {}}\n- geometry: [{material: *m}]\n';
    expect(rename(text, '0/material', 'a')).toBe(
      '- material: &a {virtual: }\n- geometry: [{material: *a}]\n- material: &m {matte: {}}\n- geometry: [{material: *m}]\n',
    );
    expect(rename(text, '2/material', 'a')).toBe(
      '- material: &m {virtual: }\n- geometry: [{material: *m}]\n- material: &a {matte: {}}\n- geometry: [{material: *a}]\n',
    );
  });

  // spec: solstice-format.md#yaml-dialect — the characters libyaml takes.
  it('refuses a name that is invalid or taken', () => {
    const text = '- material: &m {virtual: }\n- material: &n {virtual: }\n';
    const doc = parse(text);
    for (const bad of ['', 'a b', 'a.b', 'é', 'a,', '*a']) {
      expect(anchorError(doc, bad), bad).toBeDefined();
      expect(() => rename(text, '0/material', bad)).toThrow();
    }
    expect(() => rename(text, '0/material', 'n')).toThrow('&n is already in the file');
    expect(rename(text, '0/material', 'm')).toBe(text);
    expect(() => rename('- material: {virtual: }\n', '0/material', 'a')).toThrow('no anchor');
  });

  it('changes neither the scene nor the rest of the text of the examples', () => {
    for (const file of ['heliostat-field.yaml', 'quadrics.yaml', 'microsolr.yaml']) {
      const text = readExample(file);
      const doc = parse(text);
      const before = scene(text);
      expect(before.length).toBeGreaterThan(100);
      const anchored: OutlineNode[] = [];
      const collect = (n: OutlineNode) => {
        if (n.anchor && !n.viaAlias) anchored.push(n);
        n.children.forEach(collect);
      };
      buildOutline(doc).forEach(collect);
      expect(anchored.length, file).toBeGreaterThan(0);
      for (const n of anchored) {
        const after = rename(text, n.id, 'renamed');
        expect(scene(after)).toBe(before);
        expect(rename(after, n.id, n.anchor?.name ?? ''), `${file} ${n.id}`).toBe(text);
      }
    }
  });
});

describe('review #75', () => {
  it('keeps an indented comment with the item above', () => {
    const text = '- sun: {dni: 1}  # sun\n  # more about sun\n# tower\n- entity: {name: a}\n';
    const { patches } = addShared(text, parse(text), 'medium');
    const after = applyPatches(text, patches);
    expect(after).toBe(
      '- sun: {dni: 1}  # sun\n  # more about sun\n- medium: &medium_1 {}\n# tower\n- entity: {name: a}\n',
    );
    expect(applyPatches(after, removeEntity(after, parse(after), '1/medium'))).toBe(text);
  });

  it('fills an empty list written on its own line', () => {
    const text = '- spectrum: &s\n    []\n- sun: {dni: 1}\n';
    const { contents } = parse(text);
    const item: unknown = isSeq(contents) ? contents.items[0] : undefined;
    if (!isMap(item)) throw new Error('no item');
    const rows = [{ wavelength: '1', data: '2' }];
    expect(applyPatches(text, writeSpectrum(text, item, ['spectrum'], rows))).toBe(
      '- spectrum: &s\n    - {wavelength: 1, data: 2}\n- sun: {dni: 1}\n',
    );
  });
});
