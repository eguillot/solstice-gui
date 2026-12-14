import { describe, expect, it } from 'vitest';
import { buildSceneModel } from '../src/model/scene';
import { buildOutline } from '../src/model/outline';
import { readShapeParams } from '../src/schema/shapes';
import { loadYaml } from '../src/yaml/load';
import { parseInteger, parseReal } from '../src/yaml/numbers';
import { isMap, type YAMLMap } from 'yaml';
import { readFixture } from './helpers';

// spec: solstice-format.md#yaml-dialect — numbers are read from the scalar
// text with rsys cstr_to_double / cstr_to_long (Q13).

describe('parseReal (strtod, then only blanks)', () => {
  it('reads decimals with optional sign, point and exponent', () => {
    expect(['1', '-2.5', '+.5', '5.', '3e-4', '1E3', '-0'].map(parseReal)).toEqual([
      1, -2.5, 0.5, 5, 3e-4, 1000, -0,
    ]);
  });
  it('reads leading zeros as decimal, not octal', () => {
    expect(parseReal('017')).toBe(17);
  });
  it('reads C99 hexadecimal floats', () => {
    expect(['0x10', '0X1.8p1', '-0x.8', '0x1p-2'].map(parseReal)).toEqual([16, 3, -0.5, 0.25]);
  });
  it('reads inf, infinity and nan in any case', () => {
    expect(parseReal('inf')).toBe(Infinity);
    expect(parseReal('-Infinity')).toBe(-Infinity);
    expect(parseReal('NaN')).toBeNaN();
    expect(parseReal('nan(0x1)')).toBeNaN(); // n-char sequence: letters, digits, `_`
    expect(parseReal('nan(')).toBeUndefined();
  });
  it('lets overflow become infinite (rsys does not check ERANGE for reals)', () => {
    expect(parseReal('1e999')).toBe(Infinity);
  });
  it('skips leading white space and allows trailing spaces or tabs only', () => {
    expect(parseReal(' \t1.5 \t')).toBe(1.5);
    expect(parseReal('1.5\n')).toBeUndefined();
    expect(parseReal('1.5 m')).toBeUndefined();
  });
  it('rejects YAML-only spellings and partial numbers', () => {
    for (const t of [
      '1_000',
      '1:30',
      '.inf',
      '0x',
      '1e',
      '0x1p',
      '.',
      '',
      '+',
      'abc',
      'yes',
      '~',
    ]) {
      expect(parseReal(t), t).toBeUndefined();
    }
  });
});

describe('parseInteger (strtol base 10, then only blanks)', () => {
  it('reads base-10 integers, leading zeros included', () => {
    expect(['0', '-4', '+12', '017', ' 8\t'].map(parseInteger)).toEqual([0, -4, 12, 17, 8]);
  });
  it('rejects fractions, exponents and hexadecimal', () => {
    for (const t of ['1.0', '1e3', '0x10', '4.', '', '-']) {
      expect(parseInteger(t), t).toBeUndefined();
    }
  });
  it('rejects values beyond a 64-bit long (ERANGE)', () => {
    // LONG_MAX is accepted (as a double it rounds to 2^63).
    expect(parseInteger('9223372036854775807')).toBe(2 ** 63);
    expect(parseInteger('9223372036854775808')).toBeUndefined();
    expect(parseInteger('-9223372036854775808')).toBe(-(2 ** 63));
  });
});

function shape(flow: string) {
  const { doc } = loadYaml(flow);
  if (!isMap(doc.contents)) throw new Error('mapping expected');
  return readShapeParams(doc, 'cylinder', doc.contents as YAMLMap);
}

describe('parameters read like Solstice', () => {
  it('reads slices: 017 as 17', () => {
    expect(shape('{height: 1, radius: 1, slices: 017}').values.slices).toBe(17);
  });
  it('reads quoted numbers by their text', () => {
    expect(shape('{height: "2", radius: \'0.5\'}').values).toMatchObject({
      height: 2,
      radius: 0.5,
    });
  });
  it('rejects an integer written with a fraction or an exponent', () => {
    expect(shape('{height: 1, radius: 1, slices: 16.0}').diagnostics.map((d) => d.message)).toEqual(
      ['cylinder: `slices` must be an integer'],
    );
    expect(shape('{height: 1, radius: 1, slices: 1e2}').diagnostics).toHaveLength(1);
  });
  it('rejects YAML 1.1 spellings Solstice does not read', () => {
    expect(shape('{height: 1_000, radius: 1}').diagnostics.map((d) => d.message)).toEqual([
      'cylinder: `height` must be a number',
    ]);
  });
  // Q14: Solstice's bound check rejects inf; nan passes it, the tool rejects it anyway.
  it('rejects inf, as the bound check of parse_real does', () => {
    expect(shape('{height: inf, radius: 1}').diagnostics.map((d) => d.message)).toEqual([
      'cylinder: `height` = inf is not finite',
    ]);
  });
  it('rejects nan, stricter than Solstice', () => {
    expect(shape('{height: 1, radius: NaN}').diagnostics.map((d) => d.message)).toEqual([
      'cylinder: `radius` = NaN is not a number (Solstice accepts it silently)',
    ]);
  });
});

describe('number-syntax.yaml fixture', () => {
  const { doc } = loadYaml(readFixture('number-syntax.yaml'));
  const m = buildSceneModel(doc);

  it('reads every spelling without a diagnostic', () => {
    expect(m.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });
  it('reads the cylinder as Solstice does', () => {
    const tank = m.roots[0];
    expect(tank?.primary).toBe(true);
    expect(tank?.objects[0]?.params).toEqual({
      shape: 'cylinder',
      height: 4,
      radius: 3,
      slices: 17,
      stacks: 2,
    });
  });
  it('shows the dni as written', () => {
    expect(buildOutline(doc)[0]?.detail).toBe('dni 1e3, point source');
  });
});
