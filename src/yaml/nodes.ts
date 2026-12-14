import {
  isAlias,
  visit,
  type Alias,
  isMap,
  isPair,
  isScalar,
  isSeq,
  type Document,
  type Node,
  type YAMLMap,
} from 'yaml';
import type { Range } from './types';

/** Alias → anchored node, per parsed document (documents are never mutated). */
const aliasIndex = new WeakMap<Document, WeakMap<Alias, Node | undefined>>();

/**
 * Targets of every alias of `doc`, found in one pass. `Alias.resolve(doc)`
 * walks the whole document on each call, which made a field of 1 000
 * template instances take seconds to load (quadratic). Same rule as the
 * `yaml` library and libyaml: an alias refers to the last node with that
 * anchor before it, in document order.
 */
function aliasTargets(doc: Document): WeakMap<Alias, Node | undefined> {
  let index = aliasIndex.get(doc);
  if (index) return index;
  const built = new WeakMap<Alias, Node | undefined>();
  const anchors = new Map<string, Node>();
  visit(doc, {
    Node(_, node) {
      if (isAlias(node)) built.set(node, anchors.get(node.source));
      else if (node.anchor) anchors.set(node.anchor, node);
    },
  });
  aliasIndex.set(doc, built);
  index = built;
  return index;
}

/** Follow an alias to its anchored node (one level; YAML forbids alias chains). */
export function deref(doc: Document, node: unknown): { node: unknown; alias?: string } {
  if (isAlias(node)) {
    return { node: aliasTargets(doc).get(node), alias: node.source };
  }
  return { node };
}

/** Value of `key` in a mapping, or undefined. Does not resolve aliases. */
export function getValue(map: YAMLMap, key: string): unknown {
  for (const pair of map.items) {
    if (isPair(pair) && isScalar(pair.key) && pair.key.value === key) return pair.value;
  }
  return undefined;
}

/** Scalar value of `key` (resolving an alias), or undefined. */
export function getScalar(doc: Document, map: YAMLMap, key: string): unknown {
  const { node } = deref(doc, getValue(map, key));
  return isScalar(node) ? node.value : undefined;
}

/**
 * Text of a scalar as Solstice sees it: libyaml has no types, so `2025`,
 * `1.0`, `yes` or `~` are the strings "2025", "1.0", "yes", "~" (the source
 * text, not the YAML 1.1 value). Undefined for non-scalars.
 */
export function scalarText(node: unknown): string | undefined {
  if (!isScalar(node)) return undefined;
  if (typeof node.value === 'string') return node.value;
  return node.source ?? String(node.value);
}

/** `scalarText` of `key` (resolving an alias), or undefined. */
export function getText(doc: Document, map: YAMLMap, key: string): string | undefined {
  return scalarText(deref(doc, getValue(map, key)).node);
}

/** Keys of a mapping, in document order. */
export function keysOf(map: YAMLMap): string[] {
  const keys: string[] = [];
  for (const pair of map.items) {
    if (isPair(pair) && isScalar(pair.key)) keys.push(String(pair.key.value));
  }
  return keys;
}

/** `[start, end)` source span of a node (without trailing comments), if parsed. */
export function nodeRange(node: unknown): Range | undefined {
  if (isMap(node) || isSeq(node) || isScalar(node) || isAlias(node)) {
    const r = (node as Node).range;
    if (r) return [r[0], r[1]];
  }
  return undefined;
}

/** Anchor name declared on a node (`&name`), if any. */
export function anchorOf(node: unknown): string | undefined {
  if (isMap(node) || isSeq(node) || isScalar(node)) return node.anchor ?? undefined;
  return undefined;
}

/** Union of two ranges. */
export function spanRange(a: Range | undefined, b: Range | undefined): Range | undefined {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
}

/** Compact one-line rendering of a scalar or small collection, for labels. */
export function brief(doc: Document, value: unknown, max = 40): string {
  const { node } = deref(doc, value);
  let s: string;
  if (isScalar(node)) s = String(node.value);
  else if (isSeq(node) || isMap(node)) s = JSON.stringify(node.toJSON(doc));
  else s = '';
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Source text of `range`, re-indented for display: the first line gets back
 * its column offset, then the common indentation is removed.
 */
export function sourceSnippet(text: string, range: Range): string {
  const lineStart = text.lastIndexOf('\n', range[0] - 1) + 1;
  const column = range[0] - lineStart;
  const lines = (' '.repeat(column) + text.slice(range[0], range[1])).split(/\r?\n/);
  const indents = lines.filter((l) => l.trim() !== '').map((l) => /^ */.exec(l)?.[0].length ?? 0);
  const common = indents.length > 0 ? Math.min(...indents) : 0;
  return lines
    .map((l) => l.slice(common))
    .join('\n')
    .trimEnd();
}
