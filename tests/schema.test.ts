import { isMap, type YAMLMap } from 'yaml';
import { describe, expect, it } from 'vitest';
import { readShapeParams, type SupportedShape } from '../src/schema/shapes';
import { loadYaml } from '../src/yaml/load';

function read(shape: SupportedShape, flow: string) {
  const { doc } = loadYaml(flow);
  if (!isMap(doc.contents)) throw new Error('fixture must be a mapping');
  return readShapeParams(doc, shape, doc.contents as YAMLMap);
}
const errors = (r: ReturnType<typeof read>) => r.diagnostics.map((d) => d.message);

describe('cuboid params (spec: solstice-format.md#cuboid)', () => {
  it('accepts a positive size', () => {
    expect(read('cuboid', '{size: [1, 2, 3]}').values).toEqual({ size: [1, 2, 3] });
  });
  it('rejects a zero component (open bound)', () => {
    expect(errors(read('cuboid', '{size: [1, 0, 3]}'))).toEqual([
      'cuboid: `size` components must be in ]0, INF)',
    ]);
  });
  it('rejects a size with 2 components', () => {
    expect(errors(read('cuboid', '{size: [1, 2]}'))).toHaveLength(1);
  });
  it('requires size', () => {
    expect(errors(read('cuboid', '{}'))).toEqual(['cuboid: missing required parameter `size`']);
  });
});

describe('cylinder params (spec: solstice-format.md#cylinder)', () => {
  it('applies defaults slices = 16, stacks = 1', () => {
    expect(read('cylinder', '{height: 2, radius: 1}').values).toEqual({
      height: 2,
      radius: 1,
      slices: 16,
      stacks: 1,
    });
  });
  it('requires height and radius > 0', () => {
    expect(errors(read('cylinder', '{height: 0, radius: -1}'))).toEqual([
      'cylinder: `height` = 0 is out of ]0, INF)',
      'cylinder: `radius` = -1 is out of ]0, INF)',
    ]);
  });
  it('bounds slices to [4, 4096] and stacks to [1, 4096]', () => {
    expect(read('cylinder', '{height: 1, radius: 1, slices: 4, stacks: 4096}').diagnostics).toEqual(
      [],
    );
    expect(errors(read('cylinder', '{height: 1, radius: 1, slices: 3, stacks: 0}'))).toHaveLength(
      2,
    );
    expect(errors(read('cylinder', '{height: 1, radius: 1, slices: 4097}'))).toHaveLength(1);
  });
  it('requires integer slices', () => {
    expect(errors(read('cylinder', '{height: 1, radius: 1, slices: 4.5}'))).toEqual([
      'cylinder: `slices` must be an integer',
    ]);
  });
  it('rejects unknown parameters', () => {
    expect(errors(read('cylinder', '{height: 1, radius: 1, size: 2}'))).toEqual([
      'cylinder: unknown parameter `size`',
    ]);
  });
});

describe('sphere params (spec: solstice-format.md#sphere)', () => {
  it('defaults to slices 16, stacks 8', () => {
    expect(read('sphere', '{radius: 1}').values).toEqual({ radius: 1, slices: 16, stacks: 8 });
  });
  it('defaults stacks to slices / 2 (integer division)', () => {
    expect(read('sphere', '{radius: 1, slices: 33}').values.stacks).toBe(16);
  });
  it('bounds stacks to [2, 4096]', () => {
    expect(errors(read('sphere', '{radius: 1, stacks: 1}'))).toHaveLength(1);
  });
});

describe('stl params (spec: solstice-format.md#stl)', () => {
  it('reads the path', () => {
    expect(read('stl', '{path: a/b.stl}').values).toEqual({ path: 'a/b.stl' });
  });
  it('requires a non-empty path', () => {
    expect(errors(read('stl', '{path: ""}'))).toHaveLength(1);
    expect(errors(read('stl', '{}'))).toHaveLength(1);
  });
});

describe('diagnostic positions', () => {
  it('points at the offending value', () => {
    const text = '{height: 1, radius: -2}';
    const r = read('cylinder', text);
    const [start, end] = r.diagnostics[0]!.range!;
    expect(text.slice(start, end)).toBe('-2');
  });
});
