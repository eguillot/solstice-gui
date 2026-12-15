import { describe, expect, it } from 'vitest';
import type { ParamSpec } from '../src/schema/params';
import {
  checkRows,
  looksLikeNanometres,
  parseTable,
  toMicrometres,
  toTsv,
} from '../src/schema/spectrumTable';

const REFLECTIVITY: ParamSpec = {
  type: 'real',
  min: { value: 0 },
  max: { value: 1 },
  spectrum: true,
  spec: 'material',
};
const rows = (t: string) => parseTable(t).rows.map((r) => [r.wavelength, r.data]);

describe('parseTable', () => {
  it('reads tab-separated cells from a spreadsheet, header and blank lines included', () => {
    const t = parseTable('Wavelength (µm)\tReflectivity\n0.3\t0.85\n\n0.5\t0.9\n');
    expect(t.header).toBe('Wavelength (µm)\tReflectivity');
    expect(t.rows).toEqual([
      { wavelength: '0.3', data: '0.85' },
      { wavelength: '0.5', data: '0.9' },
    ]);
    expect(t.errors).toEqual([]);
  });

  it('accepts `;`, `,` and blank separators', () => {
    expect(rows('0.3;0.85\n0.5;0.9')).toEqual([
      ['0.3', '0.85'],
      ['0.5', '0.9'],
    ]);
    expect(rows('0.3,0.85\r\n0.5,0.9\r\n')).toEqual([
      ['0.3', '0.85'],
      ['0.5', '0.9'],
    ]);
    expect(rows('# DAT file\n0.3   0.85\n  0.5 0.9')).toEqual([
      ['0.3', '0.85'],
      ['0.5', '0.9'],
    ]);
  });

  it('reads a decimal comma when `,` does not separate the columns', () => {
    expect(rows('0,3\t0,85\n0,5\t1,2e-1')).toEqual([
      ['0.3', '0.85'],
      ['0.5', '1.2e-1'],
    ]);
    expect(rows('0,3;0,85')).toEqual([['0.3', '0.85']]);
    expect(rows('0,3 0,85')).toEqual([['0.3', '0.85']]);
  });

  it('strips the quotes of CSV cells', () => {
    expect(rows('"wavelength","data"\n"0.3","0.85"')).toEqual([['0.3', '0.85']]);
  });

  it('reads `,` as thousands groups when the table uses `.` (review #37)', () => {
    // An English-locale spreadsheet copies `#,##0` cells as text.
    const t = parseTable('2,500\t0.4\n300\t0.25\n');
    expect(t.errors).toEqual([]);
    expect(t.rows).toEqual([
      { wavelength: '2500', data: '0.4' },
      { wavelength: '300', data: '0.25' },
    ]);
    expect(parseTable('1,234,567.5\t0.4\n').rows[0]?.wavelength).toBe('1234567.5');
    expect(parseTable('0,25\t0.4\n').errors[0]?.message).toMatch(/must group thousands/);
  });

  it('refuses to guess what `,` means when every such cell could be a thousands group', () => {
    const t = parseTable('2,500\t1\n3,500\t2\n');
    expect(t.rows).toEqual([]);
    expect(t.errors.map((e) => e.line)).toEqual([1, 2]);
    expect(t.errors[0]?.message).toMatch(/decimal mark or a thousands separator/);
    // One unambiguous cell decides for the table.
    expect(parseTable('2,500\t0,4\n').rows).toEqual([{ wavelength: '2.500', data: '0.4' }]);
    expect(parseTable('1,2,5\t0,4\n').errors[0]?.message).toMatch(/more than one decimal comma/);
  });

  it('keeps quoted CSV cells whole, decimal commas included', () => {
    expect(parseTable('"300","0,25"\n"800","0,35"\n').rows).toEqual([
      { wavelength: '300', data: '0.25' },
      { wavelength: '800', data: '0.35' },
    ]);
  });

  it('reports lines that are not two numbers, keeping the others', () => {
    const t = parseTable('0.3\t0.8\n0.4\tn/a\n0.5\t0.9\t1\n0.6\t0.9');
    expect(t.rows.map((r) => r.wavelength)).toEqual(['0.3', '0.6']);
    expect(t.errors).toEqual([
      { line: 2, message: 'not two numbers: 0.4\tn/a' },
      { line: 3, message: 'expected 2 columns (wavelength, data), found 3' },
    ]);
  });

  it('reads nothing from an empty paste', () => {
    expect(parseTable('\n \n')).toEqual({ rows: [], errors: [] });
  });
});

describe('checkRows (spec: solstice-format.md#spectrum)', () => {
  it('bounds the wavelength to ]0, INF) (D14) and the data by the use', () => {
    expect(
      checkRows(
        [
          { wavelength: '0', data: '0.5' },
          { wavelength: '1', data: '1.5' },
          { wavelength: 'x', data: '' },
        ],
        REFLECTIVITY,
      ),
    ).toEqual([
      { wavelength: 'must be in ]0, INF)' },
      { data: 'must be in [0, 1]' },
      { wavelength: 'must be a decimal number (e.g. 1.5, -2, 3e-4)', data: 'a value is required' },
    ]);
  });

  it('takes any order, but each wavelength once', () => {
    expect(
      checkRows(
        [
          { wavelength: '2', data: '0.5' },
          { wavelength: '1', data: '0.5' },
          { wavelength: '2.0', data: '0.5' },
        ],
        REFLECTIVITY,
      ),
    ).toEqual([{}, {}, { wavelength: 'duplicated wavelength (row 1)' }]);
  });

  it('defaults the data to [0, INF) for a spectrum without bounds of its own', () => {
    const sun: ParamSpec = { type: 'spectrum', spec: 'sun' };
    expect(checkRows([{ wavelength: '1', data: '1500' }], sun)).toEqual([{}]);
    expect(checkRows([{ wavelength: '1', data: '-1' }], sun)).toEqual([
      { data: 'must be in [0, INF)' },
    ]);
  });
});

describe('units and export', () => {
  it('flags nm values and converts them to µm', () => {
    const nm = [
      { wavelength: '300', data: '0.8' },
      { wavelength: '2500', data: '0.9' },
    ];
    expect(looksLikeNanometres(nm)).toBe(true);
    expect(looksLikeNanometres(toMicrometres(nm))).toBe(false);
    expect(toMicrometres(nm).map((r) => r.wavelength)).toEqual(['0.3', '2.5']);
  });

  it('copies as TSV with a header row', () => {
    expect(toTsv([{ wavelength: '0.3', data: '0.8' }])).toBe('wavelength\tdata\n0.3\t0.8\n');
  });
});
