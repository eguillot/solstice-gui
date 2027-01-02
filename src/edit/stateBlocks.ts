import type { Vec3 } from '../geometry/transform';

/**
 * Heliostat states as they are kept in the file (ADR 0010): the changed lines
 * between two comments, with the original lines in comments above them, so that
 * the original comes back byte for byte, also after the file was saved.
 *
 *     # solstice-gui: disabled, up. Original:
 *     #|      zx_pivot: *aim
 *           transform: {rotation: [90, 0, 0]}
 *     # solstice-gui: end
 */

export type Toward = 'up' | 'down' | 'left' | 'right';

/** How a heliostat is off, with the values the user gave. Angles in degrees. */
export type OffState =
  /** Follows the sun and aims at a point, in world coordinates. */
  | { state: 'standby'; position: Vec3 }
  /** Follows the sun and aims `angle` away from its `direction`; left and right as seen along it. */
  | { state: 'standby'; angle: number; toward: Toward }
  /** At rest: the direction its mirrors face, in world coordinates. */
  | { state: 'disabled'; normal: Vec3 };

/** A number as the file gets it: 6 decimals, which is a micrometre or a millionth of a degree. */
export const numberText = (v: number): string => String(Number(v.toFixed(6)) + 0);
export const vectorText = (v: Vec3): string => `[${v.map(numberText).join(', ')}]`;

/** Rest directions with a name: +X read as east and +Y as north, like the example plants. */
export const NAMED = {
  up: [0, 0, 1],
  down: [0, 0, -1],
  north: [0, 1, 0],
  south: [0, -1, 0],
  east: [1, 0, 0],
  west: [-1, 0, 0],
} satisfies Record<string, Vec3>;

const words = (v: Vec3) => v.map(numberText).join(' ');

/** The state and its values, as the first line of a block says them. */
export function stateLabel(s: OffState): string {
  if (s.state === 'disabled') {
    const text = words(s.normal);
    const named = Object.entries(NAMED).find(([, v]) => words(v) === text);
    return `disabled, ${named ? named[0] : text}`;
  }
  return 'position' in s
    ? `standby, at ${words(s.position)}`
    : `standby, ${numberText(s.angle)} deg ${s.toward}`;
}

const NUMBER = String.raw`-?\d+(?:\.\d+)?(?:e[-+]?\d+)?`;
const POINT = `(${NUMBER}) (${NUMBER}) (${NUMBER})`;
const AT = new RegExp(`^standby, at ${POINT}$`);
const ANGLE = new RegExp(`^standby, (${NUMBER}) deg (up|down|left|right)$`);
const FACING = new RegExp(`^disabled, (?:(${Object.keys(NAMED).join('|')})|${POINT})$`);

const vector = (m: RegExpExecArray, from: number): Vec3 => [
  Number(m[from]),
  Number(m[from + 1]),
  Number(m[from + 2]),
];

/** The reverse of `stateLabel`; undefined for anything else. */
export function readStateLabel(label: string): OffState | undefined {
  const at = AT.exec(label);
  if (at) return { state: 'standby', position: vector(at, 1) };
  const angle = ANGLE.exec(label);
  if (angle) return { state: 'standby', angle: Number(angle[1]), toward: angle[2] as Toward };
  const facing = FACING.exec(label);
  if (!facing) return undefined;
  const normal = facing[1] ? NAMED[facing[1] as keyof typeof NAMED] : vector(facing, 2);
  return { state: 'disabled', normal };
}

export interface StateBlock {
  state: OffState;
  /** Span in the file, both comments included. */
  start: number;
  end: number;
  text: string;
  /** What the file had there; empty for the copy of a template. */
  original: string;
  /** The lines written in its place. */
  lines: string;
  /** Where `original` starts in the text with every block undone. */
  at: number;
}

const MARK = '# solstice-gui: ';
const HEAD = /^ *# solstice-gui: (.+)\. Original:[ \t]*\r?\n?$/;
const END = /^ *# solstice-gui: end[ \t]*(\r?\n)?$/;

/**
 * The state blocks of a file, in order. Comments that do not form a whole
 * block (no end, a state that does not read) are left alone, like any comment.
 */
export function readBlocks(text: string): StateBlock[] {
  const blocks: StateBlock[] = [];
  let removed = 0; // characters that undoing the blocks so far takes away
  const lineAt = (at: number) => {
    const nl = text.indexOf('\n', at);
    return text.slice(at, nl < 0 ? text.length : nl + 1);
  };
  for (let mark = text.indexOf(MARK); mark >= 0;) {
    const start = text.lastIndexOf('\n', mark - 1) + 1;
    const head = lineAt(start);
    const state = readStateLabel(HEAD.exec(head)?.[1] ?? '');
    let at = start + head.length;
    const next = (from: number) => text.indexOf(MARK, from);
    if (!state) {
      mark = next(at);
      continue;
    }
    let original = '';
    while (text.startsWith('#|', at)) {
      const line = lineAt(at);
      original += line.slice(2);
      at += line.length;
    }
    const from = at;
    const close = next(at);
    const closing = close < 0 ? 0 : text.lastIndexOf('\n', close - 1) + 1;
    const end = close < 0 ? null : END.exec(lineAt(closing));
    if (!end || closing < from) {
      mark = close;
      continue;
    }
    // The file's last line had no break: it got one to be written in a block.
    if (!end[1]) original = original.replace(/\r?\n$/, '');
    const stop = closing + end[0].length;
    blocks.push({
      state,
      start,
      end: stop,
      text: text.slice(start, stop),
      original,
      lines: text.slice(from, closing),
      at: start - removed,
    });
    removed += stop - start - original.length;
    mark = next(stop);
  }
  return blocks;
}

/**
 * Where a line added after the last item or key of a list or mapping goes, when
 * its lines end at `at`: after the block that ends there, which holds only the
 * original of what it changes. `first`: the first item or key. A block that
 * starts before it holds the whole list or mapping, the added line too.
 */
export function afterBlock(text: string, first: number, at: number): number {
  if (!text.startsWith(MARK, at)) return at;
  const block = readBlocks(text).find((b) => b.start < at && at < b.end);
  if (!block) return at;
  const lines = at - block.lines.length;
  return lines + block.lines.search(/\S/) < first ? at : block.end;
}

/** The file with every block undone. */
export function withoutBlocks(text: string, blocks: readonly StateBlock[]): string {
  if (blocks.length === 0) return text;
  const parts: string[] = [];
  let at = 0;
  for (const b of blocks) {
    parts.push(text.slice(at, b.start), b.original);
    at = b.end;
  }
  return parts.join('') + text.slice(at);
}

/** A block: `lines` in place of the whole lines `original` (empty for a new copy). */
export function blockText(state: OffState, original: string, lines: string, eol: string): string {
  const closed = original === '' || original.endsWith('\n');
  const ended = (s: string) => (s === '' || s.endsWith('\n') ? s : s + eol);
  const commented = ended(original).replace(/[^\n]*\n/g, '#|$&');
  return (
    `${MARK}${stateLabel(state)}. Original:${eol}` +
    commented +
    ended(lines) +
    `${MARK}end${closed ? eol : ''}`
  );
}
