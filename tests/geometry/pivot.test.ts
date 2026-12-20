import { describe, expect, it } from 'vitest';
import { pivotMatrix, solvePivot, type PivotInput } from '../../src/geometry/pivot';
import { applyToPoint, type Mat34, type Vec3 } from '../../src/geometry/transform';

// spec: solstice-format.md#pivots — [ANIM] sanim_node.c pivot_solve_*.

const X: PivotInput = { kind: 'x_pivot', refPoint: [0, 0, 0], spacing: 0 };
const ZX: PivotInput = { kind: 'zx_pivot', refPoint: [0, 0, 0], spacing: 0 };

const norm = (v: readonly number[]): Vec3 => {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return [v[0]! / l, v[1]! / l, v[2]! / l];
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** `m·v` for a direction. */
const rotate = (m: Mat34, v: Vec3): Vec3 => [
  m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
  m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
  m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
];
/** Specular reflection of `d` on a surface of unit normal `n`. */
const reflect = (d: Vec3, n: Vec3): Vec3 => {
  const k = 2 * dot(d, n);
  return [d[0] - k * n[0], d[1] - k * n[1], d[2] - k * n[2]];
};
const close = (a: readonly number[], b: readonly number[], digits = 9) =>
  a.forEach((v, i) => expect(v, `component ${i}`).toBeCloseTo(b[i]!, digits));

function solved(input: PivotInput, inDir: Vec3, target: Parameters<typeof solvePivot>[2]) {
  const r = solvePivot(input, inDir, target);
  if (!r.ok) throw new Error(r.failure);
  return pivotMatrix(r.angles, input.spacing);
}

describe('pivotMatrix ([ANIM] get_ZXpivot_transform)', () => {
  it('is Rz(angleZ)·[Rx(angleX) | (0, spacing, 0)]', () => {
    const m = pivotMatrix({ angleX: Math.PI / 2, angleZ: Math.PI / 2 }, 2);
    // Rx(90°) sends +Y to +Z, +Z to −Y; Rz(90°) sends +X to +Y, +Y to −X.
    close(rotate(m, [1, 0, 0]), [0, 1, 0]);
    close(rotate(m, [0, 1, 0]), [0, 0, 1]);
    close(rotate(m, [0, 0, 1]), [1, 0, 0]);
    // The spacing along +Y, turned by Rz only.
    close(applyToPoint(m, [0, 0, 0]), [-2, 0, 0]);
  });
});

describe('x_pivot (rotation about +X, normal +Z)', () => {
  const sun = norm([0, -1, -1]);

  it('faces the sun: the normal is −sunlight in the YZ plane', () => {
    const m = solved(X, sun, { type: 'sun' });
    close(rotate(m, [0, 0, 1]), [0, -sun[1], -sun[2]]);
    close(rotate(m, [1, 0, 0]), [1, 0, 0]);
  });

  it('reflects the sunlight along a target direction', () => {
    const out = norm([0, 2, 1]);
    const m = solved(X, sun, { type: 'direction', direction: [0, 4, 2] });
    close(reflect(sun, rotate(m, [0, 0, 1])), out);
  });

  it('reflects towards a target point from ref_point, iterating', () => {
    const input: PivotInput = { ...X, refPoint: [0, 0, 1] };
    const target: Vec3 = [0, 30, 10];
    const m = solved(input, sun, { type: 'point', point: target });
    const at = applyToPoint(m, input.refPoint);
    const towards = norm([target[0] - at[0], target[1] - at[1], target[2] - at[2]]);
    close(reflect(sun, rotate(m, [0, 0, 1])), towards, 6);
  });

  it('fails when the sunlight is nearly along X (MIN_2D_PROJ = 0.05)', () => {
    expect(solvePivot(X, norm([1, 0, -0.04]), { type: 'sun' })).toEqual({
      ok: false,
      failure: 'sun-along-axis',
    });
    expect(solvePivot(X, norm([1, 0, -0.06]), { type: 'sun' }).ok).toBe(true);
  });

  it('fails on a direction along X, a target inside, or grazing rays', () => {
    expect(solvePivot(X, sun, { type: 'direction', direction: [1, 0, 0] })).toMatchObject({
      failure: 'target-along-axis',
    });
    const inside: PivotInput = { ...X, refPoint: [0, 0, 5] };
    expect(solvePivot(inside, sun, { type: 'point', point: [0, 3, 0] })).toMatchObject({
      failure: 'target-inside',
    });
    expect(solvePivot(X, sun, { type: 'direction', direction: sun })).toMatchObject({
      failure: 'tangent',
    });
  });
});

describe('zx_pivot (rotation about +Z then +X, normal +Y)', () => {
  const sun = norm([-1, -2, -3]);

  it('faces the sun', () => {
    const m = solved(ZX, sun, { type: 'sun' });
    close(rotate(m, [0, 1, 0]), [-sun[0], -sun[1], -sun[2]]);
    // X stays horizontal: the first rotation is about Z.
    expect(rotate(m, [1, 0, 0])[2]).toBeCloseTo(0, 12);
  });

  it('faces straight up or down at the poles of asin', () => {
    close(rotate(solved(ZX, [0, 0, -1], { type: 'sun' }), [0, 1, 0]), [0, 0, 1]);
  });

  it('reflects the sunlight along a target direction', () => {
    const out = norm([3, -1, 2]);
    const m = solved(ZX, sun, { type: 'direction', direction: out });
    close(reflect(sun, rotate(m, [0, 1, 0])), out);
  });

  it('reflects towards a target point in one step when ref_point is the centre', () => {
    const target: Vec3 = [10, 50, 40];
    const m = solved(ZX, sun, { type: 'point', point: target });
    close(reflect(sun, rotate(m, [0, 1, 0])), norm(target));
  });

  it('accounts for spacing and ref_point, iterating', () => {
    const input: PivotInput = { kind: 'zx_pivot', refPoint: [0.2, 0.1, 0.3], spacing: 0.5 };
    const target: Vec3 = [10, 50, 40];
    const m = solved(input, sun, { type: 'point', point: target });
    const at = applyToPoint(m, input.refPoint);
    const towards = norm([target[0] - at[0], target[1] - at[1], target[2] - at[2]]);
    close(reflect(sun, rotate(m, [0, 1, 0])), towards, 5);
  });

  it('fails on a target no farther than ref_point, or grazing rays', () => {
    const input: PivotInput = { ...ZX, refPoint: [0, 0, 2], spacing: 1 };
    expect(solvePivot(input, sun, { type: 'point', point: [0, 1, 1] })).toMatchObject({
      failure: 'target-inside',
    });
    expect(solvePivot(ZX, sun, { type: 'direction', direction: sun })).toMatchObject({
      failure: 'tangent',
    });
  });
});
