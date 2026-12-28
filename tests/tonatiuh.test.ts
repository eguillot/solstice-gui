import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { readExample } from './helpers';

type Vec = [number, number, number];
interface Item {
  geometry?: Item[];
  children?: Item[];
  entity?: Item;
  name?: string;
  transform?: { translation?: Vec; rotation?: Vec };
  zx_pivot?: { target: { position?: Vec; direction?: Vec } };
  hemisphere?: { radius: number; clip: { vertices: [number, number][] }[] };
  parabol?: { focal: number };
}

const entities = (file: string): Item[] =>
  (parse(readExample(file), { maxAliasCount: -1 }) as Item[]).flatMap((x) => x.entity ?? []);
const named = (items: Item[], name: string): Item => {
  const found = items.find((x) => x.name === name);
  if (!found) throw new Error(`no entity ${name}`);
  return found;
};
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const plus = (a: Vec, b: Vec, k = 1): Vec => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const unit = (a: Vec): Vec => plus([0, 0, 0], a, 1 / Math.sqrt(dot(a, a)));
/** Image of +Z by R = Rx·Ry·Rz (docs/solstice-format.md, Transform). */
const zAxis = ([rx, ry]: Vec): Vec => {
  const [x, y] = [(rx * Math.PI) / 180, (ry * Math.PI) / 180];
  return [Math.sin(y), -Math.sin(x) * Math.cos(y), Math.cos(x) * Math.cos(y)];
};
const place = (item: Item) => ({
  at: item.transform?.translation ?? ([0, 0, 0] as Vec),
  z: zAxis(item.transform?.rotation ?? [0, 0, 0]),
});

describe('NREL furnace example', () => {
  const all = entities('nrel-furnace.yaml');
  const mirrors = named(all, 'concentrator').geometry ?? [];
  const receiver = place(named(all, 'receiver'));

  it('has the dimensions of the furnace: 25 hexagons of 762 mm, 14.6 m, 7.01 m', () => {
    expect(mirrors).toHaveLength(25);
    for (const { hemisphere } of mirrors) {
      const x = hemisphere?.clip[0]?.vertices.map((v) => v[0]) ?? [];
      expect(Math.max(...x) - Math.min(...x)).toBeCloseTo(0.762, 3);
      expect(Math.abs((hemisphere?.radius ?? 0) - 14.6)).toBeLessThan(0.2);
    }
    expect(Math.abs(Math.sqrt(dot(receiver.at, receiver.at)) - 7.01)).toBeLessThan(0.05);
  });

  it('sends the central ray of each mirror to the centre of the receiver', () => {
    const beam = unit(named(all, 'heliostat').zx_pivot?.target.direction ?? [0, 0, 0]);
    for (const { at, z } of mirrors.map(place)) {
      const out = plus(beam, z, -2 * dot(beam, z));
      const far = dot(plus(receiver.at, at, -1), receiver.z) / dot(out, receiver.z);
      const miss = plus(plus(at, out, far), receiver.at, -1);
      expect(Math.sqrt(dot(miss, miss))).toBeLessThan(0.0005);
    }
  });
});

describe('Pentagonal field example', () => {
  it('turns its 1,971 heliostats about the line to the receiver, focused on it', () => {
    const all = entities('pentagonal-field.yaml');
    const target = place(named(all, 'receiver')).at;
    const heliostats = all.filter((x) => x.zx_pivot);
    expect(heliostats).toHaveLength(1971);
    for (const heliostat of heliostats) {
      expect(heliostat.zx_pivot?.target.position).toEqual(target);
      const { at, z } = place(heliostat);
      const line = plus(target, at, -1);
      const distance = Math.sqrt(dot(line, line));
      expect(dot(unit(line), z)).toBeGreaterThan(1 - 1e-9);
      const focal = heliostat.children?.[0]?.geometry?.[0]?.parabol?.focal ?? 0;
      expect(Math.abs(focal / distance - 1)).toBeLessThan(0.03);
    }
  });
});

describe('Parabolic dish example', () => {
  it('has its receiver at the focus', () => {
    const dish = named(entities('parabolic-dish.yaml'), 'dish').children ?? [];
    const mirror = named(dish, 'mirror');
    const focal = mirror.geometry?.[0]?.parabol?.focal ?? 0;
    // The mirror looks along +Y, the receiver back at it.
    const m = place(mirror);
    const r = place(named(dish, 'receiver'));
    const miss = plus(plus(m.at, m.z, focal), r.at, -1);
    expect(Math.sqrt(dot(miss, miss))).toBeLessThan(1e-9);
    expect(dot(m.z, r.z)).toBeCloseTo(-1);
  });
});
