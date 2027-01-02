import { describe, expect, it } from 'vitest';
import {
  anglesXYZ,
  applyToPoint,
  fromTransform,
  IDENTITY,
  multiply,
  rotationXYZ,
  toMatrix4Array,
  type Vec3,
} from '../../src/geometry/transform';

const close = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 12));

/** Matrices printed in solstice-input(5), row-major, multiplied by hand. */
function manPageR(rx: number, ry: number, rz: number): number[][] {
  const d = Math.PI / 180;
  const [cX, sX, cY, sY, cZ, sZ] = [
    Math.cos(rx * d),
    Math.sin(rx * d),
    Math.cos(ry * d),
    Math.sin(ry * d),
    Math.cos(rz * d),
    Math.sin(rz * d),
  ];
  const Rx = [
    [1, 0, 0],
    [0, cX, -sX],
    [0, sX, cX],
  ];
  const Ry = [
    [cY, 0, sY],
    [0, 1, 0],
    [-sY, 0, cY],
  ];
  const Rz = [
    [cZ, -sZ, 0],
    [sZ, cZ, 0],
    [0, 0, 1],
  ];
  const mul = (a: number[][], b: number[][]) =>
    a.map((row) => [0, 1, 2].map((j) => row.reduce((s, v, k) => s + v * b[k]![j]!, 0)));
  return mul(mul(Rx, Ry), Rz);
}

// spec: solstice-format.md#transform
describe('Solstice transform', () => {
  it('rotation equals Rx·Ry·Rz with the man page matrices', () => {
    const angles: Vec3 = [17, -33, 71];
    const m = rotationXYZ(...angles);
    const r = manPageR(...angles);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) expect(m[col * 3 + row]).toBeCloseTo(r[row]![col]!, 12);
    }
  });

  it('applies the rotation about the local origin, then the translation (Q1, code convention)', () => {
    const m = fromTransform([10, 0, 0], [0, 0, 90]);
    close(applyToPoint(m, [0, 0, 0]), [10, 0, 0]); // man page formula would give (0, 10, 0)
    close(applyToPoint(m, [1, 0, 0]), [10, 1, 0]);
  });

  it('matches a Solstice dump: rotation, then translation (Q1, resolved)', () => {
    // tower.receiver of solstice-web's heliostat-field.yaml, dumped by
    // Solstice in its web/tests/fixtures/geometry.obj: a plane clipped to
    // [-3, 3] × [-2, 2], under `translation: [0, 0, 42], rotation: [90, 0, 0]`.
    const m = fromTransform([0, 0, 42], [90, 0, 0]);
    close(applyToPoint(m, [3, -2, 0]), [3, 0, 40]); // `v 3 -1.22465e-16 40`
    close(applyToPoint(m, [-3, 2, 0]), [-3, 0, 44]); // `v -3 1.22465e-16 44`
    // The man page's Rx·Ry·Rz·(T + p) would put it at y = -42.
  });

  it('applies Rz first, then Ry, then Rx', () => {
    // (1,0,0) --Rz 90--> (0,1,0) --Ry 0--> --Rx 90--> (0,0,1)
    close(applyToPoint(rotationXYZ(90, 0, 90), [1, 0, 0]), [0, 0, 1]);
  });

  it('defaults missing translation and rotation to zero', () => {
    expect(fromTransform()).toEqual(IDENTITY.map((v) => v + 0));
  });

  it('composes parent·child (child applied first)', () => {
    const parent = fromTransform([0, 0, 5], [0, 0, 90]);
    const child = fromTransform([1, 0, 0]);
    close(applyToPoint(multiply(parent, child), [0, 0, 0]), [0, 1, 5]);
    close(
      applyToPoint(multiply(parent, child), [2, 3, 4]),
      applyToPoint(parent, applyToPoint(child, [2, 3, 4])),
    );
  });

  it('exports a three.js column-major 4x4', () => {
    expect(toMatrix4Array(fromTransform([1, 2, 3]))).toEqual([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1,
    ]);
  });
});

describe('anglesXYZ', () => {
  it.each([
    [0, 0, 0],
    [30, 40, 50],
    [-170, -80, 179],
    [0, 90, 35],
    [20, -90, 35],
    [90, 0, 0],
  ])('gives the rotation %s, %s, %s back', (x, y, z) => {
    const m = rotationXYZ(x, y, z);
    const back = rotationXYZ(...anglesXYZ(m));
    m.forEach((v, i) => expect(back[i]).toBeCloseTo(v, 10));
  });
});
