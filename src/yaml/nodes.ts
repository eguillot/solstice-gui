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
const aliasIndex = new WeakMap<Document, AliasIndex>();

interface AliasIndex {
  targets: WeakMap<Alias, Node | undefined>;
  /** Every node with an anchor, in document order. */
  anchored: Node[];
}

/**
 * Targets of every alias of `doc`, found in one pass. `Alias.resolve(doc)`
 * walks the whole document on each call, which made a field of 1 000
 * template instances take seconds to load (quadratic). Same rule as the
 * `yaml` library and libyaml: an alias refers to the last node with that
 * anchor before it, in document order.
 */
function indexOf(doc: Document): AliasIndex {
  const index = aliasIndex.get(doc);
  if (index) return index;
  const targets = new WeakMap<Alias, Node | undefined>();
  const anchored: Node[] = [];
  const anchors = new Map<string, Node>();
  visit(doc, {
    Node(_, node) {
      if (isAlias(node)) targets.set(node, anchors.get(node.source));
      else if (node.anchor) {
        anchors.set(node.anchor, node);
        anchored.push(node);
      }
    },
  });
  const built = { targets, anchored };
  aliasIndex.set(doc, built);
  return built;
}

/** The nodes of `doc` that declare an anchor, in document order. */
export const anchoredNodes = (doc: Document): readonly Node[] => indexOf(doc).anchored;

/** The node each anchor stands for at offset `at`: the last `&name` before it. */
export function anchorsInForce(doc: Document, at: number): Map<string, Node> {
  const inForce = new Map<string, Node>();
  for (const node of anchoredNodes(doc)) {
    if ((nodeRange(node)?.[0] ?? 0) >= at) break;
    if (node.anchor) inForce.set(node.anchor, node);
  }
  return inForce;
}

/** Follow an alias to its anchored node (one level; YAML forbids alias chains). */
export function deref(doc: Document, node: unknown): { node: unknown; alias?: string } {
  if (isAlias(node)) {
    return { node: indexOf(doc).targets.get(node), alias: node.source };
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
