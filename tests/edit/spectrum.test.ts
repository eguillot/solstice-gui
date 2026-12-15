import { describe, expect, it } from 'vitest';
import { isMap, parseDocument, type Document, type YAMLMap } from 'yaml';
import { applyPatches } from '../../src/edit/patch';
import { readSpectrum, setPoint, writeSpectrum } from '../../src/edit/spectrum';
import { locate } from '../../src/model/locate';
import { PARSE_OPTIONS } from '../../src/yaml/load';

const parse = (t: string) => parseDocument(t, PARSE_OPTIONS);
function mapAt(doc: Document, id: string): YAMLMap {
  const node = locate(doc, id)?.node;
  if (!isMap(node)) throw new Error(`no mapping at ${id}`);
  return node;
}
const R = (pairs: [string, string][]) => pairs.map(([wavelength, data]) => ({ wavelength, data }));
const TWO = R([
  ['0.3', '0.8'],
  ['2.5', '0.95'],
]);
function write(text: string, id: string, path: string[], rows = TWO) {
  const doc = parse(text);
  return applyPatches(text, writeSpectrum(text, mapAt(doc, id), path, rows));
}

describe('readSpectrum', () => {
  it('reads a list as its texts', () => {
    const t =
      '- sun: {dni: 1, spectrum: [{wavelength: 0.3, data: 1.2e3}, {data: 5, wavelength: 1}]}\n';
    const s = readSpectrum(mapAt(parse(t), '0/sun'), ['spectrum']);
    expect(s.kind === 'list' && s.rows).toEqual(
      R([
        ['0.3', '1.2e3'],
        ['1', '5'],
      ]),
    );
  });

  it('tells a scalar, an absent key, an alias and what the table cannot show', () => {
    const doc = parse(
      '- spectrum: &s [{wavelength: 1, data: 1}]\n' +
        '- material: {matte: {reflectivity: 0.5}}\n' +
        '- material: {matte: {reflectivity: *s}}\n' +
        '- material: {matte: {reflectivity: [{wavelength: 1, data: 1, x: 2}]}}\n',
    );
    expect(readSpectrum(mapAt(doc, '1/material'), ['matte', 'reflectivity']).kind).toBe('scalar');
    expect(readSpectrum(mapAt(doc, '1/material'), ['matte', 'normal_map']).kind).toBe('absent');
    expect(readSpectrum(mapAt(doc, '2/material'), ['matte', 'reflectivity']).kind).toBe('alias');
    expect(readSpectrum(mapAt(doc, '2/material'), ['matte', 'reflectivity'], doc).kind).toBe(
      'list',
    );
    expect(readSpectrum(mapAt(doc, '3/material'), ['matte', 'reflectivity'])).toEqual({
      kind: 'complex',
      why: 'a point is not exactly {wavelength, data}',
    });
  });
});

describe('writeSpectrum', () => {
  it('keeps a block list block, one point per line', () => {
    const t =
      '- material:\n    matte:\n      reflectivity:  # measured\n        - {wavelength: 1, data: 0.5}\n    # next\n- sun: {dni: 1}\n';
    expect(write(t, '0/material', ['matte', 'reflectivity'])).toBe(
      '- material:\n    matte:\n      reflectivity:  # measured\n' +
        '        - {wavelength: 0.3, data: 0.8}\n        - {wavelength: 2.5, data: 0.95}\n' +
        '    # next\n- sun: {dni: 1}\n',
    );
  });

  it('keeps a flow list flow', () => {
    const t = '- sun: {dni: 1, spectrum: [{wavelength: 1, data: 1}]}\n';
    expect(write(t, '0/sun', ['spectrum'])).toBe(
      '- sun: {dni: 1, spectrum: [{wavelength: 0.3, data: 0.8}, {wavelength: 2.5, data: 0.95}]}\n',
    );
  });

  it('turns a single real into a list in the mapping style', () => {
    const block = '- material:\n    matte:\n      reflectivity: 0.5  # flat\n';
    expect(write(block, '0/material', ['matte', 'reflectivity'])).toBe(
      '- material:\n    matte:\n      reflectivity:\n' +
        '        - {wavelength: 0.3, data: 0.8}\n        - {wavelength: 2.5, data: 0.95}  # flat\n',
    );
    const flow = '- material: {matte: {reflectivity: 0.5}}\n';
    expect(write(flow, '0/material', ['matte', 'reflectivity'])).toBe(
      '- material: {matte: {reflectivity: [{wavelength: 0.3, data: 0.8}, {wavelength: 2.5, data: 0.95}]}}\n',
    );
  });

  it('adds an absent key, block or flow, keeping CRLF', () => {
    const block = '- sun:\r\n    dni: 1\r\n';
    expect(write(block, '0/sun', ['spectrum'])).toBe(
      '- sun:\r\n    dni: 1\r\n    spectrum:\r\n      - {wavelength: 0.3, data: 0.8}\r\n      - {wavelength: 2.5, data: 0.95}\r\n',
    );
    expect(write('- sun: {dni: 1}\n', '0/sun', ['spectrum'], TWO.slice(0, 1))).toBe(
      '- sun: {dni: 1, spectrum: [{wavelength: 0.3, data: 0.8}]}\n',
    );
  });

  it('keeps the anchor of a real turned into a list, so its aliases follow (review #37)', () => {
    const block =
      '- material:\n    matte:\n      reflectivity: &r 0.5\n- material: {matte: {reflectivity: *r}}\n';
    const out = write(block, '0/material', ['matte', 'reflectivity']);
    expect(out).toBe(
      '- material:\n    matte:\n      reflectivity: &r\n        - {wavelength: 0.3, data: 0.8}\n        - {wavelength: 2.5, data: 0.95}\n- material: {matte: {reflectivity: *r}}\n',
    );
    const doc = parse(out);
    expect(doc.errors).toEqual([]);
    expect(doc.toJS()[1].material.matte.reflectivity).toHaveLength(2);
    // Flow: same, and a tag that typed the real goes.
    expect(
      write('- material: {matte: {reflectivity: &r !!float 0.5}}\n', '0/material', [
        'matte',
        'reflectivity',
      ]),
    ).toBe(
      '- material: {matte: {reflectivity: &r [{wavelength: 0.3, data: 0.8}, {wavelength: 2.5, data: 0.95}]}}\n',
    );
  });

  it('writes an empty list as `[]`', () => {
    const t = '- sun:\n    dni: 1\n    spectrum:\n      - {wavelength: 1, data: 1}\n';
    expect(write(t, '0/sun', ['spectrum'], [])).toBe(
      '- sun:\n    dni: 1\n    spectrum:\n      []\n',
    );
  });

  it('refuses an alias unless editing all usages, then rewrites the anchored list', () => {
    const t =
      '- spectrum: &s [{wavelength: 1, data: 0.5}]\n- material: {matte: {reflectivity: *s}}\n';
    const doc = parse(t);
    const m = mapAt(doc, '1/material');
    expect(() => writeSpectrum(t, m, ['matte', 'reflectivity'], TWO)).toThrow('*s');
    expect(applyPatches(t, writeSpectrum(t, m, ['matte', 'reflectivity'], TWO, doc))).toBe(
      '- spectrum: &s [{wavelength: 0.3, data: 0.8}, {wavelength: 2.5, data: 0.95}]\n' +
        '- material: {matte: {reflectivity: *s}}\n',
    );
  });
});

describe('setPoint', () => {
  it('patches one scalar only', () => {
    const t =
      '- sun:\n    dni: 1\n    spectrum:\n      - {wavelength: 1, data: 1}  # a\n      - {data: 2, wavelength: 2}\n';
    const doc = parse(t);
    const patches = setPoint(t, mapAt(doc, '0/sun'), ['spectrum'], 1, 'wavelength', ' 2.5 ');
    expect(applyPatches(t, patches)).toBe(t.replace('wavelength: 2}', 'wavelength: 2.5}'));
    expect(setPoint(t, mapAt(doc, '0/sun'), ['spectrum'], 0, 'data', '1')).toEqual([]);
  });
});
