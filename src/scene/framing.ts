import type { Box3 } from 'three';

/** Moves of a side of the scene's box that need no new framing, as a fraction of its diagonal. */
const SLACK = 0.05;

/**
 * Whether the scene outgrew (or left) the box the camera was framed on. The
 * slack covers the anchor markers, whose size follows the camera, and small
 * edits: the framing has a margin.
 */
export function needsFraming(framed: Box3 | null, box: Box3): boolean {
  if (!framed || framed.isEmpty() || box.isEmpty()) return !framed || !box.isEmpty();
  const slack = SLACK * framed.min.distanceTo(framed.max);
  return framed.min.distanceTo(box.min) > slack || framed.max.distanceTo(box.max) > slack;
}
