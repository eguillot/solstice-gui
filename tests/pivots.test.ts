import { describe, expect, it } from 'vitest';
import { sunDirection } from '../src/geometry/sun';
import { applyToPoint, IDENTITY, multiply, type Mat34, type Vec3 } from '../src/geometry/transform';
import { orientPivots } from '../src/model/pivots';
import { buildSceneModel, type SceneEntity, type SceneModel } from '../src/model/scene';
import { TARGET } from '../src/schema/pivot';
import { loadYaml } from '../src/yaml/load';
import { readExample } from './helpers';

// spec: solstice-format.md#pivots

const SUN = '- sun: {dni: 1000}\n';
const model = (body: string) => buildSceneModel(loadYaml(SUN + body).doc);
const problems = (m: SceneModel) =>
  m.diagnostics.filter((d) => d.severity !== 'info').map((d) => [d.severity, d.message]);
const TOWER =
  '- entity: {name: tower, children: [{name: rcv, anchors: [{name: aim, position: [0, 0, 9]}]}]}\n';
const pivotAt = (target: string, kind = 'x_pivot') =>
  `- entity: {name: h, ${kind}: {target: {anchor: ${target}}}}\n`;

describe('anchor targets ([PARSER] solparser_find_anchor)', () => {
  it('resolves an identifier of an entity above, to that anchor instance', () => {
    const m = model(TOWER + pivotAt('tower.rcv.aim'));
    expect(problems(m)).toEqual([]);
    expect(m.roots[1]!.pivotSpec?.target).toEqual({
      type: 'anchor',
      anchorId: '1/entity/children/0/anchors/0',
    });
  });

  it('reports an anchor that resolves to nothing', () => {
    for (const id of ['tower.rcv.nope', 'tower.nope.aim', 'nope.aim', 'aim']) {
      const m = model(TOWER + pivotAt(id));
      expect(problems(m), id).toEqual([
        ['error', `entity h x_pivot target: undefined anchor \`${id}\``],
      ]);
      expect(m.roots[1]!.pivotSpec).toBeUndefined();
    }
  });

  it('skips empty parts of the path, as strtok does', () => {
    expect(problems(model(TOWER + pivotAt('tower..rcv.aim')))).toEqual([]);
  });

  // parse_anchor_alias runs when the pivot is read; entity_register_name once an entity is read.
  it('does not see an entity below, or the enclosing one, without `self.`', () => {
    const hint =
      ' (Solstice resolves an identifier without `self.` when it reads the pivot: the entity must come earlier in the file; inside the same top-level entity, write `self.…`)';
    expect(problems(model(pivotAt('tower.rcv.aim') + TOWER))).toEqual([
      ['error', `entity h x_pivot target: undefined anchor \`tower.rcv.aim\`${hint}`],
    ]);
    const inside =
      '- entity: {name: f, anchors: [{name: aim, position: [0, 0, 9]}], children: [{name: h, x_pivot: {target: {anchor: f.aim}}}]}\n';
    expect(problems(model(inside))).toEqual([
      ['error', `entity h x_pivot target: undefined anchor \`f.aim\`${hint}`],
    ]);
  });

  // flush_deferred_target_aliases: `self` is the enclosing top-level entity, resolved once read.
  it('resolves `self.` in the enclosing top-level entity, through templates', () => {
    const text =
      '- template: &t {name: h, x_pivot: {target: {anchor: self.rcv.aim}}}\n' +
      '- entity: {name: f1, children: [*t, {name: rcv, anchors: [{name: aim, position: [0, 0, 9]}]}]}\n' +
      '- entity: {name: f2, children: [*t, {name: rcv, anchors: [{name: aim, position: [0, 0, 5]}]}]}\n';
    const m = model(text);
    expect(problems(m)).toEqual([]);
    expect(m.roots.map((r) => r.children[0]!.pivotSpec?.target)).toEqual([
      { type: 'anchor', anchorId: '2/entity/children/1/anchors/0' },
      { type: 'anchor', anchorId: '3/entity/children/1/anchors/0' },
    ]);
  });

  it('takes the first entity of a name, even when a later one has the anchor', () => {
    const m = model('- entity: {name: tower}\n' + TOWER + pivotAt('tower.rcv.aim'));
    expect(problems(m)).toContainEqual([
      'error',
      'entity h x_pivot target: undefined anchor `tower.rcv.aim`',
    ]);
  });

  // [ANIM] pivot_solve_*_point: is_after_pivot(target) → RES_BAD_ARG.
  it('refuses an anchor that moves with a pivot', () => {
    const text =
      '- entity: {name: a, x_pivot: {target: {direction: [0, 0, 1]}}, children: [{name: c, anchors: [{name: p, position: [0, 0, 1]}]}]}\n' +
      pivotAt('a.c.p');
    expect(problems(model(text))).toEqual([
      [
        'error',
        'entity h x_pivot target: the anchor `a.c.p` moves with the pivot of entity a: Solstice cannot aim at it',
      ],
    ]);
  });

  // The example of the `anchor` help (review #72): `self` is the top-level
  // entity, so the path goes on through the template's own name.
  it('reaches an anchor of the template through the template’s name', () => {
    const scene = (id: string) =>
      model(
        '- template: &u {name: unit, anchors: [{name: aim, position: [0, 0, 9]}],' +
          ` children: [{name: h, x_pivot: {target: {anchor: ${id}}}}]}\n` +
          '- entity: {name: a, children: [*u]}\n',
      );
    expect(TARGET.anchor?.help).toContain('self.unit.aim');
    expect(problems(scene('self.unit.aim'))).toEqual([]);
    expect(problems(scene('self.aim'))[0]?.[1]).toContain('undefined anchor `self.aim`');
  });

  // D16: flush_deferred_target_aliases stores every `self.` target into the x_pivots.
  it('warns that Solstice does not resolve `self.` for a zx_pivot', () => {
    const text =
      '- entity: {name: f, anchors: [{name: aim, position: [0, 0, 9]}], children: [{name: h, zx_pivot: {target: {anchor: self.aim}}}]}\n';
    const m = model(text);
    expect(problems(m)).toEqual([
      [
        'warning',
        'entity h zx_pivot target: Solstice does not resolve a `self.` anchor for a zx_pivot (D16); shown aiming at `self.aim`',
      ],
    ]);
    expect(m.roots[0]!.children[0]!.pivotSpec?.target).toEqual({
      type: 'anchor',
      anchorId: '1/entity/anchors/0',
    });
  });

  it('ignores the pivots of an unused template', () => {
    expect(
      problems(model('- template: {name: t, x_pivot: {target: {anchor: no.where}}}\n')),
    ).toEqual([]);
  });
});

/** World matrix of an entity with its pivot (as drawn). */
function world(roots: readonly SceneEntity[], poses: ReadonlyMap<string, Mat34>, name: string) {
  const walk = (list: readonly SceneEntity[], parent: Mat34): Mat34 | undefined => {
    for (const e of list) {
      const pose = poses.get(e.id);
      const m = multiply(multiply(parent, e.transform), pose ?? IDENTITY);
      if (e.name === name) return m;
      const hit = walk(e.children, m);
      if (hit) return hit;
    }
    return undefined;
  };
  return walk(roots, IDENTITY)!;
}

const norm = (v: readonly number[]): Vec3 => {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return [v[0]! / l, v[1]! / l, v[2]! / l];
};

describe('orientPivots — heliostat example', () => {
  const m = buildSceneModel(loadYaml(readExample('heliostat-field.yaml')).doc);

  it('leaves the pivots at rest until the sun direction is set', () => {
    const r = orientPivots(m, null);
    expect(r.poses.size).toBe(0);
    expect(r.diagnostics.map((d) => [d.severity, d.message])).toEqual([
      ['info', '2 pivot(s) shown in their rest orientation: set the sun direction to orient them.'],
    ]);
  });

  it('turns each heliostat so the sunlight reflects onto the receiver anchor', () => {
    const sun = { azimuth: 120, elevation: 35 };
    const r = orientPivots(m, sun);
    expect(r.diagnostics).toEqual([]);
    expect(r.poses.size).toBe(2);
    const d = sunDirection(sun);
    const aim = applyToPoint(world(m.roots, r.poses, 'receiver'), [0, 0, 0]);
    for (const h of [m.roots[1]!, m.roots[2]!]) {
      const reflector = world([h], r.poses, 'reflector');
      // The facet's normal is its local +Z, its centre the pivot's centre (ref_point 0).
      const n = norm([reflector[6], reflector[7], reflector[8]]);
      const at = applyToPoint(reflector, [0, 0, 0]);
      const k = 2 * (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]);
      const out = [d[0] - k * n[0], d[1] - k * n[1], d[2] - k * n[2]];
      const towards = norm([aim[0] - at[0], aim[1] - at[1], aim[2] - at[2]]);
      out.forEach((v, i) => expect(v, h.name).toBeCloseTo(towards[i]!, 9));
    }
  });
});

describe('orientPivots — failures stop Solstice', () => {
  it('reports a pivot Solstice cannot orient, at load (sun at the zenith) and for -D', () => {
    // An x_pivot whose axis X is vertical: the zenith sun runs along it.
    const m = model(
      '- entity: {name: h, transform: {rotation: [0, -90, 0]}, x_pivot: {target: {direction: [1, 0, 0]}}}\n',
    );
    const at = orientPivots(m, null).diagnostics.filter((d) => d.severity === 'error');
    expect(at.map((d) => d.message)).toEqual([
      'entity h x_pivot: Solstice cannot orient it when it loads the scene (sun at the zenith): the sunlight is (nearly) parallel to the rotation axis X',
    ]);
    const run = orientPivots(m, { azimuth: 0, elevation: 90 }).diagnostics;
    expect(run.map((d) => d.message)).toContain(
      'entity h x_pivot: Solstice cannot orient it for the sun direction -D0,90: the sunlight is (nearly) parallel to the rotation axis X',
    );
    expect(run[0]!.range).toBeDefined();
  });

  it('reports a target no farther than ref_point', () => {
    const m = model(
      '- entity: {name: h, zx_pivot: {ref_point: [0, 0, 5], target: {position: [0, 1, 1]}}}\n',
    );
    expect(
      orientPivots(m, { azimuth: 0, elevation: 45 }).diagnostics.map((d) => d.message),
    ).toEqual([
      'entity h zx_pivot: Solstice cannot orient it when it loads the scene (sun at the zenith): the target is not farther than `ref_point` from the centre of rotation',
      'entity h zx_pivot: Solstice cannot orient it for the sun direction -D0,45: the target is not farther than `ref_point` from the centre of rotation',
    ]);
  });

  it('orients a pivot under an oriented pivot ancestor, parents first', () => {
    const m = model(
      '- entity: {name: a, zx_pivot: {target: {position: [5, 50, 20]}}, children: [{name: m, children: [{name: b, x_pivot: {target: {direction: [0, 0, 1]}}}]}]}\n',
    );
    const r = orientPivots(m, { azimuth: 30, elevation: 60 });
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(r.poses.size).toBe(2);
  });
});
