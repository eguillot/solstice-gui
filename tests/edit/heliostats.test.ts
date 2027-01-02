import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renameAnchor } from '../../src/edit/anchors';
import { removeEntity } from '../../src/edit/entities';
import { EMPTY_HISTORY, record, undo } from '../../src/edit/history';
import { Field, setHeliostats as change, type Heliostat } from '../../src/edit/heliostats';
import { applyPatches } from '../../src/edit/patch';
import { readBlocks, readStateLabel, stateLabel, type OffState } from '../../src/edit/stateBlocks';
import { applyToPoint, IDENTITY, multiply, type Vec3 } from '../../src/geometry/transform';
import { buildOutline } from '../../src/model/outline';
import { buildSceneModel, type SceneEntity } from '../../src/model/scene';
import { loadYaml } from '../../src/yaml/load';

/** ADR 0010; spec: solstice-format.md#pivots, #transform. */

const FIXTURE = readFileSync('tests/fixtures/heliostats.yaml', 'utf8');
const SOUTH: OffState = { state: 'disabled', normal: [0, -1, 0] };
const UP: OffState = { state: 'disabled', normal: [0, 0, 1] };
const AWAY: OffState = { state: 'standby', position: [50, 0, 95] };
const LOWER: OffState = { state: 'standby', angle: 8, toward: 'down' };

const readHeliostats = (text: string): Heliostat[] => new Field(text).list;
const setHeliostats = (
  text: string,
  ids: readonly string[],
  state: OffState | null,
  options?: { drop?: boolean },
) => change(new Field(text), ids, state, options);

const ids = (text: string, ...names: string[]) =>
  readHeliostats(text)
    .filter((h) => names.length === 0 || names.includes(h.name))
    .map((h) => h.id);

/** The file once the heliostats `names` (all without names) are in `state`; none may be refused. */
function put(text: string, state: OffState | null, ...names: string[]): string {
  const { patches, refused } = setHeliostats(text, ids(text, ...names), state);
  expect(refused).toEqual([]);
  return applyPatches(text, patches);
}

const states = (text: string) =>
  Object.fromEntries(
    readHeliostats(text).map((h) => [h.name, h.state ? stateLabel(h.state) : 'on']),
  );

const reason = (text: string, state: OffState | null, name: string) =>
  setHeliostats(text, ids(text, name), state).refused.map((r) => r.reason);

const errors = (text: string) => {
  const { doc, diagnostics } = loadYaml(text);
  return [...diagnostics, ...buildSceneModel(doc).diagnostics].filter((d) => d.severity !== 'info');
};

/** World positions of the origin and of +Y in the frame of each entity `facet`'s parent. */
function pivotFrames(text: string): Map<string, { at: Vec3; normal: Vec3 }> {
  const out = new Map<string, { at: Vec3; normal: Vec3 }>();
  const walk = (e: SceneEntity, parent: typeof IDENTITY, path: string) => {
    const world = multiply(parent, e.transform);
    if (e.children.some((c) => c.name === 'facet')) {
      const at = applyToPoint(world, [0, 0, 0]);
      const tip = applyToPoint(world, [0, 1, 0]);
      out.set(path, { at, normal: [tip[0] - at[0], tip[1] - at[1], tip[2] - at[2]] });
    }
    e.children.forEach((c) => walk(c, world, `${path}.${c.name}`));
  };
  buildSceneModel(loadYaml(text).doc).roots.forEach((r) => walk(r, IDENTITY, r.name));
  return out;
}

describe('the heliostats of a file', () => {
  it('are the uses of a zx_pivot, by the outermost entity with that pivot only', () => {
    expect(readHeliostats(FIXTURE).map((h) => h.name)).toEqual([
      'line_1',
      'line_2',
      'line_3',
      'nested_1',
      'nested_2',
      'own_1',
      'field.inline_1',
      'field.inline_2',
    ]);
    expect(readHeliostats(FIXTURE).every((h) => h.state === null)).toBe(true);
  });

  it('leave out the entity that holds the anchor they aim at', () => {
    const text = `- sun: {dni: 1}
- entity:
    name: plant
    anchors: [{name: aim, position: [0, 0, 9]}]
    children:
    - {name: h, children: [{name: p, zx_pivot: {target: {anchor: self.aim}}}]}
`;
    expect(readHeliostats(text).map((h) => h.name)).toEqual(['plant.h']);
  });
});

describe('state labels', () => {
  const all: OffState[] = [
    SOUTH,
    UP,
    AWAY,
    LOWER,
    { state: 'disabled', normal: [0.267261, 0.534522, -0.801784] },
    { state: 'standby', position: [-1.5, 0.000001, 1e6] },
    { state: 'standby', angle: 0.5, toward: 'left' },
  ];
  it.each(all.map((s) => [stateLabel(s), s] as const))('%s', (label, state) => {
    expect(readStateLabel(label)).toEqual(state);
  });
  it('others do not read', () => {
    for (const l of ['disabled', 'disabled, sky', 'standby, 8 deg', 'standby, at 1 2', 'end']) {
      expect(readStateLabel(l)).toBeUndefined();
    }
  });
});

describe('what each state writes', () => {
  it('copies a shared template once, and changes one line per heliostat', () => {
    const off = put(FIXTURE, LOWER, 'line_1', 'line_2');
    expect(off).toContain(`geometry: &facet [{material: *mirror, cuboid: {size: [2, 2, 0.1]}}]}
# solstice-gui: standby, 8 deg down. Original:
- template: &unit_standby
    name: pivot
    zx_pivot: {spacing: 0.2, ref_point: [0, 0.1, 0], target: {direction: [0, -0.999202, -0.039947]}}
    children:
    - {name: facet, primary: 1, transform: {rotation: [-90, 0, 0]}, geometry: [{material: *mirror, cuboid: {size: [2, 2, 0.1]}}]}
# solstice-gui: end
# solstice-gui: standby, 8 deg down. Original:
#|- entity: {name: line_1, transform: {translation: [10, 60, 5]}, children: [*unit]}
- entity: {name: line_1, transform: {translation: [10, 60, 5]}, children: [*unit_standby]}
# solstice-gui: end
# solstice-gui: standby, 8 deg down. Original:
#|- entity: {name: line_2, transform: {translation: [20, 60, 5]}, children: [*unit]} # the second
- entity: {name: line_2, transform: {translation: [20, 60, 5]}, children: [*unit_standby]} # the second
# solstice-gui: end
- entity: {name: line_3,`);
    expect(off.match(/&unit_standby/g)).toHaveLength(1);
  });

  it('copies every shared template on the way, and keeps the rest of an aliased pivot', () => {
    const off = put(FIXTURE, AWAY, 'nested_2');
    expect(off).toContain(
      '    zx_pivot: {target: {position: [50, 0, 95]}, spacing: 0.3}\n    children:',
    );
    expect(off).toContain('- template: &post_standby\n');
    expect(off).toContain(`#|    - *post
    - *post_standby
`);
    expect(states(off)).toMatchObject({ nested_1: 'on', nested_2: 'standby, at 50 0 95' });
  });

  it('changes the template of one heliostat in place', () => {
    expect(put(FIXTURE, UP, 'own_1')).toContain(`    - name: pivot
# solstice-gui: disabled, up. Original:
#|      transform: {translation: [0, 0, 5]}
#|      zx_pivot: {ref_point: [0, 0, 0], target: {anchor: tower.aim}}
      transform: {translation: [0, 0, 5], rotation: [90, 0, 0]}
# solstice-gui: end
      children:`);
  });

  it('covers the whole item when the pivot is on the line of its dash', () => {
    const off = put(FIXTURE, UP, 'field.inline_1');
    expect(off).toContain('#|    - zx_pivot:\n');
    expect(off).toContain(`    - name: inline_1
      transform: {translation: [-60, 10, 5], rotation: [90, 0, 0]}
      children:`);
  });

  it('only changes the target for standby in block style', () => {
    expect(put(FIXTURE, AWAY, 'field.inline_2')).toContain(`      zx_pivot:
# solstice-gui: standby, at 50 0 95. Original:
#|        target:
#|          position: [0, 0, 95]
        target: {position: [50, 0, 95]}
# solstice-gui: end
      children:`);
  });

  it.each([
    ['left', [0.139173, -0.990268, 0]],
    ['right', [-0.139173, -0.990268, 0]],
    ['up', [0, -0.990268, 0.139173]],
    ['down', [0, -0.990268, -0.139173]],
  ] as const)('turns a direction to the south 8° %s', (toward, expected) => {
    const text = FIXTURE.replace('direction: [0, -1, 0.1]', 'direction: [0, -2, 0]');
    const off = put(text, { state: 'standby', angle: 8, toward }, 'line_1');
    expect(off).toContain(`target: {direction: [${expected.join(', ')}]}`);
  });

  it('gives a file that reads without a new problem, in every state', () => {
    for (const state of [SOUTH, UP, AWAY]) {
      expect(errors(put(FIXTURE, state))).toEqual(errors(FIXTURE));
    }
  });
});

describe('disabled', () => {
  const normals: Vec3[] = [
    [0, -1, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0, 0, -1],
    [1, 0, 0],
    [1, 2, 3],
    [-0.3, 0.1, -2],
  ];
  it.each(normals)('turns every mirror to %s %s %s, whatever carries it', (x, y, z) => {
    const size = Math.hypot(x, y, z);
    const frames = pivotFrames(put(FIXTURE, { state: 'disabled', normal: [x, y, z] }));
    expect(frames.size).toBe(9); // the trough too
    for (const [name, { normal }] of frames) {
      if (name.startsWith('trough')) continue;
      [x, y, z].forEach((v, i) => expect(normal[i], name).toBeCloseTo(v / size, 5));
    }
  });

  it('moves the mirror by `spacing`, along the turned +Y of the first rotation', () => {
    const before = pivotFrames(FIXTURE).get('line_1.pivot')?.at;
    const south = pivotFrames(put(FIXTURE, SOUTH)).get('line_1.pivot')?.at;
    expect(before).toEqual([10, 60, 5]);
    expect(south?.map((v) => Number(v.toFixed(6)))).toEqual([10, 59.8, 5]);
  });
});

describe('turning on again', () => {
  const TILT: OffState = { state: 'disabled', normal: [0.6, 0, 0.8] };
  const ALL = [SOUTH, UP, AWAY, TILT];

  it.each(['\n', '\r\n'])('gives the file back byte for byte (line end %j)', (eol) => {
    const text = FIXTURE.replace(/\n/g, eol);
    for (const state of ALL) {
      const off = put(text, state);
      expect(off).not.toBe(text);
      if (eol === '\r\n') expect(off.replace(/\r\n/g, '')).not.toContain('\n');
      expect(put(off, null)).toBe(text);
    }
  });

  it('also without a line end at the end of the file', () => {
    const text = `- sun: {dni: 1}\n- entity:\n    name: h\n    zx_pivot: {target: {position: [0, 0, 9]}}`;
    const off = put(text, UP);
    expect(off).toBe(`- sun: {dni: 1}
- entity:
    name: h
# solstice-gui: disabled, up. Original:
#|    zx_pivot: {target: {position: [0, 0, 9]}}
    transform: {rotation: [90, 0, 0]}
# solstice-gui: end`);
    expect(put(off, null)).toBe(text);
  });

  const examples = readdirSync('examples').filter((f) =>
    /^(heliostat-field|themis|nrel-furnace)\.yaml$/.test(f),
  );
  it.each(examples)('examples/%s', (f) => {
    const text = readFileSync(`examples/${f}`, 'utf8');
    const off = put(text, UP);
    expect(Object.values(states(off)).every((s) => s === 'disabled, up')).toBe(true);
    expect(put(off, null)).toBe(text);
  });

  it('in any order, and the others keep their lines', () => {
    let seed = 7;
    const pick = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const names = readHeliostats(FIXTURE).map((h) => h.name);
    const expected: Record<string, string> = Object.fromEntries(names.map((n) => [n, 'on']));
    let text = FIXTURE;
    for (let step = 0; step < 60; step++) {
      const state = [...ALL, null][pick(5)] ?? null;
      const some = names.filter(() => pick(3) === 0);
      if (some.length === 0) continue;
      text = put(text, state, ...some);
      some.forEach((n) => (expected[n] = state ? stateLabel(state) : 'on'));
      expect(states(text)).toEqual(expected);
    }
    // A state asked again writes nothing.
    expect(setHeliostats(text, ids(text, 'line_1'), null).refused).toEqual([]);
    expect(put(text, null)).toBe(FIXTURE);
  });

  it('keeps what was edited outside the block', () => {
    const off = put(FIXTURE, UP, 'own_1', 'nested_1');
    const moved = off.replace('translation: [60, 10, 0]', 'translation: [61, 10, 0]');
    expect(put(moved, null)).toBe(
      FIXTURE.replace('translation: [60, 10, 0]', 'translation: [61, 10, 0]'),
    );
  });

  it('a template copy goes with its last user', () => {
    const off = put(FIXTURE, UP, 'line_1', 'line_2');
    const one = put(off, null, 'line_1');
    expect(one).toContain('&unit_disabled');
    expect(put(one, null, 'line_2')).toBe(FIXTURE);
  });

  it('is one undo step', () => {
    const { patches } = setHeliostats(FIXTURE, ids(FIXTURE), UP);
    const done = record(EMPTY_HISTORY, FIXTURE, patches, { label: 'Disable 8 heliostats' });
    expect(done.history.undo).toHaveLength(1);
    expect(undo(done.history, done.text)?.text).toBe(FIXTURE);
  });
});

describe('copies', () => {
  it('another value gives another copy, the same one is used again', () => {
    let text = put(FIXTURE, UP, 'line_1');
    text = put(text, SOUTH, 'line_2');
    expect(text).toContain('- template: &unit_disabled\n');
    expect(text).toContain('- template: &unit_disabled_2\n');
    text = put(text, UP, 'line_2');
    expect(text).toBe(put(FIXTURE, UP, 'line_1', 'line_2'));
  });

  it('heliostats turned on their base get their own transform', () => {
    const off = put(FIXTURE, SOUTH, 'line_1', 'line_3');
    expect(off).toContain('transform: {translation: [0, -0.2, 0], rotation: [0, 0, 180]}');
    expect(off).toContain('transform: {translation: [-0.1, -0.173205, 0], rotation: [0, 0, 150]}');
  });

  it('never takes a name of the file', () => {
    const text = FIXTURE.replace('- template: &own_t', '- template: &unit_disabled').replace(
      '[*own_t]',
      '[*unit_disabled]',
    );
    expect(put(text, UP, 'line_1')).toContain('- template: &unit_disabled_2\n');
  });
});

describe('refused, with the reason', () => {
  it('lines edited inside a block, unless the edit is given up', () => {
    const off = put(FIXTURE, UP, 'own_1', 'line_1');
    const edited = off.replace('rotation: [90, 0, 0]}\n# sol', 'rotation: [80, 0, 0]}\n# sol');
    expect(edited).not.toBe(off);
    const r = setHeliostats(edited, ids(edited), null);
    expect(r.refused.map((x) => [x.name, x.edited])).toEqual([
      ['own_1', '      transform: {translation: [0, 0, 5], rotation: [80, 0, 0]}\n'],
    ]);
    expect(states(applyPatches(edited, r.patches))).toMatchObject({
      own_1: 'disabled, up',
      line_1: 'on',
    });
    const dropped = setHeliostats(edited, ids(edited), null, { drop: true });
    expect(applyPatches(edited, dropped.patches)).toBe(FIXTURE);
  });

  it('an edited copy of a template', () => {
    const off = put(FIXTURE, UP, 'line_1');
    const edited = off.replace('size: [2, 2, 0.1]}}]}\n# sol', 'size: [3, 3, 0.1]}}]}\n# sol');
    expect(edited).not.toBe(off);
    expect(reason(edited, null, 'line_1')).toHaveLength(1);
  });

  it('two heliostats on one line', () => {
    const text = `- sun: {dni: 1}
- template: &h {name: p, zx_pivot: {target: {position: [0, 0, 9]}}}
- entity: {name: a, children: [{name: b, children: [*h]}, {name: c, children: [*h]}]}
`;
    expect(reason(text, UP, 'a.b')).toEqual([
      'it is written in the same lines as a.c: put them on separate lines first',
    ]);
    expect(reason(text, UP, 'a.c')).toHaveLength(1);
  });

  it('a pivot that others name through an anchor in it', () => {
    const text = `- sun: {dni: 1}
- entity:
    name: a
    zx_pivot: {target: &aim {position: [0, 0, 9]}}
- entity:
    name: b
    transform: {translation: [1, 0, 0]}
    zx_pivot: {target: *aim}
`;
    for (const s of [UP, AWAY]) expect(reason(text, s, 'a')[0]).toMatch(/other lines use &aim/);
    expect(put(put(text, AWAY, 'b'), null)).toBe(text);
  });

  it('an entity used again that is not a template', () => {
    const text = `- sun: {dni: 1}
- entity: &a
    name: a
    zx_pivot: {target: {position: [0, 0, 9]}}
- entity: {name: b, children: [*a]}
`;
    for (const n of ['a', 'b']) expect(reason(text, UP, n)[0]).toMatch(/make it a template/);
  });

  it('an angle from a point, or from the vertical', () => {
    expect(reason(FIXTURE, LOWER, 'own_1')[0]).toMatch(/aims at a point/);
    const text = FIXTURE.replace('direction: [0, -1, 0.1]', 'direction: [0, 0, 1]');
    expect(reason(text, LOWER, 'line_1')[0]).toMatch(/along the vertical/);
  });

  it('a rest position carried by another pivot', () => {
    const text = `- sun: {dni: 1}
- entity:
    name: base
    zx_pivot: {target: {position: [0, 0, 9]}}
    children:
    - name: arm
      children:
      - {name: h, zx_pivot: {target: {position: [0, 0, 9]}}}
`;
    expect(reason(text, UP, 'base.arm')[0]).toMatch(/another pivot carries it/);
  });

  it('values that are not a state, and an entity that is not a heliostat', () => {
    const one = ids(FIXTURE, 'line_1');
    const bad: OffState[] = [
      { state: 'disabled', normal: [0, 0, 0] },
      { state: 'standby', position: [0, NaN, 0] },
      { state: 'standby', angle: 0, toward: 'up' },
    ];
    for (const s of bad) expect(() => setHeliostats(FIXTURE, one, s)).toThrow();
    expect(() => setHeliostats(FIXTURE, ['4/entity'], UP)).toThrow(/not a heliostat/);
  });
});

describe('the original lines, when the file changes around them', () => {
  const at = (text: string, anchor: string) => {
    const { doc } = loadYaml(text);
    const node = buildOutline(doc).find((n) => n.anchor?.name === anchor);
    if (!node) throw new Error(`no &${anchor}`);
    return { doc, id: node.id };
  };
  const rename = (text: string, from: string, to: string) => {
    const { doc, id } = at(text, from);
    return applyPatches(text, renameAnchor(text, doc, id, to));
  };
  const remove = (text: string, anchor: string) => {
    const { doc, id } = at(text, anchor);
    return applyPatches(text, removeEntity(text, doc, id));
  };

  it.each(['unit', 'head', 'post', 'own_t', 'mirror', 'black'])(
    'renaming &%s gives the same file, heliostats off or on',
    (name) => {
      const renamed = rename(FIXTURE, name, 'a_longer_name');
      for (const eol of ['\n', '\r\n']) {
        const off = put(FIXTURE.replace(/\n/g, eol), UP);
        expect(put(rename(off, name, 'a_longer_name'), null)).toBe(renamed.replace(/\n/g, eol));
      }
      const some = put(FIXTURE, AWAY, 'line_2', 'nested_1');
      expect(put(rename(some, name, 'a_longer_name'), null)).toBe(renamed);
    },
  );

  it('renames an anchor that the original lines declare, and not the same words elsewhere', () => {
    const text = `- sun: {dni: 1}
- entity:
    name: a # *geo, &geo
    zx_pivot: {target: {position: [0, 0, 9]}}
- entity:
    name: b
    children: [{name: p, zx_pivot: {target: {position: [0, 0, 9]}}, children: [{name: m, primary: 1, geometry: &geo []}]}]
- entity: {name: c, primary: 1, geometry: *geo}
`;
    const off = put(text, UP);
    expect(off).toContain('#|    children: [{name: p');
    const { doc } = loadYaml(off);
    const id = '2/entity/children/0/children/0/geometry';
    const renamed = applyPatches(off, renameAnchor(off, doc, id, 'g'));
    expect(put(renamed, null)).toBe(
      text.replace('geometry: &geo', 'geometry: &g').replace('geometry: *geo', 'geometry: *g'),
    );
  });

  it('refuses to delete a template that only they use', () => {
    const off = put(FIXTURE, UP);
    expect(() => remove(off, 'post')).toThrow(
      'Not deleted: heliostats that are off need *post to be turned on again (2 times)',
    );
    // Its own lines go with it.
    const text = FIXTURE.replace('    children: [*own_t]\n', '');
    expect(() => remove(text, 'own_t')).not.toThrow();
  });
});

describe('comments that are not a whole block', () => {
  it('are left alone', () => {
    for (const c of [
      '# solstice-gui: disabled, up. Original:\n',
      '# solstice-gui: end\n',
      '# solstice-gui: asleep. Original:\n#|x\n# solstice-gui: end\n',
    ]) {
      const text = c + FIXTURE;
      expect(readBlocks(text)).toEqual([]);
      expect(put(put(text, UP), null)).toBe(text);
    }
  });
});

describe('a heliostat whose target is gone', () => {
  const off = put(FIXTURE, UP, 'nested_1');
  const text = off.replace('    anchors: [{name: aim, position: [0, 0, 45]}]\n', '');

  it('is said to have lost it, not to have been edited, and can still be turned on', () => {
    const [id = ''] = ids(text, 'nested_1');
    const { refused } = setHeliostats(text, [id], null);
    expect(refused[0]?.reason).toContain('its target may be missing');
    expect(refused[0]?.reason).not.toContain('changed since');
    expect(refused[0]?.edited).toBeDefined();
    const on = applyPatches(text, setHeliostats(text, [id], null, { drop: true }).patches);
    expect(states(on)['nested_1']).toBe('on');
  });
});

describe('a field read after another', () => {
  it('keeps the original it has read, and nothing of the states', () => {
    const before = new Field(FIXTURE);
    const off = put(FIXTURE, UP, 'line_1', 'own_1');
    const next = new Field(off, undefined, before);
    expect(next.doc).toBe(before.doc);
    expect(next.list).toEqual(new Field(off).list);
    expect(new Field(FIXTURE, undefined, next).list).toEqual(before.list);
    const other = new Field(off.replace('dni: 1000', 'dni: 900'), undefined, next);
    expect(other.doc).not.toBe(next.doc);
  });

  it('says what each aims at', () => {
    const aims = Object.fromEntries(readHeliostats(FIXTURE).map((h) => [h.name, h.aims]));
    expect(aims).toMatchObject({ line_1: 'direction', nested_1: 'point', own_1: 'point' });
  });
});
