import { describe, expect, it } from 'vitest';
import {
  applyPatch,
  applyPatches,
  diffPatch,
  invertPatch,
  invertPatches,
  mapOffset,
  type Patch,
} from '../../src/edit/patch';

// ADR 0002 / 0007: edits are text patches; everything outside the span is kept.

const text = '- sun: {dni: 1000}\r\n- entity: {name: e}  # keep me\r\n';

describe('applyPatch', () => {
  it('replaces only the span', () => {
    const start = text.indexOf('1000');
    const out = applyPatch(text, { start, end: start + 4, insert: '900' });
    expect(out).toBe('- sun: {dni: 900}\r\n- entity: {name: e}  # keep me\r\n');
  });

  it('inserts and deletes', () => {
    expect(applyPatch('ab', { start: 1, end: 1, insert: 'X' })).toBe('aXb');
    expect(applyPatch('aXb', { start: 1, end: 2, insert: '' })).toBe('ab');
  });

  it('refuses offsets outside the text', () => {
    expect(() => applyPatch('ab', { start: 1, end: 3, insert: '' })).toThrow(RangeError);
    expect(() => applyPatch('ab', { start: 2, end: 1, insert: '' })).toThrow(RangeError);
    expect(() => applyPatch('ab', { start: -1, end: 0, insert: '' })).toThrow(RangeError);
    expect(() => applyPatch('ab', { start: 0.5, end: 1, insert: '' })).toThrow(RangeError);
  });
});

describe('invert', () => {
  it('undoes one patch exactly (BOM, CRLF and comments kept)', () => {
    const bom = '﻿' + text;
    const p: Patch = { start: 3, end: 6, insert: 'moon' };
    const after = applyPatch(bom, p);
    expect(applyPatch(after, invertPatch(bom, p))).toBe(bom);
  });

  it('undoes a sequence, last patch first', () => {
    const patches: Patch[] = [
      { start: 0, end: 1, insert: '#' },
      { start: 2, end: 5, insert: '' },
      { start: 0, end: 0, insert: 'X\n' },
    ];
    const after = applyPatches(text, patches);
    expect(applyPatches(after, invertPatches(text, patches))).toBe(text);
  });
});

describe('diffPatch', () => {
  it('is null for equal texts', () => {
    expect(diffPatch(text, text)).toBeNull();
  });

  it('finds the smallest span', () => {
    const b = text.replace('name: e', 'name: east');
    const p = diffPatch(text, b);
    const at = text.indexOf('e}') + 1; // 'e' is kept: only 'ast' is inserted
    expect(p).toEqual({ start: at, end: at, insert: 'ast' });
    expect(applyPatch(text, p as Patch)).toBe(b);
  });

  it('handles a repeated character at the edit', () => {
    const p = diffPatch('aaa', 'aaaa') as Patch;
    expect(applyPatch('aaa', p)).toBe('aaaa');
    expect(p.end - p.start).toBe(0);
  });

  it('never splits a surrogate pair', () => {
    const a = 'x\u{1F600}y';
    const b = 'x\u{1F601}y';
    const p = diffPatch(a, b) as Patch;
    expect(p).toEqual({ start: 1, end: 3, insert: '\u{1F601}' });
  });

  it('round-trips random edits', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n;
    for (let i = 0; i < 200; i++) {
      const a = text.slice(0, rnd(text.length));
      const start = rnd(a.length + 1);
      const end = start + rnd(a.length - start + 1);
      const b = a.slice(0, start) + 'ab'.repeat(rnd(3)) + a.slice(end);
      const p = diffPatch(a, b);
      expect(p ? applyPatch(a, p) : a).toBe(b);
    }
  });
});

describe('mapOffset', () => {
  const p: Patch = { start: 5, end: 8, insert: 'xxxxx' }; // +2
  it('keeps offsets before, shifts offsets after', () => {
    expect(mapOffset(4, p)).toBe(4);
    expect(mapOffset(5, p)).toBe(10); // inside: to the end by default
    expect(mapOffset(5, p, -1)).toBe(5);
    expect(mapOffset(8, p)).toBe(10);
    expect(mapOffset(9, p)).toBe(11);
  });

  it('places an offset at a pure insertion by assoc', () => {
    const ins: Patch = { start: 3, end: 3, insert: 'ab' };
    expect(mapOffset(3, ins)).toBe(5);
    expect(mapOffset(3, ins, -1)).toBe(3);
  });
});
