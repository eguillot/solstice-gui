/**
 * Polyclips: 2D contours that carve a quadric in its local {X, Y} plane.
 * spec: solstice-format.md#clip
 */
export type Vec2 = readonly [number, number];
export type ClipOperation = 'AND' | 'SUB';

export interface Polyclip {
  operation: ClipOperation;
  /** Closed contour (last → first implied), in the shape's local {X, Y}. */
  contour: readonly Vec2[];
}

/**
 * Discretised circle contour: vertex `i` at angle `2πi / segments` from +X,
 * counter-clockwise. Port of `get_circular` in Solstice `src/solstice_object.c`.
 * spec: solstice-format.md#clip
 */
export function circleContour(radius: number, center: Vec2, segments: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i * 2 * Math.PI) / segments;
    out.push([center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)]);
  }
  return out;
}

/** Signed area (counter-clockwise > 0). */
export function signedArea(contour: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < contour.length; i++) {
    const [x0, y0] = contour[i] ?? [0, 0];
    const [x1, y1] = contour[(i + 1) % contour.length] ?? [0, 0];
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
}

/**
 * True when two non-adjacent edges of the closed contour cross or touch.
 * Solstice does not check it (the clip then follows the even-odd rule): the
 * tool warns. spec: solstice-format.md#clip
 */
export function isSelfIntersecting(input: readonly Vec2[]): boolean {
  // Repeated consecutive vertices (zero-length edges) are not crossings.
  const contour = input.filter((p, i) => {
    const q = input[(i + 1) % input.length] ?? p;
    return input.length < 2 || p[0] !== q[0] || p[1] !== q[1];
  });
  const n = contour.length;
  if (n < 3) return false;
  const at = (i: number): Vec2 => contour[i % n] ?? [0, 0];
  const orient = (a: Vec2, b: Vec2, c: Vec2) =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const onSeg = (a: Vec2, b: Vec2, p: Vec2) =>
    Math.min(a[0], b[0]) <= p[0] &&
    p[0] <= Math.max(a[0], b[0]) &&
    Math.min(a[1], b[1]) <= p[1] &&
    p[1] <= Math.max(a[1], b[1]);
  const cross = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) => {
    const o1 = orient(a, b, c);
    const o2 = orient(a, b, d);
    const o3 = orient(c, d, a);
    const o4 = orient(c, d, b);
    if (o1 !== o2 && o3 !== o4) return true;
    return (
      (o1 === 0 && onSeg(a, b, c)) ||
      (o2 === 0 && onSeg(a, b, d)) ||
      (o3 === 0 && onSeg(c, d, a)) ||
      (o4 === 0 && onSeg(c, d, b))
    );
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // adjacent through the closing edge
      if (cross(at(i), at(i + 1), at(j), at(j + 1))) return true;
    }
  }
  return false;
}
