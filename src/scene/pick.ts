import type { Intersection } from 'three';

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
