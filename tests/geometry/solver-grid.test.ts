import { describe, expect, it } from 'vitest';
import { circleContour, type Polyclip, type Vec2 } from '../../src/geometry/clip/polyclip';
import { clipSheet, triangulatedPlane } from '../../src/geometry/clip/sheet';
import { solverD10 } from '../../src/geometry/clip/solverGrid';

// D10 on the solver's grid without meshing it (spec: solstice-format.md D10).

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const AND = (contour: Vec2[]): Polyclip => ({ operation: 'AND', contour });
const SUB = (contour: Vec2[]): Polyclip => ({ operation: 'SUB', contour });
const bounds = { lower: [0, 0], upper: [10, 10] } as const; // 10 slices: unit cells
const hole = (x: number, y: number, r = 0.05) => SUB(circleContour(r, [x, y], 16));

/**
 * Five vertices crossing themselves, whose `AND` leaves a hole by the even-odd
 * rule. In one triangle, Solstice covers it twice: it collects 1.03 times
 * the power of the carved area (checked by a run, `slices: 1`).
 */
const crossed = (x: number, y: number, r: number): Vec2[] =>
  [
    [0.5532, 0.1353],
    [0.7245, 0.1058],
    [0.8353, 0.3688],
    [0.4196, 0.0602],
    [0.6961, 0.1195],
  ].map(([u = 0, v = 0]) => [x + u * r, y + v * r]);

describe('solverD10', () => {
  it('finds a SUB contour strictly inside one triangle, on either side of the diagonal', () => {
    const clips = [AND(rect(0, 0, 10, 10)), hole(3.7, 2.2), hole(3.2, 2.7)];
    expect(solverD10(bounds, 10, clips)).toEqual({ uncut: [1, 2], unchecked: [] });
  });
  it('lets the solver cut contours that cross a cell edge or the diagonal', () => {
    const clips = [AND(rect(0, 0, 10, 10)), hole(4, 2.5), hole(3.5, 2.5, 0.2), hole(3.5, 3.5)];
    expect(solverD10(bounds, 10, clips)).toEqual({ uncut: [], unchecked: [] });
  });
  it('ignores a hole where an earlier AND left no surface', () => {
    const clips = [AND(rect(0, 0, 3, 10)), hole(5.7, 2.2)];
    expect(solverD10(bounds, 10, clips)).toEqual({ uncut: [], unchecked: [] });
  });
  it('reports unchecked when an earlier polyclip re-triangulated that triangle', () => {
    const clips = [AND(rect(0, 0, 10, 10)), SUB(rect(3.5, 2.05, 3.9, 2.1)), hole(3.7, 2.3)];
    // clip[1] is itself inside one untouched triangle; clip[2] shares that triangle with it.
    expect(solverD10(bounds, 10, clips)).toEqual({ uncut: [1], unchecked: [2] });
  });
  it('finds a hole touching its triangle at one point (#12)', () => {
    const unit = { lower: [0, 0], upper: [1, 1] } as const;
    const diamond: Vec2[] = [
      [0, 0.5],
      [0.2, 0.3],
      [0.4, 0.5],
      [0.2, 0.7],
    ];
    const clips = [AND(rect(0, 0, 1, 1)), SUB(diamond)];
    expect(clipSheet(triangulatedPlane(unit, 1), clips).uncut).toEqual([1]);
    expect(solverD10(unit, 1, clips)).toEqual({ uncut: [1], unchecked: [] });
    // Sharing a side with the triangle: cut from its outline, no hole.
    const sided = [AND(rect(0, 0, 1, 1)), SUB(rect(0, 0.6, 0.2, 0.7))];
    expect(clipSheet(triangulatedPlane(unit, 1), sided).uncut).toEqual([]);
    expect(solverD10(unit, 1, sided)).toEqual({ uncut: [], unchecked: [] });
  });
  it('finds the even-odd holes of a contour crossing itself, AND included (#13)', () => {
    const unit = { lower: [0, 0], upper: [1, 1] } as const;
    const inOne = [AND(rect(0, 0, 1, 1)), AND(crossed(0, 0, 1))];
    expect(clipSheet(triangulatedPlane(unit, 1), inOne).uncut).toEqual([1]);
    expect(solverD10(unit, 1, inOne)).toEqual({ uncut: [1], unchecked: [] });
    // Over several cells, only the small hole in one triangle.
    const wide = [AND(crossed(0, 0, 10))];
    const meshed = clipSheet(triangulatedPlane(bounds, 10), wide).uncut;
    expect(solverD10(bounds, 10, wide)).toEqual({ uncut: meshed, unchecked: [] });
  });
  it('bounds the work on many crossings, not on many vertices', () => {
    const many = SUB(circleContour(0.05, [3.7, 2.2], 50_000));
    expect(solverD10(bounds, 10, [many])).toEqual({ uncut: [0], unchecked: [] });
    // A star polygon of 101 vertices: about 5,000 crossings.
    const circle = circleContour(4, [5, 5], 101);
    const star = circle.map((_, i): Vec2 => circle[(i * 50) % 101] ?? [0, 0]);
    expect(solverD10(bounds, 1000, [SUB(star)]).unchecked).toEqual([0]);
  });
  it('agrees with the meshed solver grid on random contours', () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const found = { AND: 0, SUB: 0, unchecked: 0 };
    for (let k = 0; k < 400; k++) {
      // A third on a lattice, so that contours touch cells, diagonals and themselves.
      const step = k % 3 === 0 ? 0.25 : 1e-3;
      const at = (from: number, size: number) => Math.round((from + random() * size) / step) * step;
      const contour = () => {
        const [x, y, size] = [random() * 3, random() * 3, 0.2 + random()];
        const n = 3 + Math.floor(random() * 9);
        return Array.from({ length: n }, (): Vec2 => [at(x, size), at(y, size)]);
      };
      const grid = { lower: [0, 0], upper: [4, 4] } as const;
      // Random contours crossing themselves rarely leave a hole with AND: this one does.
      const one =
        random() < 0.5
          ? [SUB(contour())]
          : [AND(k % 2 ? contour() : crossed(at(0, 3), at(0, 3), 1 + random()))];
      const meshed = clipSheet(triangulatedPlane(grid, 2), one).uncut;
      expect(solverD10(grid, 2, one)).toEqual({ uncut: meshed, unchecked: [] });
      if (meshed.length) found[one[0]?.operation ?? 'AND']++;
      // After others: exact, or said to be unknown.
      const several = [SUB(contour()), SUB(contour()), ...one];
      const all = clipSheet(triangulatedPlane(grid, 2), several).uncut;
      const { uncut, unchecked } = solverD10(grid, 2, several);
      expect(all).toEqual(expect.arrayContaining(uncut));
      expect([...uncut, ...unchecked]).toEqual(expect.arrayContaining([...all]));
      found.unchecked += unchecked.length;
    }
    expect(Math.min(found.AND, found.SUB, found.unchecked)).toBeGreaterThan(10);
  });
  it('agrees with clipping the solver grid itself', () => {
    const clips = [
      AND(circleContour(4.5, [5, 5], 64)),
      hole(3.7, 2.2),
      hole(5.5, 5),
      hole(6.2, 6.8, 0.1),
      hole(2.5, 2.5),
    ];
    const meshed = clipSheet(triangulatedPlane({ lower: [0.5, 0.5], upper: [9.5, 9.5] }, 9), clips);
    const analytic = solverD10({ lower: [0.5, 0.5], upper: [9.5, 9.5] }, 9, clips);
    expect([...analytic.uncut, ...analytic.unchecked].sort()).toEqual([...meshed.uncut].sort());
  });
});
