import { describe, expect, it } from 'vitest';
import { isSeq, visit, type Alias } from 'yaml';
import { buildOutline } from '../src/model/outline';
import { buildSceneModel } from '../src/model/scene';
import { loadYaml } from '../src/yaml/load';
import { deref, sourceSnippet } from '../src/yaml/nodes';

describe('sourceSnippet', () => {
  const text = '- entity:\n    name: a\n    children:\n    - name: b\n      primary: 0\n';

  it('restores the first-line indentation and dedents', () => {
    const start = text.indexOf('name: b');
    const end = text.indexOf('0\n', start) + 1;
    expect(sourceSnippet(text, [start, end])).toBe('name: b\nprimary: 0');
  });

  it('handles CRLF and a range at offset 0', () => {
    expect(sourceSnippet('a: 1\r\nb: 2\r\n', [0, 10])).toBe('a: 1\nb: 2');
  });
});

describe('deref (alias index)', () => {
  // spec: solstice-format.md#yaml-dialect — libyaml: an alias refers to the
  // last node with that anchor before it.
  it('resolves like the yaml library, including redefined anchors', () => {
    const doc = loadYaml(
      '- a: &x 1\n- b: *x\n- c: &x [2]\n- d: *x\n- e: {k: &y v, l: *y}\n- f: *nope\n',
    ).doc;
    const aliases: Alias[] = [];
    visit(doc, { Alias: (_, a) => void aliases.push(a) });
    expect(aliases).toHaveLength(4);
    for (const a of aliases) {
      let expected: unknown;
      try {
        expected = a.resolve(doc);
      } catch {
        expected = undefined;
      }
      expect(deref(doc, a).node).toBe(expected);
      expect(deref(doc, a).alias).toBe(a.source);
    }
    expect(isSeq(deref(doc, aliases[1]).node)).toBe(true);
    expect(deref(doc, aliases[3]).node).toBeUndefined();
  });

  it('stays linear on a field of 1 000 template instances', () => {
    let text =
      '- sun: {dni: 1000}\n- material: &m {matte: {reflectivity: 0.5}}\n' +
      '- template: &h\n    name: h\n    primary: 1\n    geometry: [{material: *m, cuboid: {size: [1, 1, 1]}}]\n';
    for (let i = 0; i < 1000; i++) {
      text += `- entity: {name: h${i}, transform: {translation: [${i}, 0, 0]}, children: [*h]}\n`;
    }
    const doc = loadYaml(text).doc;
    const t0 = performance.now();
    const scene = buildSceneModel(doc);
    buildOutline(doc);
    // Quadratic alias resolution took ~15 s here; linear takes ~100 ms.
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(scene.roots).toHaveLength(1000);
  });
});
