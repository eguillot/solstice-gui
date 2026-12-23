import {
  isAlias,
  isMap,
  isPair,
  isSeq,
  visit,
  type Alias,
  type Document,
  type Node,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { deref, nodeRange } from '../yaml/nodes';
import type { Range } from '../yaml/types';
import type { Patch } from './patch';

/**
 * M3 alias policy, "local copy": replace one `*alias` by a copy of the text
 * of its anchored node, so that this usage can be edited alone (the
 * yaml-roundtrip skill). The other choice, "edit for all", needs no patch of
 * its own: the form edits the anchored text (`setField` with `shared`).
 *
 * The copy:
 * - leaves out the anchor `&name` of the node (it stays on the original), and
 *   the anchors inside it: a second `&x` would capture the aliases written
 *   after the copy. Aliases inside the copy then refer to the original's
 *   nodes, which hold the same text;
 * - is re-indented to its new column, and starts on a new line after `key:`
 *   when it is a block collection;
 * - in a flow collection (`children: [*tpl]`), a block copy cannot go: that
 *   collection is rewritten in block style, its other items kept as written,
 *   when it sits in a block context, holds no comment and each other item
 *   fits on one line. Otherwise the copy is refused (edit in the YAML tab);
 * - is refused when an alias inside it would name another node where it is
 *   written (an anchor redefined in between: `checkBindings`).
 */
export function duplicateAlias(
  text: string,
  doc: Document,
  alias: Alias,
  parent: YAMLMap | YAMLSeq,
): Patch {
  const copy = anchoredCopy(text, doc, alias);
  const at = nodeRange(alias);
  if (!at) throw new Error(`*${alias.source} has no source range`);
  checkBindings(doc, deref(doc, alias).node, at[0]);
  if (!parent.flow || !copy.block) return place(text, at, keyOf(parent, alias), copy);
  const holder = containerOf(doc, parent);
  if (holder?.flow) {
    throw new Error(`*${alias.source} is in nested flow collections: a block copy cannot go there`);
  }
  return place(text, rangeOf(parent), keyOf(holder, parent), {
    body: blockOf(text, parent, alias, copy),
    column: 0,
    block: true,
  });
}

/**
 * Aliases keep their text in the copy, so they resolve against the anchors in
 * force where the copy is written (the last `&name` before it), not where the
 * original is. Refuse the copy when one would then name another node, e.g.
 * an anchor redefined between the original and the copy (review #22).
 */
export function checkBindings(doc: Document, target: unknown, at: number): void {
  const inner: Alias[] = [];
  visit(target as Node, {
    Alias(_, node) {
      inner.push(node);
    },
  });
  if (inner.length === 0) return;
  // The definition of each anchor in force at `at`: the last one before it.
  const inForce = new Map<string, unknown>();
  visit(doc, {
    Node(_, node) {
      const start = nodeRange(node)?.[0];
      if (start === undefined) return undefined;
      if (start >= at) return visit.BREAK; // document order: nothing before `at` follows
      if (!isAlias(node) && node.anchor) inForce.set(node.anchor, node);
      return undefined;
    },
  });
  for (const a of inner) {
    if (inForce.get(a.source) !== deref(doc, a).node) {
      throw new Error(
        `*${a.source} inside the copy would name another &${a.source} (redefined before this place)`,
      );
    }
  }
}

interface Copy {
  /** Text, first line without its indentation. */
  body: string;
  /** Column the text was written at (its other lines are indented from it). */
  column: number;
  /** A block collection: cannot follow `key:` on the same line, nor go in a flow collection. */
  block: boolean;
}

const columnOf = (text: string, pos: number) => pos - (text.lastIndexOf('\n', pos - 1) + 1);

function rangeOf(node: unknown): Range {
  const r = nodeRange(node);
  if (!r) throw new Error('node without a source range');
  return r;
}

/** Text of the anchored node of `alias`, without the anchors in it. */
function anchoredCopy(text: string, doc: Document, alias: Alias): Copy {
  const target = deref(doc, alias).node;
  if (!target) throw new Error(`*${alias.source} has no anchored node`);
  const [start, end] = rangeOf(target);
  let body = text.slice(start, end).replace(/\s+$/, '');
  const cuts = anchorsIn(text, target, start).filter((a) => a.node !== target);
  for (const { cut } of cuts.sort((a, b) => b.cut[0] - a.cut[0])) {
    body = body.slice(0, cut[0] - start) + body.slice(cut[1] - start);
  }
  const block = (isMap(target) || isSeq(target)) && !target.flow;
  return { body, column: columnOf(text, start), block };
}

export interface AnchorText {
  node: Node;
  name: string;
  /** Span of `&name`. */
  token: [number, number];
  /** Span to cut so that nothing is left of it: `&name` and the blanks around. */
  cut: [number, number];
}

/** Blanks, comments and a tag: all that can stand between `&name` and its node. */
const BETWEEN = /^(?:\s|#[^\n]*\n|!\S*)*$/;

/**
 * Span of the `&name` of `node`, written after offset `from`: the first one
 * with nothing but blanks, comments and a tag up to the node, since such a
 * comment can mention `&name` too.
 */
export function ownAnchor(text: string, node: Node, from: number): [number, number] | undefined {
  const r = nodeRange(node);
  if (!r || isAlias(node) || !node.anchor) return undefined;
  const token = `&${node.anchor}`;
  let found: [number, number] | undefined;
  for (
    let pos = text.lastIndexOf(token, r[0]);
    pos >= from;
    pos = pos > 0 ? text.lastIndexOf(token, pos - 1) : -1
  ) {
    const end = pos + token.length;
    // Not `&ab` when looking for `&a`.
    const own = !/\S/.test(text[end] ?? ' ') && BETWEEN.test(text.slice(end, r[0]));
    if (own) found = [pos, end];
    else if (found) break;
  }
  return found;
}

/** The anchors `&name` declared by `root` and inside it, written after offset `from`. */
export function anchorsIn(text: string, root: unknown, from: number): AnchorText[] {
  const found: AnchorText[] = [];
  visit(root as Node, {
    Node(_, node) {
      if (isAlias(node) || !node.anchor) return;
      const token = ownAnchor(text, node, from);
      if (!token) return;
      let [a, b] = token;
      while (text[b] === ' ') b++;
      if (b >= text.length || /[\r\n]/.test(text[b] ?? '')) {
        while (a > from && text[a - 1] === ' ') a--; // `key: &x⏎` → `key:⏎`
      }
      found.push({ node, name: node.anchor, token, cut: [a, b] });
    },
  });
  return found;
}

/** The key (start offset) of the pair whose value is `value`, if `parent` is a mapping. */
function keyOf(parent: unknown, value: unknown): number | undefined {
  if (!isMap(parent)) return undefined;
  const pair = parent.items.find((p) => isPair(p) && p.value === value);
  return pair ? nodeRange(pair.key)?.[0] : undefined;
}

/** The collection holding `node` (undefined at the top). */
function containerOf(doc: Document, node: Node): YAMLMap | YAMLSeq | undefined {
  let found: YAMLMap | YAMLSeq | undefined;
  visit(doc, {
    Node(_, n, path) {
      if (n !== node) return undefined;
      const up = path[path.length - 1];
      const holder = isPair(up) ? path[path.length - 2] : up;
      if (isMap(holder) || isSeq(holder)) found = holder;
      return visit.BREAK;
    },
  });
  return found;
}

/** Replace `at` by `copy`: after `key:` on a new line when it is a block, else in place. */
function place(
  text: string,
  at: readonly [number, number],
  keyStart: number | undefined,
  copy: Copy,
): Patch {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  if (copy.block && keyStart !== undefined) {
    // `key: *a` → `key:⏎  <block>`, two columns right of the key.
    const col = columnOf(text, keyStart) + 2;
    let from = at[0];
    while (from > 0 && text[from - 1] === ' ') from--;
    const body = reindent(copy.body, col - copy.column).replace(/\r?\n/g, eol);
    return { start: from, end: at[1], insert: eol + ' '.repeat(col) + body };
  }
  const body = reindent(copy.body, columnOf(text, at[0]) - copy.column);
  return { start: at[0], end: at[1], insert: body.replace(/\r?\n/g, eol) };
}

/**
 * Block-style text (column 0) of the flow collection `parent`, with `alias`
 * replaced by its block copy and the other items as written.
 */
function blockOf(text: string, parent: YAMLMap | YAMLSeq, alias: Alias, copy: Copy): string {
  const refuse = (why: string) => {
    throw new Error(
      `*${alias.source} is in a flow collection ${why}: a block copy cannot go there`,
    );
  };
  // Comments between the items would be lost.
  const [start, end] = rangeOf(parent);
  let inside = text.slice(start, end);
  const spans: Range[] = [];
  for (const item of parent.items) {
    for (const part of isPair(item) ? [item.key, item.value] : [item]) {
      const r = nodeRange(part);
      if (r) spans.push(r);
    }
  }
  for (const [s, e] of spans.sort((a, b) => b[0] - a[0])) {
    inside = inside.slice(0, s - start) + inside.slice(e - start);
  }
  if (inside.includes('#')) refuse('with comments');

  const one = (node: unknown): string => {
    const t = text.slice(...rangeOf(node));
    if (/[\r\n]/.test(t)) refuse('whose items span several lines');
    return t;
  };
  const copied = (indent: number) => reindent(copy.body, indent - copy.column);
  const lines: string[] = [];
  for (const item of parent.items) {
    if (isPair(item)) {
      const key = one(item.key);
      if (item.value === alias) lines.push(`${key}:\n  ${copied(2)}`);
      else if (item.value === null || nodeRange(item.value)?.[0] === nodeRange(item.value)?.[1])
        lines.push(`${key}:`);
      else lines.push(`${key}: ${one(item.value)}`);
    } else {
      lines.push(item === alias ? `- ${copied(2)}` : `- ${one(item)}`);
    }
  }
  return lines.join('\n');
}

/** Shift every line but the first by `delta` columns. */
function reindent(body: string, delta: number): string {
  if (delta === 0) return body;
  return body
    .split('\n')
    .map((line, i) => {
      if (i === 0 || line.trim() === '') return line;
      if (delta > 0) return ' '.repeat(delta) + line;
      const spaces = /^ */.exec(line)?.[0].length ?? 0;
      return line.slice(Math.min(spaces, -delta));
    })
    .join('\n');
}
