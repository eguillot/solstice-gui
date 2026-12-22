import type { Vec3 } from '../geometry/transform';
import type { PivotAim } from '../model/pivots';

/** Line segments (pairs of points, world frame) of each kind of ray. */
export interface RayLines {
  sunlight: Float32Array;
  reflected: Float32Array;
  normal: Float32Array;
  target: Float32Array;
}

export const RAY_COLORS: Record<keyof RayLines, string> = {
  sunlight: '#f5c542', // the sun arrow's
  reflected: '#ff8a5c',
  normal: '#7fd4ff',
  target: '#e87bd0',
};

/** Names in the legend, as the spec words them. */
export const RAY_LABELS: Record<keyof RayLines, string> = {
  sunlight: 'sunlight',
  reflected: 'reflected ray',
  normal: 'normal',
  target: 'target point',
};

/**
 * The rays of every oriented pivot, for a scene of diagonal `size`. A
 * reflected ray is as long as the distance to a target point, so its end
 * shows whether it reaches it: an `x_pivot` turns about one axis only and
 * misses a target out of its YZ plane.
 * spec: solstice-format.md#pivots
 */
export function rayLines(aims: readonly PivotAim[], size: number): RayLines {
  const sunlight: number[] = [];
  const reflected: number[] = [];
  const normal: number[] = [];
  const target: number[] = [];
  const along = (p: Vec3, d: Vec3, k: number): Vec3 => [
    p[0] + k * d[0],
    p[1] + k * d[1],
    p[2] + k * d[2],
  ];
  const cross = size * 0.015;
  for (const a of aims) {
    sunlight.push(...along(a.at, a.sunlight, -size * 0.2), ...a.at);
    normal.push(...a.at, ...along(a.at, a.normal, size * 0.08));
    const t = a.target;
    const length = t ? Math.hypot(t[0] - a.at[0], t[1] - a.at[1], t[2] - a.at[2]) : size * 0.2;
    reflected.push(...a.at, ...along(a.at, a.reflected, length));
    if (t) {
      for (const axis of [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ] as const) {
        target.push(...along(t, axis, -cross), ...along(t, axis, cross));
      }
    }
  }
  return {
    sunlight: new Float32Array(sunlight),
    reflected: new Float32Array(reflected),
    normal: new Float32Array(normal),
    target: new Float32Array(target),
  };
}
