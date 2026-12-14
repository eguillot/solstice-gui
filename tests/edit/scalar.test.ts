import { describe, expect, it } from 'vitest';
import { parseDocument, Scalar } from 'yaml';
import { plainReadsBack, stringScalar } from '../../src/edit/scalar';
import { PARSE_OPTIONS } from '../../src/yaml/load';

const read = (yaml: string): unknown => parseDocument(yaml, PARSE_OPTIONS).toJS();

describe('plainReadsBack', () => {
  it('accepts text that stays one plain scalar', () => {
    expect(plainReadsBack('heliostat_1', false)).toBe(true);
    expect(plainReadsBack('a, b', false)).toBe(true);
    expect(plainReadsBack('mesh/part 1.stl', true)).toBe(true);
  });

  it('refuses what a YAML reader would read otherwise', () => {
    expect(plainReadsBack('a, b', true)).toBe(false); // a flow separator
    expect(plainReadsBack('a[1]', true)).toBe(false);
    expect(plainReadsBack('x: y', false)).toBe(false); // a key
    expect(plainReadsBack('x #y', false)).toBe(false); // a comment
    expect(plainReadsBack('*m', false)).toBe(false); // an alias
    expect(plainReadsBack('- a', false)).toBe(false); // a sequence
    expect(plainReadsBack('', false)).toBe(false);
    expect(plainReadsBack(' padded', false)).toBe(false);
    expect(plainReadsBack('two\nlines', false)).toBe(false);
  });
});

describe('stringScalar', () => {
  it('keeps the quoting style of the scalar it replaces', () => {
    expect(stringScalar("it's", Scalar.QUOTE_SINGLE, false)).toBe("'it''s'");
    expect(stringScalar('a\nb', Scalar.QUOTE_SINGLE, false)).toBe('"a\\nb"');
    expect(stringScalar('plain', Scalar.QUOTE_DOUBLE, true)).toBe('"plain"');
    expect(stringScalar('plain', Scalar.PLAIN, true)).toBe('plain');
    expect(stringScalar('a,b', undefined, true)).toBe('"a,b"');
  });

  it('writes text that reads back as itself, in a flow and a block mapping', () => {
    const texts = ['é ü 光', 'tab\there', 'back\\slash', 'quote \' "', '#', '{a}', '[1]', 'a, b'];
    for (const s of texts) {
      const styles: (Scalar['type'] | undefined)[] = [
        undefined,
        Scalar.PLAIN,
        Scalar.QUOTE_SINGLE,
        Scalar.QUOTE_DOUBLE,
      ];
      for (const style of styles) {
        expect(read(`k: ${stringScalar(s, style, false)}\n`)).toEqual({ k: s });
        expect(read(`{k: ${stringScalar(s, style, true)}}\n`)).toEqual({ k: s });
      }
    }
  });
});
