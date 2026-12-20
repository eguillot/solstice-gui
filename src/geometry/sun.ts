import type { Vec3 } from './transform';

/**
 * Sun direction (spec: solstice-format.md#sun). It is not in the scene file:
 * Solstice takes it on the command line, `solstice -D azimuth,elevation`, in
 * degrees ([MAN1] `solstice.1` `-D`).
 */
export interface SunAngles {
  /** Counter-clockwise from +X, in [0, 360[ degrees. */
  azimuth: number;
  /** From the XY plane (0) to the zenith (90), in [0, 90] degrees. */
  elevation: number;
}

/** Why an angle is refused, as `solstice_args.c` (l.175, l.182) refuses it. */
export function azimuthError(azimuth: number): string | undefined {
  return Number.isFinite(azimuth) && azimuth >= 0 && azimuth < 360
    ? undefined
    : 'azimuth must be in [0, 360[ degrees';
}

export function elevationError(elevation: number): string | undefined {
  return Number.isFinite(elevation) && elevation >= 0 && elevation <= 90
    ? undefined
    : 'elevation must be in [0, 90] degrees';
}

/**
 * Direction of propagation of sunlight, a unit vector:
 * `−(cos el·cos az, cos el·sin az, sin el)` (`solstice.c` l.323–325).
 */
export function sunDirection({ azimuth, elevation }: SunAngles): Vec3 {
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  return [-(Math.cos(el) * Math.cos(az)), -(Math.cos(el) * Math.sin(az)), -Math.sin(el)];
}

/** The command-line option giving this direction to Solstice. */
export function sunOption({ azimuth, elevation }: SunAngles): string {
  return `-D${azimuth},${elevation}`;
}
