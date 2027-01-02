import { readFileSync } from 'node:fs';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createAppStore, pickedOf } from '../src/app/store';
import { setHeliostats } from '../src/edit/heliostats';
import { removeFromField } from '../src/edit/fieldItems';
import type { Mesh } from '../src/geometry/mesh';
import { IDENTITY } from '../src/geometry/transform';
import { isSelected } from '../src/scene/batches';
import { isInside, middles, rectangle, seenIn } from '../src/scene/shape';

/** Several heliostats selected at once (ADR 0010). */

const FIXTURE = readFileSync('tests/fixtures/heliostats.yaml', 'utf8');

async function open(text = FIXTURE) {
  const store = createAppStore();
  await store.getState().openFiles([{ path: 'a.yaml', blob: new Blob([text]) }]);
  const get = store.getState;
  const list = () => get().file?.field?.list ?? [];
  return {
    get,
    id: (name: string) => list().find((h) => h.name === name)?.id ?? '',
    names: () => {
      const picked = pickedOf(get());
      return list()
        .filter((h) => picked.includes(h.id))
        .map((h) => h.name);
    },
  };
}

describe('the group', () => {
  it('starts from the heliostat selected, and is a plain selection when one is left', async () => {
    const { get, id, names } = await open();
    get().select(`${id('line_1')}/children/0`);
    get().toggle(id('line_3'));
    expect(names()).toEqual(['line_1', 'line_3']);
    expect(get().selection).toBeNull();
    get().toggle(`${id('line_1')}/children/0`);
    expect(get().selection).toBe(id('line_3'));
    expect(get().group.size).toBe(0);
    get().toggle(id('line_3'));
    expect(get().selection).toBeNull();
  });

  it('adds and takes out several, and a selection replaces it', async () => {
    const { get, id, names } = await open();
    const ids = ['line_3', 'line_1', 'own_1'].map(id);
    get().pick(ids, { mode: 'add' });
    expect(names()).toEqual(['line_1', 'line_3', 'own_1']);
    get().pick([id('line_1'), id('line_2')], { mode: 'remove' });
    expect(names()).toEqual(['line_3', 'own_1']);
    get().toggle('0/sun'); // no heliostat
    get().pick([], { mode: 'add' });
    expect(names()).toEqual(['line_3', 'own_1']);
    get().select('0/sun');
    expect(names()).toEqual([]);
  });

  it('follows a change of state, its undo, and the deletion of another heliostat', async () => {
    const { get, id, names } = await open();
    const group = ['line_2', 'nested_1', 'own_1'];
    get().pick(group.map(id), { mode: 'add' });
    const field = get().file?.field;
    if (!field) throw new Error('no heliostats');
    const { patches } = setHeliostats(field, [...get().group], {
      state: 'disabled',
      normal: [0, 0, 1],
    });
    get().edit(patches, { label: 'Disable' });
    expect(names()).toEqual(group);
    const off = get().file?.field;
    expect(off?.list.filter((h) => h.state).map((h) => h.name)).toEqual(group);
    get().edit(off ? removeFromField(off, id('line_1')) : [], { label: 'Delete' });
    expect(names()).toEqual(group);
    get().undo();
    get().undo();
    expect(names()).toEqual(group);
    expect(get().file?.yaml.text).toBe(FIXTURE);
  });

  it('is forgotten with the file', async () => {
    const { get, id } = await open();
    get().pick([id('line_1'), id('line_2')], { mode: 'add' });
    get().setPicking(true);
    await get().openFiles([{ path: 'b.yaml', blob: new Blob([FIXTURE]) }]);
    expect(get().group.size).toBe(0);
    expect(get().picking).toBe(false);
  });

  it('shows the objects of each of its heliostats as selected', () => {
    const group = new Set(['1/entity', '12/entity/children/0']);
    expect(isSelected('12/entity/children/0/geometry/1', group)).toBe(true);
    expect(isSelected('12/entity/geometry/1', group)).toBe(false);
    expect(isSelected('1/entity', group)).toBe(true);
  });
});

describe('a shape drawn on the view', () => {
  it('holds the points inside, a hollow lasso and any corner of a rectangle included', () => {
    const box = rectangle({ x: 10, y: 20 }, { x: 0, y: 0 });
    expect(isInside({ x: 5, y: 10 }, box)).toBe(true);
    expect(isInside({ x: 11, y: 10 }, box)).toBe(false);
    const horseshoe = [
      [0, 0],
      [30, 0],
      [30, 30],
      [20, 30],
      [20, 10],
      [10, 10],
      [10, 30],
      [0, 30],
    ].map(([x = 0, y = 0]) => ({ x, y }));
    expect(isInside({ x: 15, y: 20 }, horseshoe)).toBe(false);
    expect(isInside({ x: 5, y: 20 }, horseshoe)).toBe(true);
    expect(isInside({ x: 5, y: 20 }, [])).toBe(false);
  });

  it('takes the middle of what a heliostat draws', () => {
    const mesh = { positions: new Float32Array([0, 0, 0, 2, 4, 6]) } as unknown as Mesh;
    const moved = [...IDENTITY] as unknown as typeof IDENTITY;
    const found = middles(
      [
        { id: '1/entity/geometry/0', mesh, world: IDENTITY },
        { id: '2/entity/geometry/0', mesh, world: moved },
      ],
      new Set(['1/entity']),
    );
    expect([...found.keys()]).toEqual(['1/entity']);
    expect(found.get('1/entity')?.toArray()).toEqual([1, 2, 3]);
  });

  it('selects what the camera sees in it, not what is behind', () => {
    const camera = new PerspectiveCamera(90, 1, 0.1, 100); // looks along −Z
    camera.updateMatrixWorld();
    const places = new Map([
      ['left', new Vector3(-5, 0, -10)],
      ['right', new Vector3(5, 0, -10)],
      ['behind', new Vector3(5, 0, 10)],
    ]);
    const size = { width: 200, height: 200 };
    const at = (a: number, b: number) =>
      seenIn(places, rectangle({ x: a, y: 50 }, { x: b, y: 150 }), camera, size);
    expect(at(0, 100)).toEqual(['left']); // at x = 50
    expect(at(0, 200)).toEqual(['left', 'right']);
  });
});
