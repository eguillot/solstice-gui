import { describe, expect, it } from 'vitest';
import { buildOutline } from '../src/model/outline';
import { nodeAt } from '../src/ui/yamlSync';
import { loadYaml } from '../src/yaml/load';
import { offsetAt, wordAt } from '../src/yaml/position';

const SCENE = `# é 😀 scène
- sun: {dni: 1000}
- material: &mir
    mirror: {reflectivity: abc, slope_error: 0}
- geometry: &geo
    - material: *mir
      plane: {clip: [{operation: AND, vertices: [[0, 0], [0, 1], [1, a]]}]}
- template: &tpl
    name: t
    primary: 1
    geometry: *geo
- entity:
    name: b1
    colour: red
    transform: {"😀": 1, translation: [0, 0, 5], rotation: [0, 0, 0]}
    children: [*tpl]
`;
const from = (text: string, line: number, column?: number) =>
  text.slice(offsetAt(text, line, column));

describe('offsetAt', () => {
  // Places given by Solstice 0.11.0 (wasm build) for these mistakes, one at a time.
  it.each([
    ["4:28: invalid floating point number `abc'", 4, 28, 'abc,', 'mir'],
    ["7:70: invalid floating point number `a'", 7, 70, 'a]]}', 'plane'],
    ["14:5: unknown entity parameter `colour'", 14, 5, 'colour', 'b1'],
    ["15:17: unknown transform parameter `😀'", 15, 17, '"😀"', 'b1'],
    ['by 12:3 (the enclosing entity)', 12, 3, 'entity', 'b1'],
  ])('%s', (_message, line, column, source, label) => {
    expect(from(SCENE, line, column).startsWith(source)).toBe(true);
    const node = nodeAt(buildOutline(loadYaml(SCENE).doc), offsetAt(SCENE, line, column) ?? -1);
    expect(node?.label).toBe(label);
  });

  it('counts characters, not UTF-16 units', () => {
    expect(from(SCENE, 15, 20).startsWith(': 1')).toBe(true);
  });

  // Same places as Solstice for each of these files.
  it('counts the lines as libyaml does, the byte order mark apart', () => {
    expect(from(SCENE.replaceAll('\n', '\r\n'), 4, 28).startsWith('abc')).toBe(true);
    expect(from(`\uFEFF${SCENE}`, 4, 28).startsWith('abc')).toBe(true);
    expect(from(SCENE.replace('scène', 'sc\u2028# ène'), 5, 28).startsWith('abc')).toBe(true);
    expect(from('\uFEFFsun', 1, 1)).toBe('sun');
  });

  it('takes the first item of the line without a column', () => {
    expect(from(SCENE, 2).startsWith('sun')).toBe(true);
    expect(from(SCENE, 6).startsWith('material')).toBe(true);
    expect(from('- -1\n', 1)).toBe('-1\n');
  });

  it('stays in the line, and in the text', () => {
    expect(from('ab\ncd', 1, 99)).toBe('\ncd');
    expect(from('ab\ncd', 2, 0)).toBe('cd');
    expect(offsetAt('ab\n', 2)).toBe(3);
    for (const line of [0, -1, 1.5, NaN, 3]) expect(offsetAt('ab\n', line)).toBeUndefined();
  });
});

describe('wordAt', () => {
  it('is the word at the place, empty at a separator', () => {
    const word = (line: number, column?: number) => {
      const range = wordAt(SCENE, line, column);
      return range && SCENE.slice(...range);
    };
    expect(word(4, 28)).toBe('abc');
    expect(word(14)).toBe('colour:');
    expect(word(7, 38)).toBe('');
    expect(word(99)).toBeUndefined();
  });
});
