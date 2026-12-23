import { Box3, BoxGeometry, Group, Matrix4, Mesh, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { holdGeometry, meshOf, sharedGeometry } from '../src/scene/buffers';
import { boxOf, boxToFrame, needsFraming, START } from '../src/scene/framing';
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

describe('boxToFrame', () => {
  it("is the scene's box, or a box around the origin for an empty scene", () => {
    const box = new Box3(new Vector3(1, 2, 3), new Vector3(4, 5, 6));
    expect(boxToFrame(box)).toEqual(box);
    const empty = boxToFrame(new Box3());
    expect(empty.getCenter(new Vector3()).length()).toBe(0);
    expect(empty.getSize(new Vector3()).x).toBeCloseTo(START.length());
  });
});

// review #77: no frame is drawn while the view is hidden.
describe('boxOf', () => {
  it('applies the transforms of the entities before any frame is drawn', () => {
    const [content, entity] = [new Group(), new Group()];
    entity.matrixAutoUpdate = false;
    entity.matrix.copy(new Matrix4().makeTranslation(30, 0, 0));
    entity.add(new Mesh(new BoxGeometry(2, 2, 2)));
    content.add(entity);
    const box = boxOf(content);
    expect(box.min.toArray()).toEqual([29, -1, -1]);
    expect(box.max.toArray()).toEqual([31, 1, 1]);
    expect(boxOf(null).isEmpty()).toBe(true);
  });
});
