import { describe, expect, it } from 'vitest';
import { circleContour, signedArea, type Polyclip } from '../../src/geometry/clip/polyclip';
import { sheetArea, triangulatedDisk } from '../../src/geometry/clip/sheet';
import { boundingBox } from '../../src/geometry/mesh';
import {
  autoSlices,
  capDiscSlices,
  capSlices,
  gridCells,
  hemisphereDisc,
  meshQuadric,
  quadricZ,
  type QuadricSurface,
} from '../../src/geometry/shapes/quadric';
import { ccwNormal, triangles, vertex } from './helpers';

const square = (h: number): Polyclip => ({
  operation: 'AND',
  contour: [
    [-h, -h],
    [h, -h],
    [h, h],
    [-h, h],
  ],
});

function allVertices(surface: QuadricSurface, clips: Polyclip[], slices?: number) {
  const mesh = meshQuadric(
    slices === undefined ? { surface, clips } : { surface, clips, slices },
  ).mesh;
  return {
    mesh,
    verts: Array.from({ length: mesh.positions.length / 3 }, (_, i) => vertex(mesh, i)),
  };
}

describe('plane (spec: solstice-format.md#plane)', () => {
  it('lies in z = 0 and covers the clipped area', () => {
    const disc = circleContour(1, [0, 0], 64);
    const { mesh, verts } = allVertices(
      { kind: 'plane' },
      [{ operation: 'AND', contour: disc }],
      1,
    );
    expect(verts.every((v) => v[2] === 0)).toBe(true);
    const xy = {
      coords: Float64Array.from(verts.flatMap(([x, y]) => [x, y])),
      indices: mesh.indices,
    };
    expect(sheetArea(xy)).toBeCloseTo(signedArea(disc), 5);
  });
  it('uses 1 slice when unset (two triangles for a square)', () => {
    expect(
      meshQuadric({ surface: { kind: 'plane' }, clips: [square(1)] }).mesh.indices.length / 3,
    ).toBe(2);
  });
});

describe('parabol (spec: solstice-format.md#parabol)', () => {
  const surface: QuadricSurface = { kind: 'parabol', focal: 2 };
  it('puts every vertex on z = (x² + y²) / 4f, vertex at the origin', () => {
    const { verts } = allVertices(surface, [square(1)], 8);
    for (const [x, y, z] of verts) expect(z).toBeCloseTo((x * x + y * y) / 8, 6);
    expect(quadricZ(surface)(0, 0)).toBe(0);
  });
  it('has the sag r²/4f at the rim', () => {
    const { mesh } = allVertices(
      surface,
      [{ operation: 'AND', contour: circleContour(2, [0, 0], 32) }],
      8,
    );
    expect(boundingBox(mesh)[1][2]).toBeCloseTo(4 / 8, 6);
  });
});

describe('parabolic-cylinder (spec: solstice-format.md#parabolic-cylinder)', () => {
  it('is z = y² / 4f, constant along X', () => {
    const { verts } = allVertices({ kind: 'parabolic-cylinder', focal: 0.5 }, [square(1)], 6);
    for (const [, y, z] of verts) expect(z).toBeCloseTo((y * y) / 2, 6);
  });
});

describe('hyperbol (spec: solstice-format.md#hyperbol)', () => {
  it('satisfies the [MAN5] equation, minimum at the origin', () => {
    const real = 3;
    const image = 1;
    const g = real + image;
    const f = real / g;
    const a2 = g * g * (f - f * f);
    const b = g * (f - 0.5);
    const z0 = Math.abs(b) + g / 2;
    const { verts } = allVertices({ kind: 'hyperbol', real, image }, [square(2)], 8);
    for (const [x, y, z] of verts) {
      expect((x * x + y * y) / a2 - (z + z0 - g / 2) ** 2 / (b * b) + 1).toBeCloseTo(0, 5);
      expect(z).toBeGreaterThanOrEqual(0);
    }
    expect(quadricZ({ kind: 'hyperbol', real, image })(0, 0)).toBe(0);
  });
});

describe('front side (spec: solstice-format.md#quadrics-common-rules)', () => {
  it('faces +Z: triangles are clockwise seen from above', () => {
    const { mesh } = allVertices({ kind: 'parabol', focal: 1 }, [
      square(1),
      { operation: 'SUB', contour: circleContour(0.3, [0, 0], 12) },
    ]);
    // ccwNormal follows OpenGL; Solstice front is the opposite side.
    expect(triangles(mesh).every((t) => ccwNormal(t)[2] < 0)).toBe(true);
  });
});

describe('automatic slices (Q9: priv_quadric_data_compute_slices_count)', () => {
  it('is min(50, floor(3 + 6·sqrt(zmax))) over the bounds corners', () => {
    const b = { lower: [-1, -1], upper: [1, 1] } as const;
    // z(±1, ±1) = 2 / (4·0.25) = 2 → floor(3 + 6·√2) = 11
    expect(autoSlices({ kind: 'parabol', focal: 0.25 }, b)).toBe(11);
    // parabolic cylinder: z = 1 / 1 = 1 → 9
    expect(autoSlices({ kind: 'parabolic-cylinder', focal: 0.25 }, b)).toBe(9);
    expect(autoSlices({ kind: 'parabol', focal: 0.001 }, b)).toBe(50);
    expect(autoSlices({ kind: 'plane' }, b)).toBe(1);
  });
  it('uses the larger of z(lower) and z(upper), not the farthest corner', () => {
    // Bounds [0, 1] × [-3, 0]: z(lower) = z(0, -3) = 9/4, z(upper) = z(1, 0) = 1/4.
    expect(autoSlices({ kind: 'parabol', focal: 1 }, { lower: [0, -3], upper: [1, 0] })).toBe(
      Math.floor(3 + 6 * 1.5),
    );
  });
  it('is applied when slices is unset', () => {
    const auto = meshQuadric({
      surface: { kind: 'parabol', focal: 0.25 },
      clips: [square(1)],
    }).mesh;
    expect(auto.indices.length / 3).toBe(11 * 11 * 2);
  });
});

describe('errors', () => {
  it('rejects a clip list without AND contour ("infinite or null punched surface")', () => {
    expect(() =>
      meshQuadric({
        surface: { kind: 'plane' },
        clips: [{ operation: 'SUB', contour: circleContour(1, [0, 0], 8) }],
      }),
    ).toThrow('infinite or null punched surface');
  });
});

describe('hemisphere (spec: solstice-format.md#hemisphere)', () => {
  const surface: QuadricSurface = { kind: 'hemisphere', radius: 2 };
  it('projects the Star-3DUT hemisphere: n² ring vertices + pole, 2n(n−1) + n triangles', () => {
    const s = triangulatedDisk(1, 6);
    expect(s.coords.length / 2).toBe(37);
    expect(s.indices.length / 3).toBe(2 * 6 * 5 + 6);
    // Rim ring (φ = 0) at the full radius, θ from −π; pole last.
    expect(Math.hypot(s.coords[0]!, s.coords[1]!)).toBeCloseTo(1, 12);
    expect(s.coords[0]).toBeCloseTo(-1, 12);
    expect([s.coords[72], s.coords[73]]).toEqual([0, 0]);
  });
  it('puts every vertex on the bowl x² + y² + (z − R)² = R², minimum at the origin', () => {
    const { verts } = allVertices(surface, []);
    for (const [x, y, z] of verts) expect(x * x + y * y + (z - 2) ** 2).toBeCloseTo(4, 5);
    expect(quadricZ(surface)(0, 0)).toBe(0);
    expect(quadricZ(surface)(5, 0)).toBe(2); // beyond the rim
  });
  it('defaults to floor(5.5 + 11·r/R) slices, r = min(R, max |AND vertex|)', () => {
    expect(hemisphereDisc(2, [])).toEqual({ r: 2, slices: 16 });
    expect(hemisphereDisc(2, [{ operation: 'AND', contour: circleContour(1, [0, 0], 8) }])).toEqual(
      {
        r: 1,
        slices: 11,
      },
    );
    expect(hemisphereDisc(2, [square(5)]).r).toBe(2);
    expect(hemisphereDisc(2, [{ operation: 'SUB', contour: circleContour(1, [0, 0], 8) }]).r).toBe(
      2,
    );
    expect(meshQuadric({ surface, clips: [] }).mesh.indices.length / 3).toBe(2 * 16 * 15 + 16);
  });
  it('accepts SUB-only clips: the disc minus the hole', () => {
    const hole = circleContour(0.5, [0, 0], 16);
    const { mesh, verts } = allVertices(surface, [{ operation: 'SUB', contour: hole }], 12);
    const xy = {
      coords: Float64Array.from(verts.flatMap(([x, y]) => [x, y])),
      indices: mesh.indices,
    };
    expect(sheetArea(xy)).toBeCloseTo(sheetArea(triangulatedDisk(2, 12)) - signedArea(hole), 5);
  });
  it('faces +Z (inside of the bowl), with or without clips', () => {
    for (const clips of [[], [square(1)]]) {
      const { mesh } = allVertices(surface, clips, 8);
      expect(triangles(mesh).every((t) => ccwNormal(t)[2] < 0)).toBe(true);
    }
  });
  it('caps the disc at n² ≤ maxCells, at least 4 slices', () => {
    expect(capDiscSlices(16, 100_000)).toBe(16);
    expect(capDiscSlices(4096, 100_000)).toBe(316);
    expect(capDiscSlices(100, 1)).toBe(4);
    const r = meshQuadric({ surface, clips: [], slices: 400 }, 10_000);
    expect([r.slices, r.drawnSlices]).toEqual([400, 100]);
    expect(r.mesh.indices.length / 3).toBe(2 * 100 * 99 + 100);
  });
  it('throws on a null disc radius (AND contours at the origin)', () => {
    const point: Polyclip = {
      operation: 'AND',
      contour: [
        [0, 0],
        [0, 0],
        [0, 0],
      ],
    };
    expect(() => meshQuadric({ surface, clips: [point] })).toThrow('null hemisphere disc radius');
  });
});

describe('display cap on grid cells', () => {
  const trough = { lower: [-50, -0.5], upper: [50, 0.5] } as const; // 100 × 1
  it('counts the cells of the solver grid', () => {
    expect(gridCells(trough, 3)).toBe(300 * 3);
    expect(gridCells(trough, 256)).toBe(25600 * 256);
  });
  it('lowers slices until the grid fits, keeping requests that already fit', () => {
    const s = capSlices(trough, 256, 100_000);
    expect(gridCells(trough, s)).toBeLessThanOrEqual(100_000);
    expect(gridCells(trough, s + 1)).toBeGreaterThan(100_000);
    expect(capSlices({ lower: [0, 0], upper: [10, 10] }, 256, 100_000)).toBe(256);
    expect(capSlices(trough, 256, 1)).toBe(1);
  });
  it('reports the solver and drawn slice counts', () => {
    const clip: Polyclip = {
      operation: 'AND',
      contour: [
        [-50, -0.5],
        [50, -0.5],
        [50, 0.5],
        [-50, 0.5],
      ],
    };
    const r = meshQuadric(
      { surface: { kind: 'parabolic-cylinder', focal: 1 }, clips: [clip], slices: 256 },
      2_000,
    );
    expect(r.slices).toBe(256);
    expect(r.drawnSlices).toBe(capSlices(trough, 256, 2_000));
    expect(r.mesh.indices.length / 3).toBeLessThanOrEqual(2 * 2_000);
  });
  it('passes the holes Solstice does not cut through (D10)', () => {
    const r = meshQuadric({
      surface: { kind: 'plane' },
      clips: [square(1), { operation: 'SUB', contour: circleContour(0.05, [0.5, -0.5], 8) }],
    });
    expect(r.uncut).toEqual([1]);
  });
  it('leaves the contours that can hole a capped hemisphere disc unchecked (D10)', () => {
    const bow: Polyclip['contour'] = [
      [-1, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
    ];
    const r = meshQuadric(
      {
        surface: { kind: 'hemisphere', radius: 2 },
        clips: [
          square(1),
          { operation: 'AND', contour: bow },
          { operation: 'SUB', contour: circleContour(0.05, [0.5, 0], 8) },
        ],
        slices: 64,
      },
      100,
    );
    expect(r).toMatchObject({ uncut: [], unchecked: [1, 2] });
  });
});
