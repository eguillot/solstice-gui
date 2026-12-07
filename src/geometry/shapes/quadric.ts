/**
 * Clipped quadrics: plane, parabol, parabolic-cylinder, hyperbol. The 2D
 * sheet over the AND bounds is clipped, then every vertex is lifted onto
 * `z = f(x, y)`. Port of `ssol_punched_surface_setup` [SSOL].
 * spec: solstice-format.md#quadrics-common-rules
 */
import { andBounds, type Bounds2, type Polyclip } from '../clip/polyclip';
import { clipSheet, triangulatedPlane } from '../clip/sheet';
import type { Mesh } from '../mesh';

export type QuadricSurface =
  | { kind: 'plane' }
  | { kind: 'parabol'; focal: number }
  | { kind: 'parabolic-cylinder'; focal: number }
  | { kind: 'hyperbol'; real: number; image: number };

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
  }
}

/**
 * Number of grid slices when `slices` is unset: plane 1, otherwise
 * `min(50, floor(3 + 6·sqrt(zmax)))` with `zmax` the larger height at the
 * two corners of the bounds. Port of `priv_quadric_data_compute_slices_count`.
 * spec: solstice-format.md#quadrics-common-rules
 */
export function autoSlices(surface: QuadricSurface, bounds: Bounds2): number {
  if (surface.kind === 'plane') return 1;
  const z = quadricZ(surface);
  const zmax = Math.max(z(...bounds.lower), z(...bounds.upper));
  return Math.min(50, Math.floor(3 + Math.sqrt(zmax) * 6));
}

/**
 * Mesh of a clipped quadric in its local frame, front side (+Z) clockwise.
 * Throws when the AND bounds are empty ("infinite or null punched surface");
 * the schema reports that case beforehand.
 */
export function meshQuadric(p: QuadricParams): Mesh {
  const bounds = andBounds(p.clips);
  if (!bounds) throw new Error('infinite or null punched surface');
  const slices = p.slices ?? autoSlices(p.surface, bounds);
  const sheet = clipSheet(triangulatedPlane(bounds, slices), p.clips);
  const z = quadricZ(p.surface);
  const n = sheet.coords.length / 2;
  const positions = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = sheet.coords[2 * i] ?? 0;
    const y = sheet.coords[2 * i + 1] ?? 0;
    positions.set([x, y, z(x, y)], 3 * i);
  }
  return { positions, indices: sheet.indices };
}
