import {
  Color,
  Group,
  InstancedMesh,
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
import {
  groupItems,
  isBatchable,
  MergedMesh,
  ObjectBatches,
  type BatchItem,
} from '../src/scene/batches';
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
const drawn = (parent: Group) => parent.children as MergedMesh[];
const pickedIn = (batch: MergedMesh, i: number) =>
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
    expect([...groups.values()].map((g) => g.items.map((i) => i.id))).toEqual([
      ['a', 'c'],
      ['b'],
      ['d'],
    ]);
  });
  it('splits a group over the vertex limit', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => item(id, 0)); // 36 vertices each
    const ids = (max: number) =>
      [...groupItems(items, max).values()].map((g) => g.items.map((i) => i.id));
    expect(ids(144)).toEqual([['a', 'b', 'c', 'd']]);
    expect(ids(143)).toEqual([['a', 'b', 'c'], ['d']]);
    // A mesh over the limit is drawn all the same.
    expect(ids(1)).toEqual([['a'], ['b'], ['c'], ['d']]);
  });
  it('sets the most repeated meshes apart when copying them takes too much memory', () => {
    const big = { mesh: cube(3) };
    const items = [item('a', 0), item('b', 0), item('c', 0, big), item('d', 0, big), item('e', 0)];
    const groups = (repeated: number) =>
      [...groupItems(items, 1000, repeated).values()].map((g) => [
        g.repeated,
        g.items.map((i) => i.id).join(''),
      ]);
    // Two more copies of a cube, one of the other: 108 vertices.
    expect(groups(108)).toEqual([[false, 'abcde']]);
    expect(groups(107)).toEqual([
      [true, 'abe'],
      [false, 'cd'],
    ]);
    expect(groups(35)).toEqual([
      [true, 'abe'],
      [true, 'cd'],
    ]);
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

  /** What a batch draws, as the GPU does: each triangle's vertices with the matrix they name. */
  const contents = (batch: MergedMesh) => {
    const { position, objectIndex } = batch.geometry.attributes as Record<string, BufferAttribute>;
    const { _multiDrawStarts, _multiDrawCounts, _multiDrawCount } = batch as unknown as {
      _multiDrawStarts: Int32Array;
      _multiDrawCounts: Int32Array;
      _multiDrawCount: number;
    };
    const triangles: string[] = [];
    for (let r = 0; r < _multiDrawCount; r++) {
      const start = _multiDrawStarts[r]!;
      for (let v = start; v < start + _multiDrawCounts[r]!; v += 3) {
        const corners = [0, 1, 2].map((k) =>
          new Vector3()
            .fromBufferAttribute(position!, v + k)
            .applyMatrix4(batch.getMatrixAt(objectIndex!.getX(v + k), new Matrix4()) as Matrix4)
            .toArray()
            .map((c) => c.toFixed(3)),
        );
        // Three times the same point: the end of a slot, which draws nothing.
        if (new Set(corners.map(String)).size > 1) triangles.push(corners.join(' '));
      }
    }
    return { triangles: triangles.sort(), draws: _multiDrawCount };
  };

  it('changes only the objects that did, whatever the edits, as if made again', () => {
    const start = Array.from({ length: 12 }, (_, i) =>
      item(`${i}`, i * 10, { mesh: cube(1 + i / 4) }),
    );
    const { parent, batches } = setUp(start);
    const [batch] = drawn(parent);
    const same = (items: BatchItem[]) => {
      batches.update(items);
      expect(drawn(parent)).toEqual([batch]);
      const again = contents(drawn(setUp(items).parent)[0]!);
      expect(contents(batch!).triangles).toEqual(again.triangles);
      expect(again.draws).toBe(1);
      expect(boxOf(parent)).toEqual(boxOf(setUp(items).parent));
    };
    const changed = start.map((it, i) => (i === 5 ? { ...it, mesh: cube(9) } : it));
    const place = vi.spyOn(batch!, 'setMatrixAt');
    const shape = vi.spyOn(batch!, 'setGeometryAt');
    const ranges = () =>
      Object.values(batch!.geometry.attributes).map((a) => (a as BufferAttribute).updateRanges);
    expect(ranges()).toEqual([[], [], []]); // new buffers are sent whole
    same(changed);
    expect(ranges().map((r) => r.map(({ count }) => count))).toEqual([[108], [108], [36]]); // one cube
    expect(place).toHaveBeenCalledTimes(1);
    expect(shape).toHaveBeenCalledTimes(1);
    same(start); // undone
    same(start.map((it, i) => (i === 3 ? item('3', 35, { mesh: it.mesh }) : it)));
    expect(place).toHaveBeenCalledTimes(3);
    same(start.filter((_, i) => i !== 2 && i !== 11)); // deleted
    same([...start.slice(0, 4), item('new', -20, { mesh: cube(7) }), ...start.slice(4)]);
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

  it('marks the heliostats that are off, in the same buffers, beside the selection', () => {
    const { parent, batches } = setUp([item('a', 0), item('b', 5), item('c', 10)]);
    const [batch] = drawn(parent);
    const marks = () =>
      [0, 1, 2].map((i) => (batch!.getColorAt(i, new Color()) as Color).toArray().join(''));
    expect(marks()).toEqual(['111', '111', '111']);
    batches.select('b');
    batches.update([
      item('a', 0, { off: 'standby' }),
      item('b', 5, { off: 'disabled' }),
      item('c', 10),
    ]);
    expect(drawn(parent)).toEqual([batch]);
    expect(marks()).toEqual(['101', '010', '111']);
    batches.select(null);
    expect(marks()).toEqual(['101', '110', '111']);
    batches.update([item('a', 0), item('b', 5), item('c', 10)]);
    expect(marks()).toEqual(['111', '111', '111']);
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
    // Another object takes the slot of the first one.
    batches.update([item('b', 10), item('c', 20, { mesh: cube(1) })]);
    parent.updateWorldMatrix(true, true);
    expect([0, 10, 20].map((x) => under(x, 50, -1))).toEqual([undefined, 'b', 'c']);
    expect(batches.idAt(new Group(), 0)).toBeUndefined();
  });

  it('draws a heavy mesh repeated many times once, by instances', () => {
    // 80 000 triangles or so, 20 times: too much to copy.
    const { mesh } = meshOf({
      ...object('ball', 1),
      shape: 'sphere',
      params: { shape: 'sphere', radius: 1, slices: 200, stacks: 200 },
    });
    const balls = Array.from({ length: 20 }, (_, i) => item(`e/${i}`, i * 5, { mesh: mesh! }));
    const { parent, batches } = setUp([...balls, item('f', -10)]);
    const [many, one] = parent.children;
    expect(many).toBeInstanceOf(InstancedMesh);
    expect(one).toBeInstanceOf(MergedMesh);
    expect((many as InstancedMesh).count).toBe(20);
    parent.updateWorldMatrix(true, true);
    const under = (x: number) => {
      const [hit] = new Raycaster(new Vector3(x, 0, 9), new Vector3(0, 0, -1)).intersectObject(
        parent,
      );
      return hit && batches.idAt(hit.object, hit.batchId ?? hit.instanceId);
    };
    expect(under(15)).toBe('e/3');
    batches.select('e/3');
    const mark = (i: number) => {
      const color = new Color();
      (many as InstancedMesh).getColorAt(i, color);
      return color.r;
    };
    expect([mark(2), mark(3)]).toEqual([1, 0]);
    // One less: same buffers, and the selection follows its object.
    batches.update(balls.slice(1));
    expect(parent.children).toEqual([many]);
    expect([mark(2), mark(3)]).toEqual([0, 1]);
    expect(boxOf(parent).min.x).toBeCloseTo(4, 2);
  });

  it('removes and frees everything when disposed', () => {
    const { parent, batches } = setUp([item('a', 0), item('b', 0, { back: 'mirror' })]);
    const spies = drawn(parent).map((b) => vi.spyOn(b, 'dispose'));
    batches.dispose();
    expect(parent.children).toEqual([]);
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
  });
});
