import { describe, expect, it } from 'vitest';
import {
  buildConcentrator,
  buildHeliostats,
  leafAngle,
  odeilloYaml,
  WIDE_OPEN,
} from '../scripts/odeillo.ts';
import { readExample } from './helpers';

// Reference figures: field plan of PROMES-CNRS, and annex IV of the thesis of
// F. Hénault (1987); links in scripts/odeillo.ts.
describe('Odeillo example', () => {
  const west = buildConcentrator();
  const facets = west.flatMap((panel) => panel.facets);

  it('is what the script writes', () => {
    expect(readExample('odeillo.yaml') === odeilloYaml()).toBe(true);
  });

  it('has the 63 heliostats of the plan, symmetric about the axis', () => {
    const heliostats = buildHeliostats();
    expect(new Set(heliostats.map((h) => h.number)).size).toBe(63);
    expect(heliostats.reduce((sum, h) => sum + h.position[0], 0)).toBe(0);
    const at = (n: number) => heliostats.find((h) => h.number === n)?.position;
    expect(at(18)).toEqual([18.75, 86.38, -10.5]);
    expect(at(84)?.[2]).toBe(24.5);
  });

  it('has the panels and the size of the real concentrator', () => {
    expect(west).toHaveLength(84);
    // 55 or 60 facets on most panels, about 9,500 in all with those in the shadow.
    const whole = west.filter((p) => p.facets.length === 55 || p.facets.length === 60);
    expect(whole.length).toBeGreaterThan(70);
    expect(facets.length * 2).toBeGreaterThan(9_200);
    expect(facets.length * 2).toBeLessThan(9_600);
    // 54 m wide, 1,830 m² seen from the front.
    const width = 2 * Math.max(...facets.map((f) => f.centre.w + f.width / 2));
    expect(Math.abs(width - 54)).toBeLessThan(1.5);
    const area = facets.reduce(
      (sum, { centre, width: w, height }) =>
        sum + (2 * w * height) / Math.hypot(1, centre.w / 36, centre.z / 36),
      0,
    );
    expect(Math.abs(area / 1830 - 1)).toBeLessThan(0.02);
  });

  it('keeps the facets of a row apart', () => {
    for (const { facets: list } of west) {
      for (const f of list) {
        expect(f.width).toBeGreaterThan(0.05);
        expect(f.width).toBeLessThanOrEqual(0.49);
        expect(f.height).toBeLessThanOrEqual(0.4901);
      }
    }
  });

  it('turns the leaves of the doors from closed to flat', () => {
    expect(leafAngle(0)).toBeCloseTo(36.1, 1);
    expect(leafAngle(1.89)).toBeCloseTo(90, 9);
    expect(leafAngle(3.5)).toBeCloseTo(133.5, 1);
    expect(leafAngle(WIDE_OPEN)).toBeCloseTo(180, 9);
  });
});
