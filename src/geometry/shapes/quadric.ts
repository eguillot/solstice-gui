/**
 * Clipped quadrics: plane, parabol, parabolic-cylinder, hyperbol, hemisphere.
 * The 2D sheet (grid over the AND bounds, or a disc for the hemisphere) is
 * clipped, then every vertex is lifted onto `z = f(x, y)`. Port of `ssol_punched_surface_setup` [SSOL].
 * spec: solstice-format.md#quadrics-common-rules
 */
import { andBounds, andRadius, type Bounds2, type Polyclip } from '../clip/polyclip';
import { clipSheet, triangulatedDisk, triangulatedPlane, type Sheet } from '../clip/sheet';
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
 * Throws when the AND bounds are empty ("infinite or null punched surface",
 * not for the hemisphere); the schema reports that case beforehand.
 */
export function meshQuadric(p: QuadricParams): Mesh {
  let sheet: Sheet;
  if (p.surface.kind === 'hemisphere') {
    const disc = hemisphereDisc(p.surface.radius, p.clips);
    sheet = triangulatedDisk(disc.r, p.slices ?? disc.slices);
  } else {
    const bounds = andBounds(p.clips);
    if (!bounds) throw new Error('infinite or null punched surface');
    sheet = triangulatedPlane(bounds, p.slices ?? autoSlices(p.surface, bounds));
  }
  if (p.clips.length > 0) sheet = clipSheet(sheet, p.clips);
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
