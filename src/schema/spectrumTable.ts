import { checkComponent, parseDecimal } from './fields';
import type { ParamSpec } from './params';

/**
 * Spectrum tables (spec: solstice-format.md#spectrum): reading points pasted
 * from a spreadsheet or a CSV/TXT/DAT file, and checking them before they
 * are written. Pure functions; the YAML side is `edit/spectrum.ts`.
 */

/** One point as text, written to the YAML as typed (plain decimals). */
export interface SpectrumRow {
  wavelength: string;
  data: string;
}

export interface ParsedTable {
  rows: SpectrumRow[];
  /** First line, skipped because it is not two numbers (column titles). */
  header?: string;
  /** Lines that could not be read, 1-based. */
  errors: { line: number; message: string }[];
}

type Separator = '\t' | ';' | ',' | 'blank';

/** The separator the whole table uses: tab, `;`, blanks, else `,`. */
function separatorOf(lines: readonly string[]): Separator {
  if (lines.some((l) => l.includes('\t'))) return '\t';
  if (lines.some((l) => l.includes(';'))) return ';';
  if (lines.every((l) => l.split(/\s+/).length >= 2)) return 'blank';
  return ',';
}

function cellsOf(line: string, sep: Separator): string[] {
  const parts = sep === 'blank' ? line.split(/\s+/) : line.split(sep);
  return parts.map((c) => c.trim()).filter((c, i, all) => c !== '' || i < all.length - 1);
}

/**
 * Read a pasted or imported table. Accepts tab, `;`, `,` or blank
 * separators, a decimal comma when `,` does not separate the columns, a
 * header row, blank lines and `#` comment lines. Extra columns are an error.
 */
export function parseTable(text: string): ParsedTable {
  const numbered = text
    .split(/\r?\n/)
    .map((l, i) => ({ line: i + 1, text: l.trim() }))
    .filter((l) => l.text !== '' && !l.text.startsWith('#'));
  const out: ParsedTable = { rows: [], errors: [] };
  if (numbered.length === 0) return out;
  // Column titles do not decide the separator.
  const first = numbered[0];
  const body = numbered.slice(1).map((l) => l.text);
  const sep = separatorOf(body.length > 0 ? body : [first?.text ?? '']);
  for (const [k, { line, text: l }] of numbered.entries()) {
    const cells = cellsOf(l, sep)
      .map((c) => c.replace(/^"(.*)"$/, '$1').trim())
      .map((c) => (sep === ',' ? c : c.replace(',', '.')));
    const numbers = cells.map((c) => parseDecimal(c));
    if (k === 0 && numbers.slice(0, 2).some((n) => n === undefined)) {
      out.header = l;
      continue;
    }
    if (cells.length !== 2) {
      out.errors.push({
        line,
        message: `expected 2 columns (wavelength, data), found ${cells.length}`,
      });
      continue;
    }
    const [w = '', d = ''] = cells;
    if (numbers[0] === undefined || numbers[1] === undefined) {
      out.errors.push({ line, message: `not two numbers: ${l}` });
      continue;
    }
    out.rows.push({ wavelength: w, data: d });
  }
  return out;
}

/** D14: the parser reads a wavelength in ]0, INF). */
export const WAVELENGTH: ParamSpec = {
  type: 'real',
  required: true,
  min: { value: 0, open: true },
  spec: 'spectrum',
};

/** Bounds of the data: those of the use (a reflectivity in [0, 1]), at least [0, INF). */
export function dataSpec(use: ParamSpec): ParamSpec {
  return {
    type: 'real',
    required: true,
    min: use.min ?? { value: 0 },
    ...(use.max ? { max: use.max } : {}),
    spec: use.spec,
  };
}

export interface RowErrors {
  wavelength?: string;
  data?: string;
}

/**
 * Errors of each row: the bounds, and a wavelength given twice (the parser
 * sorts the list and rejects duplicates; any order is fine).
 */
export function checkRows(rows: readonly SpectrumRow[], use: ParamSpec): RowErrors[] {
  const data = dataSpec(use);
  const seen = new Map<number, number>();
  return rows.map((r, i) => {
    const e: RowErrors = {};
    const we = checkComponent(WAVELENGTH, r.wavelength);
    if (we) e.wavelength = we;
    else {
      const w = parseDecimal(r.wavelength) as number;
      const first = seen.get(w);
      if (first !== undefined) e.wavelength = `duplicated wavelength (row ${first + 1})`;
      else seen.set(w, i);
    }
    const de = checkComponent(data, r.data);
    if (de) e.data = de;
    return e;
  });
}

/**
 * The unit pitfall: Solstice examples use µm (0.3–4), spreadsheets often
 * hold nm. Wavelengths above 100 most likely are nm.
 */
export function looksLikeNanometres(rows: readonly SpectrumRow[]): boolean {
  return rows.some((r) => (parseDecimal(r.wavelength) ?? 0) > 100);
}

/** nm → µm, written as the shortest decimal. */
export function toMicrometres(rows: readonly SpectrumRow[]): SpectrumRow[] {
  return rows.map((r) => {
    const w = parseDecimal(r.wavelength);
    return w === undefined ? r : { ...r, wavelength: String(w / 1000) };
  });
}

/** Tab-separated values with a header row, for a spreadsheet. */
export function toTsv(rows: readonly SpectrumRow[]): string {
  return ['wavelength\tdata', ...rows.map((r) => `${r.wavelength}\t${r.data}`)].join('\n') + '\n';
}
