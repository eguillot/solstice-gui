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

describe('quadric params (spec: solstice-format.md#quadrics-common-rules)', () => {
  const AND = '{operation: AND, circle: {radius: 1}}';
  it('plane: clip required, slices defaults to 1 in [1, 4096]', () => {
    const r = read('plane', `{clip: [${AND}]}`);
    expect(r.diagnostics).toEqual([]);
    expect(r.values).toEqual({ slices: 1 });
    expect(r.clips).toHaveLength(1);
    expect(errors(read('plane', '{}'))).toEqual(['plane: missing required parameter `clip`']);
    expect(errors(read('plane', `{clip: [${AND}], slices: 0}`))).toEqual([
      'plane: `slices` = 0 is out of [1, 4096]',
    ]);
  });
  it('parabol: focal > 0, slices unset means automatic, in [4, 4096]', () => {
    expect(read('parabol', `{focal: 2, clip: [${AND}]}`).values).toEqual({ focal: 2 });
    expect(errors(read('parabol', `{focal: 0, clip: [${AND}]}`))).toEqual([
      'parabol: `focal` = 0 is out of ]0, INF)',
    ]);
    expect(errors(read('parabol', `{focal: 1, clip: [${AND}], slices: 3}`))).toEqual([
      'parabol: `slices` = 3 is out of [4, 4096]',
    ]);
  });
  it('parabolic-cylinder: focal and clip required', () => {
    expect(errors(read('parabolic-cylinder', '{}'))).toEqual([
      'parabolic-cylinder: missing required parameter `focal`',
      'parabolic-cylinder: missing required parameter `clip`',
    ]);
  });
  it('hyperbol: focals.real and focals.image > 0', () => {
    const r = read('hyperbol', `{focals: {real: 3, image: 1}, clip: [${AND}]}`);
    expect(r.diagnostics).toEqual([]);
    expect(r.values).toEqual({ focals: [3, 1] });
    expect(errors(read('hyperbol', `{focals: {real: 3}, clip: [${AND}]}`))).toEqual([
      'hyperbol focals: missing required parameter `image`',
    ]);
    expect(errors(read('hyperbol', `{focals: {real: 3, image: 0}, clip: [${AND}]}`))).toEqual([
      'hyperbol focals: `image` = 0 is out of ]0, INF)',
    ]);
  });
  it('rejects a clip list made of SUB only (infinite or null punched surface)', () => {
    expect(errors(read('plane', '{clip: [{operation: SUB, circle: {radius: 1}}]}'))).toEqual([
      'plane: infinite or null punched surface: the clip list needs an AND contour with a non-empty area',
    ]);
  });
  it('reports clip errors with the shape name', () => {
    expect(errors(read('plane', '{clip: [{operation: XOR, circle: {radius: 1}}]}'))).toEqual([
      'plane: clip[0]: `operation` must be one of AND, SUB',
    ]);
  });
  it('rejects AND bounds thinner than 1e-6 (build_triangulated_plane)', () => {
    expect(
      errors(
        read('plane', '{clip: [{operation: AND, vertices: [[0,0],[1,0],[1,1e-7],[0,1e-7]]}]}'),
      ),
    ).toEqual(['plane: the AND contours are too thin (≤ 1e-6 across): Solstice cannot mesh them']);
    expect(
      read('plane', '{clip: [{operation: AND, vertices: [[0,0],[1,0],[1,1e-5],[0,1e-5]]}]}')
        .diagnostics,
    ).toEqual([]);
  });
  it('warns and does not draw beyond the tool range ±2^33 (D12)', () => {
    const r = read('plane', '{clip: [{operation: AND, circle: {radius: 1e10}}]}');
    expect(r.diagnostics.map((d) => [d.severity, d.message])).toEqual([
      ['warning', 'plane: not drawn: clip coordinates beyond ±2^33, the tool limit (D12)'],
    ]);
    expect(r.notDrawable).toBe(true);
  });
  it('rejects coordinates beyond Star-CliPpeR range', () => {
    expect(errors(read('plane', '{clip: [{operation: AND, circle: {radius: 2e12}}]}'))).toEqual([
      'plane: clip coordinates must stay within ±2^40',
    ]);
  });
  it('accepts the largest valid clip list: 16 circles of 4096 segments (review #8)', () => {
    const circle = '{operation: AND, circle: {radius: 1, segments: 4096}}';
    const flow = `{clip: [${Array(16).fill(circle).join(', ')}]}`;
    const r = read('plane', flow);
    expect(r.diagnostics).toEqual([]);
    expect(r.clips).toHaveLength(16);
  });
});

describe('hemisphere params (spec: solstice-format.md#hemisphere)', () => {
  it('radius > 0 required; clip optional; slices unset = automatic, in [4, 4096]', () => {
    const r = read('hemisphere', '{radius: 2}');
    expect(r.diagnostics).toEqual([]);
    expect(r.values).toEqual({ radius: 2 });
    expect(r.clips).toBeUndefined();
    expect(errors(read('hemisphere', '{}'))).toEqual([
      'hemisphere: missing required parameter `radius`',
    ]);
    expect(errors(read('hemisphere', '{radius: 1, slices: 3}'))).toEqual([
      'hemisphere: `slices` = 3 is out of [4, 4096]',
    ]);
  });
  it('accepts SUB-only clips (the sheet is a disc, not the AND bounds)', () => {
    const r = read('hemisphere', '{radius: 1, clip: [{operation: SUB, circle: {radius: 0.2}}]}');
    expect(r.diagnostics).toEqual([]);
    expect(r.clips).toHaveLength(1);
  });
  it('rejects AND contours giving a null disc radius (all vertices at the origin)', () => {
    const r = read(
      'hemisphere',
      '{radius: 1, clip: [{operation: AND, vertices: [[0, 0], [0, 0], [0, 0]]}]}',
    );
    expect(errors(r)).toContain(
      'hemisphere: the AND contours give a null disc radius: Solstice cannot mesh it',
    );
  });
});
