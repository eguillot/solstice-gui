import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { boundingBox, triangleCount } from '../../src/geometry/mesh';
import { parseStl } from '../../src/geometry/stl';
import { EXAMPLES } from '../helpers';
import { vertex } from './helpers';

const buffer = (b: Buffer): ArrayBuffer =>
  b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('parseStl (spec: solstice-format.md#stl)', () => {
  it('parses the ASCII example mesh', () => {
    const { mesh, binary } = parseStl(
      buffer(readFileSync(join(EXAMPLES, 'assets/control-room.stl'))),
    );
    expect(binary).toBe(false);
    expect(triangleCount(mesh)).toBe(8);
    expect(boundingBox(mesh)).toEqual([
      [0, 0, 0],
      [8, 6, 4],
    ]);
    // File order is kept (winding matters for Solstice's front side).
    expect([vertex(mesh, 0), vertex(mesh, 1), vertex(mesh, 2)]).toEqual([
      [0, 0, 0],
      [0, 6, 0],
      [8, 0, 0],
    ]);
  });

  it('parses a binary STL, even one whose header starts with "solid"', () => {
    const data = new ArrayBuffer(84 + 50);
    const view = new DataView(data);
    new TextEncoder().encodeInto('solid fake header', new Uint8Array(data, 0, 80));
    view.setUint32(80, 1, true);
    [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, k) => view.setFloat32(84 + 12 + k * 4, v, true));
    const { mesh, binary } = parseStl(data);
    expect(binary).toBe(true);
    expect(triangleCount(mesh)).toBe(1);
    expect(vertex(mesh, 1)).toEqual([1, 0, 0]);
  });

  it('rejects a malformed ASCII STL', () => {
    const bad = new TextEncoder().encode(
      'solid x\n facet normal 0 0 1\n outer loop\n vertex 0 0\n',
    );
    expect(() => parseStl(bad.buffer as ArrayBuffer)).toThrow(/Malformed/);
  });
});
