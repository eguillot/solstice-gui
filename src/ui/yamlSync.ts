import { eolOf } from '../edit/lists';
import type { Patch } from '../edit/patch';
import type { OutlineNode } from '../model/outline';

/** The part of CodeMirror's `ChangeSet` used here (kept structural: no CodeMirror import). */
export interface Changes {
  iterChanges(
    f: (
      fromA: number,
      toA: number,
      fromB: number,
      toB: number,
      inserted: { toString(): string },
    ) => void,
  ): void;
}

/**
 * A text as CodeMirror holds it, where every line break is one character
 * (`\n`), with positions converted both ways: the store's text keeps the
 * file's own breaks, two characters in a CRLF file.
 */
export interface PaneText {
  readonly doc: string;
  /** Position in the text → in the pane (inside a CRLF: before the break). */
  toPane(pos: number): number;
  /** Position in the pane → in the text. */
  toText(pos: number): number;
}

export function paneText(text: string): PaneText {
  /** Where each CRLF starts, in the text; in the pane, the i-th is at `crlf[i] - i`. */
  const crlf: number[] = [];
  for (let i = text.indexOf('\r\n'); i >= 0; i = text.indexOf('\r\n', i + 2)) crlf.push(i);
  /** How many CRLFs start before `pos`, given where the i-th one starts. */
  const before = (pos: number, start: (at: number, i: number) => number) => {
    let low = 0;
    let high = crlf.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (start(crlf[mid] ?? 0, mid) < pos) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  return {
    doc: text.replace(/\r\n?/g, '\n'),
    toPane: (pos) => pos - before(pos, (at) => at),
    toText: (pos) => pos + before(pos, (at, i) => at - i),
  };
}

/**
 * The changes of one CodeMirror transaction as patches of `text`, the store's
 * text before them, applied in order. Line breaks typed or pasted are written
 * as the file's own.
 * CodeMirror gives the changes in positions of the old document, in increasing
 * order: applied last first, none of them moves another.
 */
export function patchesOf(changes: Changes, text: string): Patch[] {
  const { toText } = paneText(text);
  const eol = eolOf(text);
  const out: Patch[] = [];
  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const insert = inserted.toString().replaceAll('\n', eol);
    out.unshift({ start: toText(fromA), end: toText(toA), insert });
  });
  return out;
}

/**
 * The deepest outline node whose source contains `pos`, for selecting the
 * node under the cursor of the YAML pane, or at the place of a solver error.
 * Where one node ends and the next starts, the one that starts. Nodes reached
 * through an alias are skipped with their subtree: their range is the anchored
 * node's, which the anchored node itself already covers where it is written.
 */
export function nodeAt(nodes: readonly OutlineNode[], pos: number): OutlineNode | undefined {
  const written = nodes.filter((n) => !n.viaAlias && n.range && pos >= n.range[0]);
  const hit =
    written.find((n) => n.range && pos < n.range[1]) ??
    written.find((n) => n.range && pos === n.range[1]);
  return hit && (nodeAt(hit.children, pos) ?? hit);
}
