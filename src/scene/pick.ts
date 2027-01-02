import type { Intersection } from 'three';

/**
 * Whether a click ends a drag that turned or moved the view: browsers send one
 * wherever the button is released. `delta` is the distance from the press, in
 * pixels; a hand that shakes, or a finger, moves by a few.
 */
export const endsDrag = ({ delta }: { delta: number }): boolean => delta > 5;

/** Whether a click adds to the selection, or takes out of it, instead of replacing it. */
export const addsTo = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): boolean =>
  e.ctrlKey || e.metaKey || e.shiftKey;

/**
 * Node to select for a click: an anchor marker along the ray wins over the
 * surface in front of it, since markers are drawn on top (an aim point inside
 * a receiver must stay clickable).
 */
export function clickTarget(
  intersections: readonly Pick<Intersection, 'object'>[],
  fallback: string,
): string {
  for (const { object } of intersections) {
    const data = object.userData as { anchor?: boolean; nodeId?: unknown };
    if (data.anchor && typeof data.nodeId === 'string') return data.nodeId;
  }
  return fallback;
}
