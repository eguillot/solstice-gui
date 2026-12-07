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
