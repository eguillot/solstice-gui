import { describe, expect, it } from 'vitest';
import { azimuthError, elevationError, sunDirection, sunOption } from '../../src/geometry/sun';

// spec: solstice-format.md#sun — `solstice -D azimuth,elevation`, [MAN1].
describe('sunDirection', () => {
  const close = (a: readonly number[], b: readonly number[]) =>
    a.forEach((v, i) => expect(v).toBeCloseTo(b[i] ?? NaN, 12));

  it('gives the vectors of the man page', () => {
    close(sunDirection({ azimuth: 0, elevation: 0 }), [-1, 0, 0]);
    close(sunDirection({ azimuth: 90, elevation: 0 }), [0, -1, 0]);
    close(sunDirection({ azimuth: 180, elevation: 0 }), [1, 0, 0]);
    close(sunDirection({ azimuth: 270, elevation: 0 }), [0, 1, 0]);
    for (const azimuth of [0, 45, 300]) close(sunDirection({ azimuth, elevation: 90 }), [0, 0, -1]);
  });

  it('is a unit vector pointing down', () => {
    const d = sunDirection({ azimuth: 45, elevation: 70 });
    expect(Math.hypot(...d)).toBeCloseTo(1, 12);
    expect(d[2]).toBeLessThan(0);
  });
});

describe('sun angle bounds (solstice_args.c)', () => {
  it('takes the azimuth in [0, 360[', () => {
    expect(azimuthError(0)).toBeUndefined();
    expect(azimuthError(359.9)).toBeUndefined();
    expect(azimuthError(360)).toMatch(/\[0, 360\[/);
    expect(azimuthError(-1)).toMatch(/\[0, 360\[/);
  });

  it('takes the elevation in [0, 90]', () => {
    expect(elevationError(0)).toBeUndefined();
    expect(elevationError(90)).toBeUndefined();
    expect(elevationError(90.5)).toMatch(/\[0, 90\]/);
    expect(elevationError(-0.1)).toMatch(/\[0, 90\]/);
  });
});

describe('sunOption', () => {
  it('writes the command-line option', () => {
    expect(sunOption({ azimuth: 45, elevation: 70 })).toBe('-D45,70');
    expect(sunOption({ azimuth: 180.5, elevation: 30 })).toBe('-D180.5,30');
  });
});
