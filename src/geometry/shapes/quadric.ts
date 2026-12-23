/**
 * Clipped quadrics: plane, parabol, parabolic-cylinder, hyperbol, hemisphere.
 * The 2D sheet (grid over the AND bounds, or a disc for the hemisphere) is
 * clipped, then every vertex is lifted onto `z = f(x, y)`. Port of `ssol_punched_surface_setup` [SSOL].
 * spec: solstice-format.md#quadrics-common-rules
 */
import {
  andBounds,
  andRadius,
  isSelfIntersecting,
  type Bounds2,
  type Polyclip,
} from '../clip/polyclip';
import { clipSheet, triangulatedDisk, triangulatedPlane, type Sheet } from '../clip/sheet';
import { solverD10 } from '../clip/solverGrid';
import type { Mesh } from '../mesh';

export type QuadricSurface =
  | { kind: 'plane' }
  | { kind: 'parabol'; focal: number }
  | { kind: 'parabolic-cylinder'; focal: number }
  | { kind: 'hyperbol'; real: number; image: number }
  | { kind: 'hemisphere'; radius: number };

export interface QuadricParams {
  surface: QuadricSurface;
  clips: readonly Polyclip[];
  /** Undefined = automatic, as in the solver. */
  slices?: number;
}

/** Height of the surface at (x, y), in the quadric frame. */
export function quadricZ(surface: QuadricSurface): (x: number, y: number) => number {
  switch (surface.kind) {
    case 'plane':
      // spec: solstice-format.md#plane
      return () => 0;
    case 'parabol': {
      // spec: solstice-format.md#parabol — z = (x² + y²) / 4f
      const k = 1 / (4 * surface.focal);
      return (x, y) => (x * x + y * y) * k;
    }
    case 'parabolic-cylinder': {
      // spec: solstice-format.md#parabolic-cylinder — z = y² / 4f
      const k = 1 / (4 * surface.focal);
      return (_x, y) => y * y * k;
    }
    case 'hyperbol': {
      // spec: solstice-format.md#hyperbol — lower sheet through the origin;
      // z = |b|·(sqrt(1 + r²/a²) − 1), as `hyperbol_z` in [SSOL].
      const g = surface.real + surface.image;
      const f = surface.real / g;
      const a2 = g * g * (f - f * f);
      const absB = g * Math.abs(f - 0.5);
      return (x, y) => absB * (Math.sqrt(1 + (x * x + y * y) / a2) - 1);
    }
    case 'hemisphere': {
      // spec: solstice-format.md#hemisphere — bowl x² + y² + (z − R)² = R²,
      // z = R − sqrt(R² − r²), R at and beyond the rim (`hemisphere_z`).
      const r2max = surface.radius * surface.radius;
      return (x, y) => {
        const z2 = r2max - (x * x + y * y);
        return z2 > 0 ? surface.radius - Math.sqrt(z2) : surface.radius;
      };
    }
  }
}

/**
 * Number of grid slices when `slices` is unset: plane 1, otherwise
 * `min(50, floor(3 + 6·sqrt(zmax)))` with `zmax` the larger height at the
 * two corners of the bounds. Port of `priv_quadric_data_compute_slices_count`.
 * Deliberately like the solver: only the `lower` and `upper` corners are
 * sampled, not the true maximum over the bounds (e.g. `[0, 2] × [−2, 0]`
 * peaks at `(2, −2)`). Do not "fix" it.
 * spec: solstice-format.md#quadrics-common-rules
 */
export function autoSlices(
  surface: Exclude<QuadricSurface, { kind: 'hemisphere' }>,
  bounds: Bounds2,
): number {
  if (surface.kind === 'plane') return 1;
  const z = quadricZ(surface);
  const zmax = Math.max(z(...bounds.lower), z(...bounds.upper));
  return Math.min(50, Math.floor(3 + Math.sqrt(zmax) * 6));
}

/** Cells of the solver's grid over `bounds` for `slices` (see `triangulatedPlane`). */
export function gridCells(bounds: Bounds2, slices: number): number {
  const w = bounds.upper[0] - bounds.lower[0];
  const h = bounds.upper[1] - bounds.lower[1];
  const delta = Math.min(w, h) / slices;
  return Math.ceil(w / delta) * Math.ceil(h / delta);
}

/**
 * Largest slice count ≤ `slices` whose grid has at most `maxCells` cells
 * (at least 1). Elongated bounds multiply the cells: a 100 × 1 trough at
 * 256 slices has 6.5 M cells.
 */
export function capSlices(bounds: Bounds2, slices: number, maxCells: number): number {
  if (gridCells(bounds, slices) <= maxCells) return slices;
  const w = bounds.upper[0] - bounds.lower[0];
  const h = bounds.upper[1] - bounds.lower[1];
  let s = Math.max(
    1,
    Math.min(slices, Math.floor(Math.sqrt((maxCells * Math.min(w, h)) / Math.max(w, h)))),
  );
  while (s > 1 && gridCells(bounds, s) > maxCells) s--;
  return s;
}

/**
 * Largest disc slice count ≤ `slices` with `n² ≤ maxCells`, but never below
 * 4, the schema minimum (so `n² > maxCells` when `maxCells < 16`): the disc
 * counterpart of `capSlices`.
 */
export function capDiscSlices(slices: number, maxCells: number): number {
  if (slices * slices <= maxCells) return slices;
  return Math.max(4, Math.floor(Math.sqrt(maxCells)));
}

export interface QuadricMesh {
  mesh: Mesh;
  /** Slices the solver would use (`slices` or automatic). */
  slices: number;
  /** Slices actually used, after the `maxCells` cap. */
  drawnSlices: number;
  /**
   * Polyclips leaving a hole Solstice does not cut (D10), on the solver's
   * grid: from the drawn sheet (`clipSheet`) when it is the solver's, from the
   * solver triangles concerned (`solverD10`) when the display cap made it coarser.
   */
  uncut: readonly number[];
  /** Polyclips whose D10 status cannot be established under the display cap. */
  unchecked: readonly number[];
}

/**
 * Hemisphere disc radius `min(radius, max |AND vertex|)` and default slices
 * `floor(5.5 + 11·r/radius)`. Port of `ssol_punched_surface_setup` /
 * `hemisphere_compute_slices_count`. spec: solstice-format.md#quadrics-common-rules
 */
export function hemisphereDisc(radius: number, clips: readonly Polyclip[]) {
  const r = Math.min(andRadius(clips), radius);
  return { r, slices: Math.floor(5.5 + (11 * r) / radius) };
}

/**
 * Mesh of a clipped quadric in its local frame, front side (+Z) clockwise.
 * `maxCells` caps the sheet for display (the solver has no such cap): grid
 * cells for the plane, `n²` for an `n`-slice disc (about `2n²` triangles,
 * like a grid of `n²` cells).
 * Throws when the AND bounds are empty ("infinite or null punched surface",
 * not for the hemisphere) or too thin, or when the hemisphere disc has a null
 * radius; the schema reports those cases beforehand.
 */
export function meshQuadric(p: QuadricParams, maxCells = Infinity): QuadricMesh {
  let sheet: Sheet;
  let slices: number;
  let drawnSlices: number;
  let solver: { uncut: number[]; unchecked: number[] } | undefined;
  if (p.surface.kind === 'hemisphere') {
    const disc = hemisphereDisc(p.surface.radius, p.clips);
    if (!(disc.r > 0)) throw new Error('null hemisphere disc radius');
    slices = p.slices ?? disc.slices;
    drawnSlices = capDiscSlices(slices, maxCells);
    sheet = triangulatedDisk(disc.r, drawnSlices);
    if (drawnSlices < slices) {
      // No check on the solver's disc: every contour that can leave a hole is
      // unchecked, i.e. SUB, and AND crossing itself (even-odd rule).
      const holed = p.clips.flatMap((c, i) =>
        c.operation === 'SUB' || isSelfIntersecting(c.contour) ? [i] : [],
      );
      solver = { uncut: [], unchecked: holed };
    }
  } else {
    const bounds = andBounds(p.clips);
    if (!bounds) throw new Error('infinite or null punched surface');
    slices = p.slices ?? autoSlices(p.surface, bounds);
    drawnSlices = capSlices(bounds, slices, maxCells);
    sheet = triangulatedPlane(bounds, drawnSlices);
    if (drawnSlices < slices) solver = solverD10(bounds, slices, p.clips);
  }
  // No polyclip, no clipping (hemisphere only): keep the exact disc.
  const clipped = p.clips.length > 0 ? clipSheet(sheet, p.clips) : { ...sheet, uncut: [] };
  const z = quadricZ(p.surface);
  const n = clipped.coords.length / 2;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = clipped.coords[2 * i] ?? 0;
    const y = clipped.coords[2 * i + 1] ?? 0;
    positions.set([x, y, z(x, y)], 3 * i);
  }
  return {
    mesh: { positions, indices: clipped.indices },
    slices,
    drawnSlices,
    uncut: solver ? solver.uncut : clipped.uncut,
    unchecked: solver ? solver.unchecked : [],
  };
}
