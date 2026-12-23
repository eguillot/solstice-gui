import type { Range } from './types';

/** The line breaks of libyaml, which gives Solstice its line numbers (YAML 1.1). */
const BREAK = /\r\n|[\n\r\u0085\u2028\u2029]/g;
/** Indentation and list dashes before the first item of a line. */
const LEAD = /^(?:[ \t]|-(?=[ \t]))*/;

/**
 * Offset in `text` of a place as Solstice's error messages give it
 * (`file:line:column`): both from 1, columns counted in characters (an emoji
 * is one), a byte order mark not counted. Without a column, the first item of
 * the line. A column past the end is the end of the line; undefined when there
 * is no such line.
 */
export function offsetAt(text: string, line: number, column?: number): number | undefined {
  if (!Number.isInteger(line) || line < 1) return undefined;
  let start = text.startsWith('\uFEFF') ? 1 : 0;
  let end = text.length;
  let current = 1;
  for (const m of text.matchAll(BREAK)) {
    if (current === line) {
      end = m.index;
      break;
    }
    current++;
    start = m.index + m[0].length;
  }
  if (current !== line) return undefined;
  const source = text.slice(start, end);
  if (column === undefined) return start + (LEAD.exec(source)?.[0].length ?? 0);
  const before = [...source].slice(0, Math.max(0, column - 1));
  return start + before.join('').length;
}

/** The word written at a place (see `offsetAt`), to mark it: empty at a separator or a line's end. */
export function wordAt(text: string, line: number, column?: number): Range | undefined {
  const start = offsetAt(text, line, column);
  if (start === undefined) return undefined;
  const word = /^[^\s,[\]{}]*/.exec(text.slice(start, start + 200));
  return [start, start + (word?.[0].length ?? 0)];
}
