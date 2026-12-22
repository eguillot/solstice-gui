import { describe, expect, it } from 'vitest';
import { buildSceneModel } from '../src/model/scene';
import { loadYaml } from '../src/yaml/load';
import { readFixture } from './helpers';

const SUN = '- sun: {dni: 1000}\n';
const MAT = 'material: {virtual: ""}';
const BOX = `{cuboid: {size: [1, 1, 1]}, ${MAT}}`;
const diags = (text: string) =>
  buildSceneModel(loadYaml(text).doc).diagnostics.filter((d) => d.severity !== 'info');
const messages = (text: string) => diags(text).map((d) => d.message);
const errors = (text: string) =>
  diags(text)
    .filter((d) => d.severity === 'error')
    .map((d) => d.message);
/** Errors of a scene with a sun and `body` as the next items. */
const scene = (body: string) => errors(SUN + body);

describe('top level (spec: solstice-format.md#top-level)', () => {
  it('is a list of single-key items', () => {
    expect(errors('sun: {dni: 1}\n')).toEqual([
      'the document must be a list of items (`- sun: …`, `- entity: …`)',
    ]);
    expect(scene('- {entity: {name: a}, material: {virtual: ""}}\n')).toEqual([
      'each item must be a mapping with exactly one key (`- sun: …`)',
    ]);
  });

  it('knows its item kinds', () => {
    expect(scene('- light: {}\n')).toEqual(['unknown item `light`']);
  });

  it('allows at most one atmosphere', () => {
    const atm = '- atmosphere: {extinction: 0}\n';
    expect(scene(atm + atm)).toEqual(['an atmosphere is already defined (at most one)']);
  });

  it('validates a top-level geometry even unused, and a shared one once', () => {
    const g = '- geometry: &g [{cuboid: {size: [0, 1, 1]}, material: {virtual: ""}}]\n';
    const msg = 'geometry &g: cuboid: `size` components must be in ]0, INF)';
    expect(scene(g)).toEqual([msg]);
    expect(
      scene(
        `${g}- entity: {name: a, primary: 0, geometry: *g}\n- entity: {name: b, primary: 0, geometry: *g}\n`,
      ),
    ).toEqual([msg]);
  });

  it('reports an empty document', () => {
    for (const text of ['', '# only a comment\n']) {
      expect(errors(text)).toEqual(['the document is empty (a scene needs at least a `sun`)']);
    }
  });

  it('ignores items broken by a YAML syntax error', () => {
    expect(errors(readFixture('invalid-syntax.yaml'))).toEqual([]);
  });
});

describe('entities (spec: solstice-format.md#entity)', () => {
  it('rejects unknown keys, with a hint for the man page typos (D4)', () => {
    expect(scene('- entity: {name: a, child: [], colour: red}\n')).toEqual([
      'entity a: unknown parameter `child` (did you mean children?)',
      'entity a: unknown parameter `colour`',
    ]);
  });

  it('requires a name without `.`, space or tab, and not `self`', () => {
    expect(scene('- entity: {transform: {}}\n')).toEqual([
      'entity (unnamed): missing required parameter `name`',
    ]);
    expect(scene('- entity: {name: a.b}\n')).toEqual([
      'entity a.b: invalid character `.` in the name `a.b`',
    ]);
    expect(scene('- entity: {name: "a b"}\n')).toEqual([
      'entity a b: invalid space or tabulation in the name `a b`',
    ]);
    expect(scene('- entity: {name: self}\n')).toEqual(['entity self: the name `self` is reserved']);
  });

  it('allows at most one payload (D2)', () => {
    expect(
      scene(
        `- entity: {name: a, primary: 0, geometry: [${BOX}], x_pivot: {target: {direction: [0, 0, 1]}}}\n`,
      ),
    ).toEqual(['entity a: at most one of geometry, x_pivot, zx_pivot (found geometry, x_pivot)']);
  });

  it('requires primary with a geometry and forbids it otherwise (D3)', () => {
    expect(scene(`- entity: {name: a, geometry: [${BOX}]}\n`)).toEqual([
      'entity a: missing required parameter `primary` (an entity with a geometry needs it)',
    ]);
    expect(scene('- entity: {name: a, primary: 1}\n')).toEqual([
      'entity a: `primary` is only valid with a geometry',
    ]);
    expect(scene(`- entity: {name: a, primary: 2, geometry: [${BOX}]}\n`)).toEqual([
      'entity a: `primary` = 2 is out of [0, 1]',
    ]);
  });

  it('requires unique names among siblings', () => {
    expect(scene('- entity: {name: a, children: [{name: b}, {name: b}]}\n')).toEqual([
      'entity b: another entity has this name among the children of a',
    ]);
    expect(scene('- entity: {name: a}\n- entity: {name: a}\n')).toEqual([
      'entity a: another entity has this name at the top level',
    ]);
    // Same name in different parents is fine.
    expect(scene('- entity: {name: a, children: [{name: a}]}\n')).toEqual([]);
  });

  it('forbids a pivot directly under a pivot (D15)', () => {
    const p = 'x_pivot: {target: {direction: [0, 0, 1]}}';
    expect(scene(`- entity: {name: a, ${p}, children: [{name: b, ${p}}]}\n`)).toEqual([
      'entity b: a pivot cannot be the child of another pivot',
    ]);
  });

  it('accepts a pivot deeper under a pivot, as Solstice does (D15)', () => {
    const p = 'x_pivot: {target: {direction: [0, 0, 1]}}';
    expect(
      scene(`- entity: {name: a, ${p}, children: [{name: m, children: [{name: c, ${p}}]}]}\n`),
    ).toEqual([]);
  });

  it('expects mappings and lists where the grammar has them', () => {
    expect(scene('- entity: {name: a, children: {name: b}}\n')).toEqual([
      'entity a: `children` must be a list of entities',
    ]);
    expect(scene('- entity: {name: a, children: [b]}\n')).toEqual(['an entity must be a mapping']);
  });
});

describe('pivots (spec: solstice-format.md#pivots)', () => {
  const pivot = (kind: string, body: string) => scene(`- entity: {name: p, ${kind}: ${body}}\n`);

  it('accepts each target kind', () => {
    const a = '- entity: {name: a, anchors: [{name: b, position: [0, 0, 9]}]}\n';
    for (const t of ['{anchor: a.b}', '{direction: [0, 0, 1]}', '{position: [1, 2, 3]}']) {
      expect(
        scene(
          `${a}- entity: {name: p, zx_pivot: {target: ${t}, spacing: 0.1, ref_point: [0, 0, 1]}}\n`,
        ),
        t,
      ).toEqual([]);
    }
  });

  // [ANIM] copy_and_normalise_pivot_data: a zero direction does not normalise.
  it('refuses a zero target direction', () => {
    expect(pivot('x_pivot', '{target: {direction: [0, 0, 0]}}')).toEqual([
      'entity p x_pivot target: `direction` must not be [0, 0, 0]',
    ]);
  });

  it('requires a target with exactly one kind', () => {
    expect(pivot('x_pivot', '{ref_point: [0, 0, 0]}')).toEqual([
      'entity p x_pivot: missing required parameter `target`',
    ]);
    expect(pivot('x_pivot', '{target: {}}')).toEqual([
      'entity p x_pivot target: one of anchor, direction, position or sun is required',
    ]);
    expect(pivot('x_pivot', '{target: {direction: [0, 0, 1], position: [0, 0, 0]}}')).toEqual([
      'entity p x_pivot target: only one of `direction`, `position` is allowed',
    ]);
  });

  it('checks spacing (zx_pivot only) and ref_point', () => {
    const t = 'target: {direction: [0, 0, 1]}';
    expect(pivot('zx_pivot', `{${t}, spacing: -1}`)).toEqual([
      'entity p zx_pivot: `spacing` = -1 is out of [0, INF)',
    ]);
    expect(pivot('x_pivot', `{${t}, spacing: 1}`)).toEqual([
      'entity p x_pivot: unknown parameter `spacing`',
    ]);
    // D4: the man page's `{0, 0, 0}` is a mapping.
    expect(pivot('x_pivot', `{${t}, ref_point: {0, 0, 0}}`)).toEqual([
      'entity p x_pivot: `ref_point` must be a list of 3 numbers',
    ]);
  });

  // `parse_sun`: a sun target must be the top-level sun's node (an alias to it).
  const SECOND =
    'a sun is already defined (exactly one sun: a pivot `sun` target must be an alias to it)';

  it('accepts an alias to the top-level sun as a sun target', () => {
    expect(
      errors('- sun: &s {dni: 1}\n- entity: {name: p, x_pivot: {target: {sun: *s}}}\n'),
    ).toEqual([]);
  });

  it('reports an inline sun target next to the top-level sun as a second sun', () => {
    expect(pivot('x_pivot', '{target: {sun: {dni: 2}}}')).toEqual([SECOND]);
    // The parser dereferences the alias to a list: another node, another "sun".
    expect(
      scene(
        '- spectrum: &x [{wavelength: 1, data: 1}]\n- entity: {name: p, x_pivot: {target: {sun: *x}}}\n',
      ),
    ).toEqual([SECOND]);
  });

  it('takes an inline sun target as the sun when there is no other, and checks it', () => {
    expect(errors('- entity: {name: p, x_pivot: {target: {sun: {dni: 1}}}}\n')).toEqual([]);
    expect(errors('- entity: {name: p, x_pivot: {target: {sun: {dni: 0}}}}\n')).toEqual([
      'sun: `dni` = 0 is out of ]0, INF)',
    ]);
  });

  it('ignores the sun targets of an unused template (Solstice does not read it)', () => {
    expect(scene('- template: &t {name: t, x_pivot: {target: {sun: {dni: 1}}}}\n')).toEqual([]);
  });
});

describe('objects (spec: solstice-format.md#geometry)', () => {
  const objects = (list: string) => scene(`- entity: {name: a, primary: 0, geometry: ${list}}\n`);

  it('has one shape, a material, an optional transform and nothing else', () => {
    expect(objects(`[{cuboid: {size: [1, 1, 1]}, ${MAT}, color: red}]`)).toEqual([
      'a object: unknown parameter `color`',
    ]);
    expect(objects(`[{${MAT}}]`)).toEqual([
      'a object: missing shape (cuboid, cylinder, sphere, stl, plane, hemisphere, parabol, parabolic-cylinder, hyperbol)',
    ]);
    expect(objects(`[{cuboid: {size: [1, 1, 1]}, sphere: {radius: 1}, ${MAT}}]`)).toEqual([
      'a object: only one shape per object (found cuboid, sphere)',
    ]);
  });

  it('is a list of mappings', () => {
    expect(objects(BOX)).toEqual(['a: `geometry` must be a list of objects']);
    expect(objects('[box]')).toEqual([
      'a: an object must be a mapping (shape, material, transform)',
    ]);
  });
});

describe('templates (spec: solstice-format.md#top-level)', () => {
  const T = `- template: &t {name: t.x, primary: 0, geometry: [${BOX}]}\n`;

  it('reports an unused template as warnings: Solstice does not read it', () => {
    expect(diags(SUN + T).map((d) => [d.severity, d.message])).toEqual([
      [
        'warning',
        'unused template (Solstice does not read it): entity t.x: invalid character `.` in the name `t.x`',
      ],
    ]);
  });

  it('reports a used template once, as errors, however many instances', () => {
    const used = `${T}- entity: {name: a, children: [*t]}\n- entity: {name: b, children: [*t]}\n`;
    expect(messages(SUN + used)).toEqual(['entity t.x: invalid character `.` in the name `t.x`']);
  });
});

describe('invalid-spec fixture', () => {
  it('reports each tagged problem, E1 to E8', () => {
    expect(errors(readFixture('invalid-spec.yaml'))).toEqual([
      'material &m matte: `reflectivity` = 1.5 is out of [0, 1]', // E2
      'entity bad.name: invalid character `.` in the name `bad.name`', // E3
      'bad.name: cylinder: `height` = 0 is out of ]0, INF)', // E4
      'bad.name: cylinder: `slices` = 2 is out of [4, 4096]', // E4
      'entity group: `primary` is only valid with a geometry', // E5
      'entity inner: a pivot cannot be the child of another pivot', // E6
      'entity self: the name `self` is reserved', // E7
      'self: parabol: missing required parameter `clip`', // E8
      'no sun definition (exactly one `sun` is required)', // E1
    ]);
  });
});
