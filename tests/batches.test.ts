import {
  BatchedMesh,
  Color,
  Group,
  Matrix4,
  Raycaster,
  Vector3,
  type BufferAttribute,
  type MeshStandardMaterial,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Mesh } from '../src/geometry/mesh';
import type { Mat34 } from '../src/geometry/transform';
import type { SceneEntity, SceneObject } from '../src/model/scene';
import { groupItems, isBatchable, ObjectBatches, type BatchItem } from '../src/scene/batches';
import { SCENE_COLORS } from '../src/scene/colors';
import { meshOf } from '../src/scene/buffers';
import { boxOf } from '../src/scene/framing';
import { objectsOf, placeScene } from '../src/scene/placement';

const at = (x: number, y = 0, z = 0): Mat34 => [1, 0, 0, 0, 1, 0, 0, 0, 1, x, y, z];
const object = (id: string, size: number, transform = at(0)): SceneObject => ({
  id,
  label: id,
  shape: 'cuboid',
  front: 'matte',
  back: 'matte',
  transform,
  params: { shape: 'cuboid', size: [size, size, size] },
});
const cube = (size: number): Mesh => {
  const { mesh } = meshOf(object('cube', size));
  if (!mesh) throw new Error('no mesh');
  return mesh;
};
const item = (id: string, x: number, more: Partial<BatchItem> = {}): BatchItem => ({
  id,
  mesh: cube(2),
  world: at(x),
  front: 'mirror',
  back: 'matte',
  ...more,
});
const drawn = (parent: Group) => parent.children as BatchedMesh[];
const pickedIn = (batch: BatchedMesh, i: number) =>
  (batch.getColorAt(i, new Color()) as Color).r === 0;

describe('placeScene (spec: solstice-format.md#pivots)', () => {
  // A quarter turn about Z: x → y.
  const turn: Mat34 = [0, 1, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0];
  const entity = (id: string, more: Partial<SceneEntity>): SceneEntity =>
    ({ id, transform: at(0), objects: [], anchors: [], children: [], ...more }) as SceneEntity;
  const roots = [
    entity('a', {
      transform: at(10),
      objects: [object('a/o', 1, at(1))],
      children: [entity('a/b', { transform: at(0, 0, 5), objects: [object('a/b/o', 1, at(2))] })],
    }),
    entity('c', { objects: [object('c/o', 1)] }),
  ];

  it('composes parent · entity · pivot · object', () => {
    const { objects } = placeScene(roots, new Map([['a', turn]]));
    const centres = objects.map(({ object, world }) => [object.id, ...world.slice(9)]);
    expect(centres).toEqual([
      ['a/o', 10, 1, 0],
      ['a/b/o', 10, 2, 5],
      ['c/o', 0, 0, 0],
    ]);
  });
  it('lists the objects in the order it places them', () => {
    const placed = placeScene(roots, new Map()).objects.map((p) => p.object);
    expect(objectsOf(roots)).toEqual(placed);
  });
});

describe('groupItems', () => {
  it('makes one group per pair of front and back materials, in the order of the file', () => {
    const groups = groupItems([
      item('a', 0),
      item('b', 0, { back: 'mirror' }),
      item('c', 0),
      item('d', 0, { front: 'matte', back: 'mirror' }),
    ]);
    expect([...groups.values()].map((g) => g.map((i) => i.id))).toEqual([['a', 'c'], ['b'], ['d']]);
  });
  it('splits a group over the vertex limit, counting a shared mesh once', () => {
    const big = { mesh: cube(3) }; // 36 vertices, as the other cube
    const items = [item('a', 0), item('b', 0), item('c', 0, big), item('d', 0, big)];
    const ids = (max: number) =>
      [...groupItems(items, max).values()].map((g) => g.map((i) => i.id));
    expect(ids(72)).toEqual([['a', 'b', 'c', 'd']]);
    expect(ids(71)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    // A mesh over the limit is drawn all the same.
    expect(ids(1)).toEqual(ids(71));
  });
  it('leaves transparent and wireframe sides out', () => {
    expect(isBatchable({ front: 'mirror', back: 'unknown' })).toBe(true);
    expect(isBatchable({ front: 'mirror', back: 'dielectric' })).toBe(false);
    expect(isBatchable({ front: 'virtual', back: 'virtual' })).toBe(false);
  });
});

describe('ObjectBatches', () => {
  const setUp = (items: BatchItem[]) => {
    const parent = new Group();
    const batches = new ObjectBatches(parent);
    batches.update(items);
    return { parent, batches };
  };

  it('moves the objects without building their buffers again', () => {
    const { parent, batches } = setUp([item('a', 0), item('b', 10)]);
    const [before] = drawn(parent);
    expect(boxOf(parent).max.x).toBe(11);
    batches.update([item('a', 0), item('b', 20)]);
    expect(drawn(parent)).toEqual([before]);
    expect(boxOf(parent).max.x).toBe(21);
    expect(before!.getMatrixAt(1, new Matrix4()).elements[12]).toBe(20);
  });

  /** What a batch draws: for each instance, its first vertices and its place. */
  const contents = (batch: BatchedMesh) =>
    Array.from({ length: batch.instanceCount }, (_, i) => {
      const { start, count } = batch.getGeometryRangeAt(batch.getGeometryIdAt(i))!;
      const { array } = batch.geometry.getAttribute('position');
      const { elements } = batch.getMatrixAt(i, new Matrix4());
      return [[...array.slice(start * 3, (start + count) * 3)], elements.slice(12, 15)];
    });

  it('changes only the objects that did, whatever the edits, as if made again', () => {
    const start = Array.from({ length: 12 }, (_, i) =>
      item(`${i}`, i * 10, { mesh: cube(1 + i / 4) }),
    );
    const { parent, batches } = setUp(start);
    const [batch] = drawn(parent);
    const same = (items: BatchItem[]) => {
      batches.update(items);
      expect(drawn(parent)).toEqual([batch]);
      expect(contents(batch!)).toEqual(contents(drawn(setUp(items).parent)[0]!));
      expect(boxOf(parent)).toEqual(boxOf(setUp(items).parent));
    };
    const changed = start.map((it, i) => (i === 5 ? { ...it, mesh: cube(9) } : it));
    const place = vi.spyOn(batch!, 'setMatrixAt');
    const shape = vi.spyOn(batch!, 'setGeometryAt');
    const ranges = () =>
      Object.values(batch!.geometry.attributes).map((a) => (a as BufferAttribute).updateRanges);
    expect(ranges()).toEqual([[], []]); // new buffers are sent whole
    same(changed);
    expect(ranges().map((r) => r.map(({ count }) => count))).toEqual([[108], [108]]); // one cube
    expect(place).not.toHaveBeenCalled();
    expect(shape).toHaveBeenCalledTimes(1);
    same(start); // undone
    same(start.map((it, i) => (i === 3 ? item('3', 35, { mesh: it.mesh }) : it)));
    expect(place).toHaveBeenCalledTimes(1);
    same(start.filter((_, i) => i !== 2 && i !== 11)); // deleted
    same([...start.slice(0, 4), item('new', -20, { mesh: cube(7) }), ...start.slice(4)]);
    same([...start, ...start.map((it, i) => ({ ...it, id: `copy${i}`, world: at(0, i * 10) }))]);
    same(start);
  });

  it('builds a batch again when its buffers are too small or much too large', () => {
    const { parent, batches } = setUp([item('a', 0), item('b', 10)]);
    const [first] = drawn(parent);
    const dispose = vi.spyOn(first!, 'dispose');
    const freeMaterial = vi.spyOn(first!.material, 'dispose');
    const many = Array.from({ length: 12 }, (_, i) =>
      item(`${i}`, i * 3, { mesh: cube(1 + i / 4) }),
    );
    batches.update(many);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(freeMaterial).toHaveBeenCalledTimes(1);
    const [second] = drawn(parent);
    expect(second!.instanceCount).toBe(12);
    batches.update([item('a', 0)]); // another scene
    expect(drawn(parent)).not.toContain(second);
    expect(drawn(parent).map((b) => b.instanceCount)).toEqual([1]);
    batches.update([item('a', 0, { front: 'matte' })]);
    expect(drawn(parent).map((b) => b.instanceCount)).toEqual([1]);
    batches.update([]);
    expect(parent.children).toEqual([]);
    expect(boxOf(parent).isEmpty()).toBe(true);
  });

  it('marks the selection and all that is under it, also after an edit', () => {
    const { parent, batches } = setUp([item('1/e/o', 0), item('1/e2/o', 5), item('2/o', 10)]);
    const marks = () => [0, 1, 2].map((i) => pickedIn(drawn(parent)[0]!, i));
    expect(marks()).toEqual([false, false, false]);
    batches.select('1/e');
    expect(marks()).toEqual([true, false, false]);
    // The instances now stand for other nodes.
    batches.update([item('0/o', 0), item('1/e/o', 5), item('1/e/p', 10)]);
    expect(marks()).toEqual([false, true, true]);
    // New buffers keep it.
    batches.update([item('1/e/o', 0), item('x', 5, { mesh: cube(4) }), item('y', 10)]);
    expect(marks()).toEqual([true, false, false]);
    batches.select(null);
    expect(marks()).toEqual([false, false, false]);
  });

  it('takes the colours of a theme without building anything again', () => {
    const { parent, batches } = setUp([item('a', 0), item('b', 10)]);
    const [batch] = drawn(parent);
    const { version } = batch!.material;
    batches.paint(SCENE_COLORS.light, false);
    expect(drawn(parent)).toEqual([batch]);
    expect(batch!.material.version).toBe(version); // same shader
    const color = () =>
      `#${(drawn(parent)[0]!.material as MeshStandardMaterial).color.getHexString()}`;
    expect(color()).toBe(SCENE_COLORS.light.looks.mirror.color);
    // Batches made later have them too.
    batches.update([item('a', 0)]);
    expect(color()).toBe(SCENE_COLORS.light.looks.mirror.color);
  });

  it('names the object under a ray, seen from either side', () => {
    const { parent, batches } = setUp([item('a', 0), item('b', 10)]);
    parent.updateWorldMatrix(true, true);
    const under = (x: number, z: number, dz: number) => {
      const [hit] = new Raycaster(new Vector3(x, 0, z), new Vector3(0, 0, dz)).intersectObject(
        parent,
      );
      return hit && batches.idAt(hit.object, hit.batchId);
    };
    expect(under(10, 50, -1)).toBe('b');
    expect(under(0, 50, -1)).toBe('a');
    expect(under(0, 0, 1)).toBe('a'); // from inside the cube
    expect(under(5, 50, -1)).toBeUndefined();
    expect(batches.idAt(new Group(), 0)).toBeUndefined();
  });

  it('removes and frees everything when disposed', () => {
    const { parent, batches } = setUp([item('a', 0), item('b', 0, { back: 'mirror' })]);
    const spies = drawn(parent).map((b) => vi.spyOn(b, 'dispose'));
    batches.dispose();
    expect(parent.children).toEqual([]);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
