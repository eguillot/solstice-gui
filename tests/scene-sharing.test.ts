import { Box3, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { holdGeometry, meshOf, sharedGeometry } from '../src/scene/buffers';
import { needsFraming } from '../src/scene/framing';
import type { SceneObject } from '../src/model/scene';

const object = (params: SceneObject['params'], id = 'a'): SceneObject => ({
  id,
  label: id,
  shape: 'cylinder',
  front: 'matte',
  back: 'matte',
  transform: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  ...(params ? { params } : {}),
});
const cylinder = (radius: number) =>
  ({ shape: 'cylinder', radius, height: 2, slices: 16, stacks: 1 }) as const;

describe('shared meshes and geometries', () => {
  it('gives equal parameters one mesh and one geometry', () => {
    const a = meshOf(object(cylinder(1))).mesh;
    const b = meshOf(object({ ...cylinder(1) }, 'b')).mesh;
    const c = meshOf(object(cylinder(2))).mesh;
    if (!a || !b || !c) throw new Error('no mesh');
    expect(b).toBe(a);
    expect(c).not.toBe(a);
    expect(sharedGeometry(b)).toBe(sharedGeometry(a));
    expect(sharedGeometry(c)).not.toBe(sharedGeometry(a));
  });

  it('frees the GPU buffers with the last user only', () => {
    const { mesh } = meshOf(object(cylinder(3)));
    if (!mesh) throw new Error('no mesh');
    const dispose = vi.spyOn(sharedGeometry(mesh), 'dispose');
    const [first, second] = [holdGeometry(mesh), holdGeometry(mesh)];
    first();
    expect(dispose).not.toHaveBeenCalled();
    second();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

describe('needsFraming', () => {
  const box = (max: number) => new Box3(new Vector3(0, 0, 0), new Vector3(max, max, max));
  it('frames a first scene, then only a change of extent', () => {
    expect(needsFraming(null, box(10))).toBe(true);
    expect(needsFraming(null, new Box3())).toBe(true);
    expect(needsFraming(new Box3(), box(10))).toBe(true);
    expect(needsFraming(new Box3(), new Box3())).toBe(false);
    expect(needsFraming(box(10), box(10.2))).toBe(false);
    expect(needsFraming(box(10), box(20))).toBe(true);
    expect(needsFraming(box(20), box(10))).toBe(true);
    expect(needsFraming(box(10), new Box3())).toBe(false);
  });
});
