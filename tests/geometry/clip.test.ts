import { describe, expect, it } from 'vitest';
import {
  andBounds,
  andRadius,
  circleContour,
  isSelfIntersecting,
  signedArea,
  type Polyclip,
  type Vec2,
} from '../../src/geometry/clip/polyclip';
import {
  clipSheet,
  sheetArea,
  triangulatedPlane,
  type ClippedSheet,
  type Sheet,
} from '../../src/geometry/clip/sheet';

// spec: solstice-format.md#clip — ports of solstice_object.c / ssol_shape.c / scpr_mesh.c

const square = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const AND = (contour: Vec2[]): Polyclip => ({ operation: 'AND', contour });
const SUB = (contour: Vec2[]): Polyclip => ({ operation: 'SUB', contour });

/** Grid sheet over the AND bounds, then clipped: the pipeline Solstice runs. */
function carve(clips: Polyclip[], nslices = 8): ClippedSheet {
  const b = andBounds(clips);
  if (!b) throw new Error('degenerate');
  return clipSheet(triangulatedPlane(b, nslices), clips);
}

function signedTriangleAreas(s: Sheet): number[] {
  const out: number[] = [];
  for (let t = 0; t < s.indices.length; t += 3) {
    const [i, j, k] = [s.indices[t]!, s.indices[t + 1]!, s.indices[t + 2]!];
    const [ax, ay, bx, by, cx, cy] = [
      s.coords[2 * i]!,
      s.coords[2 * i + 1]!,
      s.coords[2 * j]!,
      s.coords[2 * j + 1]!,
      s.coords[2 * k]!,
      s.coords[2 * k + 1]!,
    ];
    out.push(((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2);
  }
  return out;
}

describe('circleContour', () => {
  it('starts at angle 0 and turns counter-clockwise (get_circular)', () => {
    const c = circleContour(2, [1, -1], 4);
    expect(c).toHaveLength(4);
    expect(c[0]![0]).toBeCloseTo(3);
    expect(c[0]![1]).toBeCloseTo(-1);
    expect(c[1]![0]).toBeCloseTo(1);
    expect(c[1]![1]).toBeCloseTo(1);
    expect(signedArea(c)).toBeGreaterThan(0);
  });
  it('has the area of a regular n-gon', () => {
    const n = 64;
    expect(signedArea(circleContour(1, [0, 0], n))).toBeCloseTo(
      (n / 2) * Math.sin((2 * Math.PI) / n),
      12,
    );
  });
});

describe('isSelfIntersecting', () => {
  it('detects a bow tie, accepts convex and concave simple polygons', () => {
    expect(
      isSelfIntersecting([
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 1],
      ]),
    ).toBe(true);
    expect(isSelfIntersecting(square(0, 0, 1, 1))).toBe(false);
    expect(
      isSelfIntersecting([
        [0, 0],
        [2, 0],
        [2, 2],
        [1, 1],
        [0, 2],
      ]),
    ).toBe(false);
  });
});

describe('andBounds / andRadius', () => {
  it('ignore SUB contours', () => {
    expect(andBounds([AND(square(-1, -2, 3, 4)), SUB(square(-10, -10, 10, 10))])).toEqual({
      lower: [-1, -2],
      upper: [3, 4],
    });
    expect(andRadius([AND(square(-3, 0, 0, 4)), SUB(square(-10, -10, 10, 10))])).toBe(5);
  });
  it('are empty with SUB contours only ("infinite or null punched surface")', () => {
    expect(andBounds([SUB(square(0, 0, 1, 1))])).toBeUndefined();
    expect(andBounds([])).toBeUndefined();
    expect(andRadius([SUB(square(0, 0, 1, 1))])).toBe(Infinity);
    expect(andRadius([])).toBe(Infinity);
  });
  it('are degenerate for a flat contour', () => {
    expect(
      andBounds([
        AND([
          [0, 0],
          [1, 0],
          [2, 0],
        ]),
      ]),
    ).toBeUndefined();
  });
});

describe('triangulatedPlane (build_triangulated_plane)', () => {
  it('uses square cells of side min(size)/nslices, clamped to the upper bound', () => {
    const s = triangulatedPlane({ lower: [0, 0], upper: [2, 1] }, 4);
    // delta = 0.25 → 8 × 4 cells, 9 × 5 vertices, 2 triangles per cell.
    expect(s.coords.length / 2).toBe(45);
    expect(s.indices.length / 3).toBe(64);
    expect(sheetArea(s)).toBeCloseTo(2, 12);
    expect(Math.max(...s.coords)).toBe(2);
  });
  it('clamps a partial last column', () => {
    const s = triangulatedPlane({ lower: [0, 0], upper: [1.1, 1] }, 2);
    // delta = 0.5 → ceil(2.2) = 3 columns, last one 0.1 wide.
    expect(s.indices.length / 3).toBe(3 * 2 * 2);
    expect(sheetArea(s)).toBeCloseTo(1.1, 12);
  });
  it('emits clockwise triangles seen from +Z (front side = +Z)', () => {
    const s = triangulatedPlane({ lower: [0, 0], upper: [1, 1] }, 3);
    expect(signedTriangleAreas(s).every((a) => a < 0)).toBe(true);
  });
  it('rejects degenerate bounds', () => {
    expect(() => triangulatedPlane({ lower: [0, 0], upper: [1, 1e-9] }, 1)).toThrow();
  });
});

describe('clipSheet', () => {
  it('AND with a circle keeps the inscribed polygon', () => {
    const contour = circleContour(1, [0, 0], 64);
    const s = carve([AND(contour)]);
    expect(sheetArea(s)).toBeCloseTo(signedArea(contour), 5);
  });
  it('AND then SUB cuts a hole (square minus a centred disc)', () => {
    const disc = circleContour(0.5, [0, 0], 32);
    const s = carve([AND(square(-1, -1, 1, 1)), SUB(disc)]);
    expect(sheetArea(s)).toBeCloseTo(4 - signedArea(disc), 5);
  });
  it('keeps a hole smaller than a grid cell (deliberate divergence from Star-CliPpeR)', () => {
    const hole = square(0.1, 0.1, 0.2, 0.2);
    const s = carve([AND(square(0, 0, 1, 1)), SUB(hole)], 1);
    expect(sheetArea(s)).toBeCloseTo(1 - 0.01, 6);
  });
  it('applies polyclips in declaration order', () => {
    const a = square(0, 0, 2, 2);
    const b = square(1, 1, 3, 3);
    // (A ∩ B): 1; (A − B) then ∩ B: 0
    expect(sheetArea(carve([AND(a), AND(b)]))).toBeCloseTo(1, 6);
    expect(
      sheetArea(clipSheet(triangulatedPlane(andBounds([AND(a)])!, 4), [AND(a), SUB(b), AND(b)])),
    ).toBeCloseTo(0, 6);
  });
  it('does not depend on the contour winding', () => {
    const ccw = square(0, 0, 1, 1);
    const cw = [...ccw].reverse();
    expect(sheetArea(carve([AND(cw)]))).toBeCloseTo(sheetArea(carve([AND(ccw)])), 9);
  });
  it('fills a self-intersecting contour by the even-odd rule', () => {
    // Bow tie: two triangles of area 0.25 each.
    const s = carve(
      [
        AND([
          [0, 0],
          [1, 1],
          [1, 0],
          [0, 1],
        ]),
      ],
      4,
    );
    expect(sheetArea(s)).toBeCloseTo(0.5, 6);
  });
  it('outputs clockwise triangles seen from +Z and shares vertices', () => {
    const s = carve([AND(circleContour(1, [0, 0], 16)), SUB(circleContour(0.3, [0.2, 0], 12))]);
    expect(signedTriangleAreas(s).every((a) => a < 0)).toBe(true);
    const keys = new Set<string>();
    for (let i = 0; i < s.coords.length; i += 2) keys.add(`${s.coords[i]},${s.coords[i + 1]}`);
    expect(keys.size).toBe(s.coords.length / 2);
  });
  it('quantises like Star-CliPpeR (2^-20 grid)', () => {
    const s = carve([AND(square(0, 0, 1 / 3, 1 / 3))], 1);
    for (const v of s.coords) expect(Number.isInteger(v * 2 ** 20)).toBe(true);
  });
});

describe('D10 — holes inside a single grid triangle', () => {
  it('reports a SUB contour lying strictly inside one triangle', () => {
    const s = clipSheet(triangulatedPlane({ lower: [0, 0], upper: [1, 1] }, 1), [
      AND(square(0, 0, 1, 1)),
      SUB(square(0.6, 0.1, 0.7, 0.2)),
    ]);
    expect(s.uncut).toEqual([1]);
  });
  it('does not report a hole that crosses grid edges (cut by Solstice too)', () => {
    const s = clipSheet(triangulatedPlane({ lower: [-1, -1], upper: [1, 1] }, 4), [
      AND(square(-1, -1, 1, 1)),
      SUB(circleContour(0.3, [0, 0], 16)),
    ]);
    expect(s.uncut).toEqual([]);
  });
});

describe('contours on grid vertices and edges', () => {
  it('keeps the exact area when the AND contour is the grid boundary', () => {
    expect(sheetArea(carve([AND(square(0, 0, 2, 2))], 2))).toBeCloseTo(4, 9);
  });
  it('cuts a SUB square sharing grid edges and vertices', () => {
    // Grid of 1×1 cells on [0, 2]²: the hole is exactly one cell.
    const s = carve([AND(square(0, 0, 2, 2)), SUB(square(1, 1, 2, 2))], 2);
    expect(sheetArea(s)).toBeCloseTo(3, 9);
    expect(s.uncut).toEqual([]);
  });
  it('handles a hole touching a triangle edge at one point', () => {
    // Diamond hole whose left vertex lies on the cell edge x = 0.
    const diamond: Vec2[] = [
      [0, 0.5],
      [0.2, 0.3],
      [0.4, 0.5],
      [0.2, 0.7],
    ];
    const s = carve([AND(square(0, 0, 1, 1)), SUB(diamond)], 1);
    expect(sheetArea(s)).toBeCloseTo(1 - 0.08, 6); // float32 rounding of the polygon
    // Clipper still returns the diamond as a hole path (touching the outer at
    // one point), which Star-CliPpeR triangulates on its own: D10 applies.
    expect(s.uncut).toEqual([1]);
  });
});

describe('isSelfIntersecting — degenerate input', () => {
  it('ignores repeated consecutive vertices and a repeated closing vertex', () => {
    expect(
      isSelfIntersecting([
        [0, 0],
        [1, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]),
    ).toBe(false);
    expect(
      isSelfIntersecting([
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0, 0],
      ]),
    ).toBe(false);
  });
  it('still reports a collinear back-and-forth (overlapping edges)', () => {
    expect(
      isSelfIntersecting([
        [0, 0],
        [2, 0],
        [1, 0],
        [1, 1],
      ]),
    ).toBe(true);
  });
});

describe('float rounding of clipped polygons (register_paths)', () => {
  it('rounds the vertices of polygons > 3 vertices through float32', () => {
    const contour = circleContour(1, [1000, 1000], 32);
    const s = carve([AND(contour)], 1);
    let onRim = 0;
    for (let i = 0; i < s.coords.length; i += 2) {
      const [x, y] = [s.coords[i]!, s.coords[i + 1]!];
      if (Math.abs(Math.hypot(x - 1000, y - 1000) - 1) > 1e-3) continue;
      onRim++;
      expect(Math.fround(x)).toBe(x);
      expect(Math.fround(y)).toBe(y);
    }
    expect(onRim).toBeGreaterThan(0);
  });
});
