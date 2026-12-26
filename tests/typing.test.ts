import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppStore, TYPING_PAUSE_MS, type AppStore } from '../src/app/store';

// ADR 0007: a scene slow to read waits for a pause in typing. What was typed is
// in the history and in `currentText` at once; anything else reads it first.

const TEXT = `- material: &m {matte: {reflectivity: 0.5}}
- entity: {name: a, geometry: [{sphere: {radius: 1}, material: *m}]}
- entity: {name: b, geometry: [{sphere: {radius: 2}, material: *m}]}
`;
const PATH = 'a.yaml';

let store: AppStore;
const s = () => store.getState();
const shown = () => s().file?.yaml.text;
const names = () => s().file?.outline.map((n) => n.label);
/** Type `insert` in the pane, at `at` of the current text. */
const type = (at: number, insert: string) =>
  s().edit([{ start: at, end: at, insert }], { label: 'Typing', mergeKey: 'typing', typing: true });
const LINE = '- material: &n {virtual: }\n';
const typeLine = () => [...LINE].forEach((c, i) => type(i, c));

async function open(slowMs: number): Promise<void> {
  store = createAppStore({ slowMs });
  const file = (path: string, text: string) => ({ path, blob: new Blob([text]) });
  await s().openFiles([file(PATH, TEXT), file('b.yaml', '- sun: {dni: 1}\n')], PATH);
}

beforeEach(async () => {
  await open(-1); // every scene is slow
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('typing in a scene slow to read', () => {
  it('keeps the exact text at once, and reads it after a pause, in one go', () => {
    const edits = s().editCount;
    typeLine();
    expect(s().currentText()).toBe(LINE + TEXT);
    expect(shown()).toBe(TEXT);
    expect(s().waiting).toBe(true);
    expect([...s().edited]).toEqual([PATH]);
    vi.advanceTimersByTime(TYPING_PAUSE_MS - 1);
    type(0, '#\n'); // the pause starts again
    vi.advanceTimersByTime(TYPING_PAUSE_MS - 1);
    expect(shown()).toBe(TEXT);
    vi.advanceTimersByTime(1);
    expect(shown()).toBe('#\n' + LINE + TEXT);
    expect(names()).toEqual(['n', 'm', 'a', 'b']);
    expect(s().waiting).toBe(false);
    expect(s().editCount).toBe(edits + 1);
  });

  it('follows the selection through all that was typed', () => {
    s().select('2/entity');
    typeLine();
    s().settle();
    expect(s().selection).toBe('3/entity');
  });

  it('undoes and redoes what is not read yet', () => {
    typeLine();
    s().undo();
    expect(shown()).toBe(TEXT);
    expect(s().currentText()).toBe(TEXT);
    expect(s().edited.size).toBe(0);
    vi.advanceTimersByTime(TYPING_PAUSE_MS);
    expect(shown()).toBe(TEXT);
    s().redo();
    expect(shown()).toBe(LINE + TEXT);
  });

  it('selects the node meant, though its id changed', () => {
    typeLine();
    s().reveal('1/entity'); // `a`, in the tree as shown
    expect(s().selection).toBe('2/entity');
    expect(shown()).toBe(LINE + TEXT);
  });

  it('is saved whole, and not written over by a late edit of the scene shown', () => {
    typeLine();
    s().markSaved();
    expect(s().edited.size).toBe(0);
    const at = TEXT.indexOf('radius: 1') + 8;
    s().edit([{ start: at, end: at + 1, insert: '9' }], { label: 'Edit radius' });
    expect(s().currentText()).toBe(LINE + TEXT);
    expect(shown()).toBe(LINE + TEXT);
  });

  it('goes with the text a host sets, and stays when another scene is shown', async () => {
    typeLine();
    s().replaceText(LINE + TEXT + '# end\n', { label: 'Host' });
    expect(shown()).toBe(LINE + TEXT + '# end\n');
    type(0, '#');
    vi.useRealTimers();
    await s().switchTo('b.yaml');
    expect(s().currentText()).toBe('- sun: {dni: 1}\n');
    await s().switchTo(PATH);
    expect(shown()).toBe('#' + LINE + TEXT + '# end\n');
  });
});

describe('a value typed in a field of a scene slow to read', () => {
  const at = TEXT.indexOf('radius: 1') + 8;
  /** As a field does: from the scene shown when it is written. */
  const write = (value: string) => () => {
    const from = shown()?.indexOf('radius: ') ?? -1;
    const end = shown()?.indexOf('}', from) ?? -1;
    s().edit([{ start: from + 8, end, insert: value }], { label: 'Set radius', mergeKey: 'r' });
  };
  const after = (value: string) => TEXT.slice(0, at) + value + TEXT.slice(at + 1);

  it('is written once, after a pause, and marks the file at once', () => {
    const edits = s().editCount;
    expect(s().writeTyped('r', write('3'))).toBe(true);
    s().writeTyped('r', write('34'));
    expect(shown()).toBe(TEXT);
    expect([...s().edited]).toEqual([PATH]);
    vi.advanceTimersByTime(TYPING_PAUSE_MS);
    expect(shown()).toBe(after('34'));
    expect(s().editCount).toBe(edits + 1);
  });

  it('is in the text, and undone, without waiting', () => {
    s().writeTyped('r', write('3'));
    expect(s().currentText()).toBe(after('3'));
    s().writeTyped('r', write('4'));
    s().undo();
    expect(shown()).toBe(TEXT);
    expect(s().edited.size).toBe(0);
  });

  it('is written before the one of another field, and before a selection', () => {
    s().writeTyped('r', write('3'));
    s().writeTyped('other', write('5'));
    expect(shown()).toBe(after('3'));
    s().select('2/entity');
    expect(shown()).toBe(after('5'));
    expect(s().selection).toBe('2/entity');
  });

  it('leaves the file unmarked when typed back to what it was', () => {
    s().writeTyped('r', write('1'));
    vi.advanceTimersByTime(TYPING_PAUSE_MS);
    expect(s().edited.size).toBe(0);
    expect(s().history.undo).toHaveLength(0);
  });
});

const PIVOT = '- sun: {dni: 1}\n- entity: {name: h, zx_pivot: {target: {direction: [0, 0, 1]}}}\n';

describe('typing while another scene is being read', () => {
  /** A scene whose reading ends when `done` is called. */
  function slowFile(path: string, text: string) {
    const blob = new Blob([text]);
    let done = () => {};
    const ready = new Promise<void>((resolve) => (done = resolve));
    const bytes = blob.arrayBuffer.bind(blob);
    const read = blob.text.bind(blob);
    blob.arrayBuffer = () => ready.then(bytes);
    blob.text = () => ready.then(read);
    return { file: { path, blob }, done };
  }
  const B = '- sun: {dni: 1}\n';
  const inField = () =>
    s().writeTyped('r', () => s().edit([{ start: 0, end: 0, insert: '#' }], { label: 'Set' }));

  for (const follow of ['pause', 'always'] as const) {
    for (const [where, typeOne] of [
      ['the pane', () => type(0, '#')],
      ['a field', inField],
    ] as const) {
      it(`keeps it in its own scene (${where}, ${follow})`, async () => {
        vi.useRealTimers();
        const b = slowFile('b.yaml', B);
        await s().openFiles([{ path: PATH, blob: new Blob([TEXT]) }, b.file], PATH);
        s().setFollowTyping(follow);
        const switching = s().switchTo('b.yaml');
        typeOne();
        b.done();
        await switching;
        expect(shown()).toBe(B);
        expect(s().currentText()).toBe(B);
        expect([...s().edited]).toEqual([PATH]);
        await s().switchTo(PATH);
        expect(shown()).toBe('#' + TEXT);
      });

      it(`drops it with the scene when files are opened (${where}, ${follow})`, async () => {
        vi.useRealTimers();
        s().setFollowTyping(follow);
        const next = slowFile(PATH, B); // the same name, in another folder
        const opening = s().openFiles([next.file]);
        typeOne();
        next.done();
        await opening;
        expect(s().currentText()).toBe(B);
        expect(s().waiting).toBe(false);
        expect(s().edited.size).toBe(0);
        type(0, '#');
        expect([...s().edited]).toEqual([PATH]);
      });
    }
  }
});

describe('the choice to wait or not', () => {
  it('follows at once in a slow scene, reading what waited', () => {
    typeLine();
    s().setFollowTyping('always');
    expect(shown()).toBe(LINE + TEXT);
    type(0, '#\n');
    expect(shown()).toBe('#\n' + LINE + TEXT);
    expect(s().waiting).toBe(false);
  });

  it('waits in a scene quick to read', async () => {
    vi.useRealTimers();
    await open(Infinity);
    vi.useFakeTimers();
    s().setFollowTyping('pause');
    type(0, '#\n');
    expect(shown()).toBe(TEXT);
    vi.advanceTimersByTime(TYPING_PAUSE_MS);
    expect(shown()).toBe('#\n' + TEXT);
  });

  it('is automatic for the sun too: from the time the pivots took to turn', async () => {
    vi.useRealTimers();
    store = createAppStore({ slowMs: 50 });
    await s().openFiles([{ path: PATH, blob: new Blob([PIVOT]) }]);
    vi.useFakeTimers();
    const pivots = () => s().file?.pivots;
    const turn = (azimuth: number) => {
      const before = pivots();
      s().setSun({ azimuth, elevation: 30 }, { typing: true });
      return pivots() !== before;
    };
    expect(turn(1)).toBe(true);
    vi.advanceTimersByTime(10);
    expect(turn(2)).toBe(true);
    // The interface takes 80 ms to follow.
    const slow = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 80);
    vi.advanceTimersByTime(10);
    slow.mockRestore();
    expect(turn(3)).toBe(false);
    s().setFollowTyping('always');
    expect(turn(4)).toBe(true);
  });
});

it('turns the pivots after a pause while the sun is typed, at once for a host', async () => {
  vi.useRealTimers();
  await s().openFiles([{ path: PATH, blob: new Blob([PIVOT]) }]);
  vi.useFakeTimers();
  s().setFollowTyping('pause');
  const pose = () => s().file?.pivots.poses.get('1/entity');
  s().setSun({ azimuth: 4, elevation: 30 }, { typing: true });
  s().setSun({ azimuth: 45, elevation: 30 }, { typing: true });
  expect(s().sun).toEqual({ azimuth: 45, elevation: 30 });
  expect(pose()).toBeUndefined();
  vi.advanceTimersByTime(TYPING_PAUSE_MS);
  const typed = pose();
  expect(typed).toBeDefined();
  s().setSun({ azimuth: 90, elevation: 30 });
  expect(pose()).not.toEqual(typed);
});

it('reads a scene quick to read at each character', async () => {
  vi.useRealTimers();
  await open(Infinity);
  type(0, '#\n');
  expect(shown()).toBe('#\n' + TEXT);
  expect(s().waiting).toBe(false);
});
