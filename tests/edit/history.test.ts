import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTORY,
  MAX_STEPS,
  MERGE_WINDOW_MS,
  record,
  redo,
  undo,
} from '../../src/edit/history';

// ADR 0007: one history of text patches for every edit source.

const type = (text: string, at: number, s: string, now: number, h = EMPTY_HISTORY) =>
  record(h, text, [{ start: at, end: at, insert: s }], {
    label: 'Typing',
    mergeKey: 'typing',
    now,
  });

describe('history', () => {
  it('undoes and redoes a step exactly', () => {
    const r = record(EMPTY_HISTORY, 'radius: 1', [{ start: 8, end: 9, insert: '2.5' }], {
      label: 'Edit radius',
    });
    expect(r.text).toBe('radius: 2.5');
    const u = undo(r.history, r.text);
    expect(u?.text).toBe('radius: 1');
    const re = u && redo(u.history, u.text);
    expect(re?.text).toBe('radius: 2.5');
    expect(re?.history.undo).toHaveLength(1);
  });

  it('merges steps with the same key within the window', () => {
    const a = type('', 0, 'a', 0);
    const b = type(a.text, 1, 'b', MERGE_WINDOW_MS, a.history);
    expect(b.history.undo).toHaveLength(1);
    expect(undo(b.history, b.text)?.text).toBe('');
    const c = type(b.text, 2, 'c', 3 * MERGE_WINDOW_MS, b.history);
    expect(c.history.undo).toHaveLength(2);
    expect(undo(c.history, c.text)?.text).toBe('ab');
  });

  it('drops a merged step typed back to where it started (review #21)', () => {
    const a = type('x', 1, 'y', 0);
    const back = record(a.history, a.text, [{ start: 1, end: 2, insert: '' }], {
      label: 'Typing',
      mergeKey: 'typing',
      now: 10,
    });
    expect(back.text).toBe('x');
    expect(back.history.undo).toHaveLength(0);
  });

  it('does not merge different keys or keyless steps', () => {
    const a = type('', 0, 'a', 0);
    const b = record(a.history, a.text, [{ start: 1, end: 1, insert: 'b' }], {
      label: 'Form',
      now: 1,
    });
    expect(b.history.undo).toHaveLength(2);
  });

  it('drops the redo stack on a new edit', () => {
    const a = type('', 0, 'a', 0);
    const u = undo(a.history, a.text);
    expect(u?.history.redo).toHaveLength(1);
    const b = u && type(u.text, 0, 'b', 5000, u.history);
    expect(b?.history.redo).toHaveLength(0);
  });

  it('never merges into a redone step', () => {
    const a = type('', 0, 'a', 0);
    const u = undo(a.history, a.text);
    const r = u && redo(u.history, u.text);
    const b = r && type(r.text, 1, 'b', 1, r.history);
    expect(b?.history.undo).toHaveLength(2);
  });

  it('never merges typing into the step uncovered by an undo (review repro)', () => {
    const d = type('abc', 3, 'd', 0);
    const form = record(d.history, d.text, [{ start: 0, end: 1, insert: 'A' }], {
      label: 'Form',
      now: 200,
    });
    const u = undo(form.history, form.text);
    expect(u?.text).toBe('abcd');
    const e = u && type(u.text, 4, 'e', 400, u.history);
    expect(e?.history.undo).toHaveLength(2);
    expect(e && undo(e.history, e.text)?.text).toBe('abcd');
  });

  it('reports the patches it applied', () => {
    const p = [{ start: 0, end: 1, insert: 'X' }];
    const r = record(EMPTY_HISTORY, 'ab', p, { label: 'x' });
    expect(r.applied).toBe(p);
    expect(undo(r.history, r.text)?.applied).toEqual([{ start: 0, end: 1, insert: 'a' }]);
  });

  it('records nothing for an empty or no-op edit', () => {
    expect(record(EMPTY_HISTORY, 'x', [], { label: 'x' }).history).toBe(EMPTY_HISTORY);
    const same = record(EMPTY_HISTORY, 'x', [{ start: 0, end: 1, insert: 'x' }], { label: 'x' });
    expect(same.history).toBe(EMPTY_HISTORY);
  });

  it('keeps at most MAX_STEPS steps', () => {
    let h = EMPTY_HISTORY;
    let t = '';
    for (let i = 0; i < MAX_STEPS + 3; i++) {
      ({ text: t, history: h } = record(h, t, [{ start: 0, end: 0, insert: 'x' }], {
        label: 'x',
      }));
    }
    expect(h.undo).toHaveLength(MAX_STEPS);
  });

  it('returns null with nothing to undo or redo', () => {
    expect(undo(EMPTY_HISTORY, '')).toBeNull();
    expect(redo(EMPTY_HISTORY, '')).toBeNull();
  });
});
