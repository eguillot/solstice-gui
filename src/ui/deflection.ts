/** Part of the stick's travel, around its middle, without effect. */
const DEAD_ZONE = 0.12;

/**
 * Push of a stick for a pointer at (dx, dy) px from its middle, y down:
 * [right, forward], of length 1 at most; finer near the middle (squared).
 * As solstice-web's `flypad.js`.
 */
export function deflection(dx: number, dy: number, radius: number): [number, number] {
  const length = Math.hypot(dx, dy) / radius;
  if (length < DEAD_ZONE) return [0, 0];
  const strength = ((Math.min(1, length) - DEAD_ZONE) / (1 - DEAD_ZONE)) ** 2;
  return [(dx / radius / length) * strength, (-dy / radius / length) * strength];
}
