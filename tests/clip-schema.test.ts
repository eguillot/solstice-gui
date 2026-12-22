import { isMap, isSeq, type Document, type YAMLMap } from 'yaml';
import { describe, expect, it } from 'vitest';
import { circleContour } from '../src/geometry/clip/polyclip';
import { MAX_POLYCLIPS, readClips } from '../src/schema/clip';
import { getValue } from '../src/yaml/nodes';
import { loadYaml } from '../src/yaml/load';
import { readFixture } from './helpers';

// spec: solstice-format.md#clip — rules of parse_clip / parse_polyclip / parse_circle

function read(flow: string) {
  const { doc } = loadYaml(`{clip: ${flow}}`);
  if (!isMap(doc.contents)) throw new Error('fixture must be a mapping');
  return readClips(doc, getValue(doc.contents as YAMLMap, 'clip'), 'plane');
}
const messages = (r: ReturnType<typeof read>) => r.diagnostics.map((d) => d.message);

describe('readClips', () => {
  it('applies the circle defaults: center [0, 0], 64 segments', () => {
    const r = read('[{operation: AND, circle: {radius: 2}}]');
    expect(r.diagnostics).toEqual([]);
    expect(r.clips).toEqual([
      { operation: 'AND', contour: circleContour(2, [0, 0], 64), range: expect.any(Array) },
    ]);
  });
  it('keeps the source range of each polyclip, for mesh diagnostics', () => {
    const flow = '[{operation: AND, circle: {radius: 2}}, {operation: SUB, circle: {radius: 1}}]';
    const r = read(flow);
    const text = `{clip: ${flow}}`;
    expect(r.clips.map((c) => text.slice(...c.range!))).toEqual([
      '{operation: AND, circle: {radius: 2}}',
      '{operation: SUB, circle: {radius: 1}}',
    ]);
  });
  it('reads polygons and keeps the declaration order', () => {
    const r = read(
      '[{operation: AND, vertices: [[0,0],[1,0],[0,1]]}, {operation: SUB, circle: {radius: 1, center: [1, 2], segments: 3}}]',
    );
    expect(r.clips.map((c) => c.operation)).toEqual(['AND', 'SUB']);
    expect(r.clips[0]!.contour).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
    ]);
    expect(r.clips[1]!.contour).toHaveLength(3);
  });
  it('requires a list', () => {
    expect(messages(read('{operation: AND}'))).toEqual([
      'plane: `clip` must be a list of polyclips',
    ]);
  });
  it(`accepts at most ${MAX_POLYCLIPS} polyclips (MAX_POLYCLIPS)`, () => {
    const one = '{operation: AND, circle: {radius: 1}}';
    expect(read(`[${Array(16).fill(one).join(',')}]`).diagnostics).toEqual([]);
    expect(messages(read(`[${Array(17).fill(one).join(',')}]`))).toEqual([
      'plane: too many polyclips (17 > 16)',
    ]);
  });
  it('requires operation AND or SUB (case-sensitive)', () => {
    expect(messages(read('[{circle: {radius: 1}}]'))).toEqual([
      'plane: clip[0]: missing required parameter `operation`',
    ]);
    expect(messages(read('[{operation: and, circle: {radius: 1}}]'))).toEqual([
      'plane: clip[0]: `operation` must be one of AND, SUB',
    ]);
  });
  it('requires exactly one contour', () => {
    expect(messages(read('[{operation: AND}]'))).toEqual([
      'plane: clip[0]: missing contour (`circle` or `vertices`)',
    ]);
    expect(
      messages(read('[{operation: AND, circle: {radius: 1}, vertices: [[0,0],[1,0],[0,1]]}]')),
    ).toEqual(['plane: clip[0]: `circle` and `vertices` are exclusive']);
  });
  it('rejects unknown keys', () => {
    expect(messages(read('[{operation: AND, circle: {radius: 1}, color: red}]'))).toEqual([
      'plane: clip[0]: unknown parameter `color`',
    ]);
  });
  it('bounds the circle: radius > 0, segments in [3, 4096]', () => {
    expect(messages(read('[{operation: AND, circle: {radius: 0}}]'))).toEqual([
      'plane clip[0] circle: `radius` = 0 is out of ]0, INF)',
    ]);
    expect(messages(read('[{operation: AND, circle: {radius: 1, segments: 2}}]'))).toEqual([
      'plane clip[0] circle: `segments` = 2 is out of [3, 4096]',
    ]);
    expect(read('[{operation: AND, circle: {radius: 1, segments: 4096}}]').diagnostics).toEqual([]);
    expect(messages(read('[{operation: AND, circle: {center: [0, 0]}}]'))).toEqual([
      'plane clip[0] circle: missing required parameter `radius`',
    ]);
  });
  it('requires at least 3 vertices of 2 numbers', () => {
    expect(messages(read('[{operation: AND, vertices: [[0,0],[1,0]]}]'))).toEqual([
      'plane: clip[0]: `vertices` needs at least 3 vertices',
    ]);
    expect(messages(read('[{operation: AND, vertices: [[0,0],[1,0],[0,1,2]]}]'))).toEqual([
      'plane: clip[0]: each vertex must be a list of 2 numbers',
    ]);
  });
  it('warns about a self-intersecting polygon but keeps it', () => {
    const r = read('[{operation: AND, vertices: [[0,0],[1,1],[1,0],[0,1]]}]');
    expect(r.diagnostics.map((d) => d.severity)).toEqual(['warning']);
    expect(r.clips).toHaveLength(1);
  });
});

describe('clips.yaml fixture', () => {
  const { doc } = loadYaml(readFixture('clips.yaml'));
  /** Every `clip` value of the document, in order. */
  function allClips(d: Document): unknown[] {
    const out: unknown[] = [];
    const visit = (n: unknown) => {
      if (isMap(n)) {
        for (const p of n.items) {
          if (isMap(p.key) || isSeq(p.key)) continue;
          if (String((p.key as { value?: unknown }).value) === 'clip') out.push(p.value);
          else visit(p.value);
        }
      } else if (isSeq(n)) n.items.forEach(visit);
    };
    visit(d.contents);
    return out;
  }
  it('reads every clip list without diagnostics, resolving the shared alias', () => {
    const lists = allClips(doc).map((c) => readClips(doc, c, 'fixture'));
    expect(lists.map((l) => l.diagnostics)).toEqual([[], [], []]);
    expect(lists.map((l) => l.clips.length)).toEqual([2, 2, 1]);
    expect(lists[2]!.clips[0]!.contour).toEqual(lists[1]!.clips[0]!.contour);
  });
});
