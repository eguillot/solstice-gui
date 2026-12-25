import { describe, expect, it } from 'vitest';
import {
  distanceToFocus,
  HELIOSTATS,
  moduleFocal,
  modulePose,
  themisYaml,
} from '../scripts/themis.ts';
import { readExample } from './helpers';

// Reference figures: note of PROMES-CNRS (2026) and thesis of F. Hénault
// (1987); links in scripts/themis.ts.
describe('Thémis example', () => {
  const yaml = readExample('themis.yaml');

  it('is what the script writes', () => {
    expect(yaml === themisYaml()).toBe(true);
  });

  it('has the 107 heliostats of PROMES-CNRS', () => {
    expect(new Set(HELIOSTATS.map(([name]) => name)).size).toBe(107);
    // Table of the note, X south, Y west, Z from the focal point:
    // F09 is −109.715, −68.543, −55.764.
    const f09 = HELIOSTATS.find(([name]) => name === 'F09');
    expect(f09?.slice(1, 3)).toEqual([68.543, 109.715]);
    expect(Math.abs((f09?.[3] ?? 0) - 86 + 55.764)).toBeLessThan(0.005);
  });

  it('has the mirror area of the note, 54.07 m² per heliostat', () => {
    const area = (kind: string) => {
      const block = yaml.split(`&${kind}_f100\n`)[1]?.split('\n- geometry')[0] ?? '';
      return [...block.matchAll(/vertices: (\[\[.*?\]\])/g)].reduce((sum, match) => {
        const points = JSON.parse(match[1] ?? '[]') as [number, number][];
        const side = (axis: 0 | 1) =>
          Math.max(...points.map((p) => p[axis])) - Math.min(...points.map((p) => p[axis]));
        return sum + side(0) * side(1);
      }, 0);
    };
    expect(8 * area('large') + area('small')).toBeCloseTo(54.07, 2);
  });

  it('turns the normal of each module to the centre of the sphere of radius 2f', () => {
    const focal = 84.4;
    const { translation, rotation } = modulePose(-3.454, 1.86, focal);
    const [a, b] = rotation.map((angle) => (angle * Math.PI) / 180) as [number, number];
    // Rx·Ry applied to +Z.
    const normal = [Math.sin(b), -Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b)];
    const centre = translation.map((t, i) => t + 2 * focal * (normal[i] ?? 0));
    [0, 0, 2 * focal].forEach((expected, i) => expect(centre[i]).toBeCloseTo(expected, 9));
  });

  it('gives a heliostat the nearest module focal length as built', () => {
    expect(distanceToFocus(0, 0, 0)).toBe(86);
    expect([84, 119, 121, 160, 230].map(moduleFocal)).toEqual([100, 100, 140, 140, 240]);
  });
});
