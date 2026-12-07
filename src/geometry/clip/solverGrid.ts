/**
 * D10 check against the solver's grid when the drawn grid is coarser (display
 * cap): the two grids are not nested, so the drawn mesh cannot tell whether a
 * `SUB` contour lies strictly inside one solver triangle. This works it out
 * analytically from `build_triangulated_plane`'s layout [SSOL].
 * spec: solstice-format.md#divergences-between-man5-and-the-code (D10)
 */
import type { Bounds2, Polyclip, Vec2 } from './polyclip';

export interface SolverD10 {
  /** `SUB` polyclips strictly inside one solver triangle: Solstice does not cut them. */
  uncut: number[];
  /** Inside one solver triangle that an earlier polyclip may have re-triangulated: unknown. */
  unchecked: number[];
}

type Tri = readonly [Vec2, Vec2, Vec2];

const cross = (o: Vec2, a: Vec2, b: Vec2) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Strictly inside the triangle (either winding). */
function strictlyInside(t: Tri, p: Vec2): boolean {
  const a = cross(t[0], t[1], p);
  const b = cross(t[1], t[2], p);
  const c = cross(t[2], t[0], p);
  return (a > 0 && b > 0 && c > 0) || (a < 0 && b < 0 && c < 0);
}

/** Even-odd point in polygon. */
function insidePolygon(contour: readonly Vec2[], p: Vec2): boolean {
  let inside = false;
  for (let i = 0, j = contour.length - 1; i < contour.length; j = i++) {
    const [xi, yi] = contour[i] ?? [0, 0];
    const [xj, yj] = contour[j] ?? [0, 0];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Segments touch or cross (collinear overlaps count). */
function segmentsMeet(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)))
    return true;
  const on = (p: Vec2, q: Vec2, r: Vec2) =>
    cross(p, q, r) === 0 &&
    Math.min(p[0], q[0]) <= r[0] &&
    r[0] <= Math.max(p[0], q[0]) &&
    Math.min(p[1], q[1]) <= r[1] &&
    r[1] <= Math.max(p[1], q[1]);
  return on(c, d, a) || on(c, d, b) || on(a, b, c) || on(a, b, d);
}

function bbox(points: readonly Vec2[]): [number, number, number, number] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** How an earlier polyclip leaves the triangle: untouched, dropped, or changed (unknown). */
function effect(t: Tri, clip: Polyclip): 'same' | 'dropped' | 'changed' {
  const [tx0, ty0, tx1, ty1] = bbox(t);
  const [px0, py0, px1, py1] = bbox(clip.contour);
  if (px0 >= px1 || py0 >= py1) return 'same'; // degenerate contour: no-op in the solver
  const apart = tx1 < px0 || tx0 > px1 || ty1 < py0 || ty0 > py1; // the solver's AABB rejection
  if (apart) return clip.operation === 'SUB' ? 'same' : 'dropped';
  const n = clip.contour.length;
  let edgeMeets = false;
  for (let i = 0; i < n && !edgeMeets; i++) {
    const a = clip.contour[i] ?? [0, 0];
    const b = clip.contour[(i + 1) % n] ?? [0, 0];
    for (let k = 0; k < 3; k++) {
      if (segmentsMeet(a, b, t[k] ?? [0, 0], t[(k + 1) % 3] ?? [0, 0])) {
        edgeMeets = true;
        break;
      }
    }
  }
  if (edgeMeets || clip.contour.some((p) => strictlyInside(t, p))) return 'changed';
  // No edge meets the triangle and no vertex is inside it: all inside or all outside.
  const inside = insidePolygon(clip.contour, t[0]);
  if (clip.operation === 'AND') return inside ? 'same' : 'dropped';
  return inside ? 'dropped' : 'same';
}

/**
 * Solver triangle holding `points` strictly, if any. Cell `(ix, iy)` spans
 * `[lower + i·δ, min(lower + (i+1)·δ, upper)]`; its triangles are
 * `[id0, id3, id1]` and `[id0, id2, id3]`, split along `id0 → id3`.
 */
function solverTriangle(bounds: Bounds2, slices: number, points: readonly Vec2[]): Tri | undefined {
  const [lx, ly] = bounds.lower;
  const [ux, uy] = bounds.upper;
  const delta = Math.min(ux - lx, uy - ly) / slices;
  const nx = Math.ceil((ux - lx) / delta);
  const ny = Math.ceil((uy - ly) / delta);
  const [x0, y0, x1, y1] = bbox(points);
  const ix = Math.min(nx - 1, Math.max(0, Math.floor((x0 - lx) / delta)));
  const iy = Math.min(ny - 1, Math.max(0, Math.floor((y0 - ly) / delta)));
  const cx0 = lx + ix * delta;
  const cy0 = ly + iy * delta;
  const cx1 = Math.min(lx + (ix + 1) * delta, ux);
  const cy1 = Math.min(ly + (iy + 1) * delta, uy);
  if (!(x0 > cx0 && x1 < cx1 && y0 > cy0 && y1 < cy1)) return undefined;
  const id0: Vec2 = [cx0, cy0];
  const id1: Vec2 = [cx1, cy0];
  const id2: Vec2 = [cx0, cy1];
  const id3: Vec2 = [cx1, cy1];
  for (const t of [
    [id0, id3, id1],
    [id0, id2, id3],
  ] as const) {
    if (points.every((p) => strictlyInside(t, p))) return t;
  }
  return undefined; // straddles the diagonal: the solver cuts it
}

/**
 * Which `SUB` polyclips Solstice leaves uncut (D10) on its own grid of
 * `slices`. A contour that is not strictly inside one solver triangle is cut
 * (every later triangle is a piece of an original one). When it is, the
 * answer is exact if no earlier polyclip changed that triangle; otherwise it
 * is reported as unchecked.
 */
export function solverD10(bounds: Bounds2, slices: number, clips: readonly Polyclip[]): SolverD10 {
  const out: SolverD10 = { uncut: [], unchecked: [] };
  clips.forEach((clip, i) => {
    if (clip.operation !== 'SUB') return;
    const t = solverTriangle(bounds, slices, clip.contour);
    if (!t) return;
    let state: 'same' | 'dropped' | 'changed' = 'same';
    for (const earlier of clips.slice(0, i)) {
      const e = effect(t, earlier);
      if (e === 'dropped') return; // no surface left there: nothing to cut
      if (e === 'changed') state = 'changed';
    }
    (state === 'same' ? out.uncut : out.unchecked).push(i);
  });
  return out;
}
