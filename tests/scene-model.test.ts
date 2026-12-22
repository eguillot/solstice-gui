import { describe, expect, it } from 'vitest';
import { applyToPoint, multiply, type Mat34 } from '../src/geometry/transform';
import { buildSceneModel, stlPaths, type SceneEntity } from '../src/model/scene';
import { loadYaml } from '../src/yaml/load';
import { readExample } from './helpers';

const model = (text: string) => buildSceneModel(loadYaml(text).doc);

function find(roots: readonly SceneEntity[], name: string): SceneEntity | undefined {
  for (const e of roots) {
    if (e.name === name) return e;
    const hit = find(e.children, name);
    if (hit) return hit;
  }
  return undefined;
}

describe('buildSceneModel — heliostat example', () => {
  const m = buildSceneModel(loadYaml(readExample('heliostat-field.yaml')).doc);

  it('instantiates entities only (templates via their instances)', () => {
    expect(m.roots.map((e) => e.name)).toEqual(['tower', 'H1', 'H2', 'control_room']);
    expect(m.roots[1]!.children[0]!.name).toBe('pivot');
    expect(m.roots[1]!.children[0]!.pivot).toBe('zx_pivot');
  });

  it('uses the outline ids', () => {
    expect(m.roots[0]!.id).toBe('4/entity');
    expect(m.roots[0]!.objects[0]!.id).toBe('4/entity/geometry/0');
    expect(m.roots[1]!.children[0]!.children[0]!.objects[0]!.id).toBe(
      '6/entity/children/0/children/0/geometry/0',
    );
  });

  it('validates supported shapes and keeps their params', () => {
    const cyl = m.roots[0]!.objects[0]!;
    expect(cyl.params).toEqual({ shape: 'cylinder', radius: 2, height: 40, slices: 32, stacks: 1 });
    expect([cyl.front, cyl.back]).toEqual(['matte', 'matte']);
    expect(stlPaths(m)).toEqual(['assets/control-room.stl']);
  });

  it('reads double-sided materials through aliases', () => {
    const facet = find(m.roots, 'reflector')!.objects[0]!;
    expect(facet.shape).toBe('plane');
    expect(facet.params).toEqual({ shape: 'plane', slices: 1 });
    expect(facet.clips?.map((c) => c.operation)).toEqual(['AND']);
    expect([facet.front, facet.back]).toEqual(['mirror', 'matte']);
  });

  it('composes entity and object transforms in the Solstice order', () => {
    const tower = m.roots[0]!;
    const receiver = tower.children[0]!;
    // receiver origin in world = tower · receiver · (0,0,0)
    const world: Mat34 = multiply(tower.transform, receiver.transform);
    expect(applyToPoint(world, [0, 0, 0])).toEqual([0, 0, 42]);
    // cylinder object translated by +20: base at z = 0 for height 40 (centred mesh)
    expect(applyToPoint(tower.objects[0]!.transform, [0, 0, -20])).toEqual([0, 0, 0]);
  });

  it('reports nothing: pivots are oriented later (model/pivots)', () => {
    expect(m.diagnostics).toEqual([]);
  });

  it('resolves the pivots and their anchor target', () => {
    const pivot = m.roots[1]!.children[0]!;
    expect(pivot.pivotSpec).toMatchObject({
      kind: 'zx_pivot',
      refPoint: [0, 0, 0],
      spacing: 0,
      target: { type: 'anchor', anchorId: '4/entity/children/0/anchors/0' },
      label: 'entity pivot zx_pivot',
    });
  });
});

describe('buildSceneModel — validation', () => {
  it('reports invalid shape parameters and skips rendering them', () => {
    const m = model(
      '- sun: {dni: 1}\n- entity: {name: e, primary: 0, geometry: [{material: {virtual: ""}, cylinder: {height: 0, radius: 1}}]}\n',
    );
    expect(m.roots[0]!.objects[0]!.params).toBeUndefined();
    expect(m.diagnostics[0]!.message).toBe('e: cylinder: `height` = 0 is out of ]0, INF)');
    expect(m.diagnostics[0]!.spec).toBe('cylinder');
  });

  it('reports invalid transforms and falls back to identity', () => {
    const m = model('- sun: {dni: 1}\n- entity: {name: e, transform: {translation: [1, 2]}}\n');
    expect(m.diagnostics.map((d) => d.message)).toEqual([
      'entity e transform: `translation` must be a list of 3 numbers',
    ]);
  });

  it('defaults a missing rotation to zero', () => {
    const m = model('- entity: {name: e, transform: {translation: [1, 2, 3]}}\n');
    expect(applyToPoint(m.roots[0]!.transform, [0, 0, 0])).toEqual([1, 2, 3]);
  });

  it('does not loop on a self-referencing template', () => {
    expect(() => model('- entity: &t\n    name: a\n    children: [*t]\n')).not.toThrow();
  });
});

describe('buildSceneModel — quadrics example', () => {
  const m = model(readExample('quadrics.yaml'));
  it('validates the five quadrics without diagnostics', () => {
    expect(m.diagnostics).toEqual([]);
    expect(m.roots.map((e) => e.objects[0]!.params?.shape)).toEqual([
      'plane',
      'parabol',
      'parabolic-cylinder',
      'hyperbol',
      'hemisphere',
    ]);
    expect(m.roots.every((e) => e.objects[0]!.clips!.length > 0)).toBe(true);
  });
});
