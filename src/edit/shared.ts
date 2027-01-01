import { isMap, isPair, isScalar, isSeq, type Document, type Pair, type YAMLMap } from 'yaml';
import { emptyDescriptor } from '../schema/material';
import { getValue, keysOf, nodeRange } from '../yaml/nodes';
import { anchorNames, nextName } from './entities';
import { anchorsBefore, checkUnused, eolOf, itemSpan, type SharedKind } from './lists';
import { insertPair } from './params';
import type { Patch } from './patch';

/**
 * The top-level materials, media and spectra (M5): add one, and point a key
 * to one through an alias (spec: solstice-format.md#top-level). Nothing is
 * invented: a new item is empty, and reported until filled in.
 */

export type NewShared = 'material' | 'medium' | 'spectrum';

/** Top-level items that can hold an alias to each: a new one goes before the first of them. */
const USERS: Record<NewShared, readonly string[]> = {
  spectrum: ['sun', 'atmosphere', 'medium', 'material', 'geometry', 'template', 'entity'],
  medium: ['material', 'geometry', 'template', 'entity'],
  material: ['geometry', 'template', 'entity'],
};

/**
 * Where a new item goes before item `index`: after the previous one, so that
 * the comments above an item stay with it. Above the first item, a comment
 * that starts the file is its header and stays first.
 */
function placeBefore(text: string, start: number, previousEnd: number | undefined): number {
  if (previousEnd !== undefined) return previousEnd;
  let at = start;
  while (at > 0) {
    const line = text.lastIndexOf('\n', at - 2) + 1;
    if (!text.slice(line, at).trimStart().startsWith('#')) return at;
    at = line;
  }
  return start;
}

/**
 * Add an empty material (of `descriptor`), medium or spectrum with a free
 * anchor. An alias must follow its anchor, so it goes before the first item
 * that could use it, or at the end of the file.
 */
export function addShared(
  text: string,
  doc: Document,
  kind: NewShared,
  descriptor = 'matte',
): { patches: Patch[]; id: string } {
  const list = doc.contents;
  if (!isSeq(list) || list.items.length === 0) {
    throw new Error('Not added: the file is not a list of items');
  }
  const anchor = nextName(`${kind}_0`, anchorNames(doc));
  const value = emptyDescriptor(descriptor);
  const found = list.items.findIndex(
    (i) => isMap(i) && keysOf(i).some((k) => USERS[kind].includes(k)),
  );
  const index = found < 0 ? list.items.length : found;
  const previousEnd = index > 0 ? itemSpan(text, list, index - 1)[1] : undefined;
  const id = `${index}/${kind}`;

  if (list.flow) {
    const content = { material: `{${descriptor}: ${value}}`, medium: '{}', spectrum: '[]' }[kind];
    const item = `{${kind}: &${anchor} ${content}}`;
    const at = previousEnd ?? itemSpan(text, list, 0)[0];
    const insert = previousEnd === undefined ? `${item}, ` : `, ${item}`;
    return { patches: [{ start: at, end: at, insert }], id };
  }
  const eol = eolOf(text);
  const [first] = itemSpan(text, list, 0);
  const pad = /^ */.exec(text.slice(first))?.[0] ?? '';
  const lines = {
    material: [`- material: &${anchor}`, `    ${descriptor}: ${value}`],
    medium: [`- medium: &${anchor} {}`],
    spectrum: [`- spectrum: &${anchor} []`],
  }[kind];
  const body = lines.map((l) => pad + l).join(eol);
  const at = placeBefore(text, first, previousEnd);
  const open = at > 0 && text[at - 1] !== '\n'; // the file's last line has no break
  return { patches: [{ start: at, end: at, insert: open ? eol + body : body + eol }], id };
}

function pairOf(map: YAMLMap, key: string): Pair | undefined {
  return map.items.find((p): p is Pair => isPair(p) && isScalar(p.key) && p.key.value === key);
}

/** Anchors of the top-level items `kind` that the value of `key` in `map` can name. */
export function sharedFor(
  text: string,
  doc: Document,
  map: YAMLMap,
  key: string,
  kind: SharedKind,
): string[] {
  const at = nodeRange(getValue(map, key))?.[0] ?? insertPair(text, map, key, '').start;
  return anchorsBefore(doc, kind, at).map((m) => m.name);
}

/**
 * Patches writing `value` (`*mirror`, `{matte: {}}`) as the value of `key`
 * in `map`, in place of the old one, which is refused when it declares an
 * anchor used elsewhere.
 */
export function setValue(
  text: string,
  doc: Document,
  map: YAMLMap,
  key: string,
  value: string,
): Patch[] {
  const pair = pairOf(map, key);
  if (!pair) return [insertPair(text, map, key, value)];
  checkUnused(text, doc, pair.value, 'Not changed');
  const range = nodeRange(pair.key);
  if (!range) throw new Error(`\`${key}\` has no source range`);
  // From the colon: an anchor or a line break before the old value goes with it.
  const start = text.indexOf(':', range[1]) + 1;
  let end = Math.max(start, nodeRange(pair.value)?.[1] ?? start);
  while (end > start && /\s/.test(text[end - 1] ?? '')) end--;
  const insert = ` ${value}`;
  return text.slice(start, end) === insert ? [] : [{ start, end, insert }];
}
