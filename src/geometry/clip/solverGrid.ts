/**
 * D10 check against the solver's grid when the drawn grid is coarser (display
 * cap): the two grids are not nested, so the drawn mesh cannot tell whether a
 * hole lies inside one solver triangle. Only the few solver triangles that can
 * hold one are built (`build_triangulated_plane`'s layout [SSOL]) and clipped
 * like the whole grid would be.
 * spec: solstice-format.md#divergences-between-man5-and-the-code (D10)
 */
import type { Bounds2, Polyclip, Vec2 } from './polyclip';
import { clipSheet, SCALE, toInt, type Sheet } from './sheet';

export interface SolverD10 {
  /** Polyclips leaving a hole inside one solver triangle: Solstice does not cut it. */
  uncut: number[];
  /** Same, in a triangle that an earlier polyclip re-triangulated: unknown. */
  unchecked: number[];
}

/**
 * Bound on the work for one polyclip, in triangles times vertices: a contour
 * with hundreds of crossings is left unchecked rather than freeze the page.
 */
const MAX_WORK = 40_000;

const cross = (o: Vec2, a: Vec2, b: Vec2) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Where segments `ab` and `cd` cross, and the ends of one lying on the other. */
function meetings(a: Vec2, b: Vec2, c: Vec2, d: Vec2): Vec2[] {
  const [da, db, dc, dd] = [cross(c, d, a), cross(c, d, b), cross(a, b, c), cross(a, b, d)];
  if (da * db < 0 && dc * dd < 0) {
    const t = da / (da - db);
    return [[a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]];
  }
  const within = (p: Vec2, q: Vec2, r: Vec2) =>
    Math.min(p[0], q[0]) <= r[0] &&
    r[0] <= Math.max(p[0], q[0]) &&
    Math.min(p[1], q[1]) <= r[1] &&
    r[1] <= Math.max(p[1], q[1]);
  const out: Vec2[] = [];
  if (da === 0 && within(c, d, a)) out.push(a);
  if (db === 0 && within(c, d, b)) out.push(b);
  if (dc === 0 && within(a, b, c)) out.push(c);
  if (dd === 0 && within(a, b, d)) out.push(d);
  return out;
}

/**
 * Points such that every closed loop made of pieces of the contour goes
 * through one of them: a vertex, for the loop of the whole contour, and the
 * points where the contour meets itself, for the others. In the fixed-point
 * units of the clipping.
 */
function* loopPoints(contour: readonly Vec2[]): Generator<Vec2> {
  const points = contour
    .map(([x, y]): Vec2 => [toInt(x), toInt(y)])
    .filter((p, i, all) => {
      const q = all[(i + 1) % all.length] ?? p;
      return p[0] !== q[0] || p[1] !== q[1];
    });
  const [first] = points;
  if (!first) return;
  yield first;
  const n = points.length;
  const edges = points
    .map((a, i) => {
      const b = points[(i + 1) % n] ?? a;
      return { i, a, b, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]) };
    })
    .sort((e, f) => e.x0 - f.x0);
  for (const [k, e] of edges.entries()) {
    for (let m = k + 1; m < n; m++) {
      const f = edges[m];
      if (!f || f.x0 > e.x1) break;
      // The vertex shared by consecutive edges is not a meeting.
      const shared = f.i === (e.i + 1) % n ? e.b : e.i === (f.i + 1) % n ? e.a : undefined;
      for (const p of meetings(e.a, e.b, f.a, f.b)) {
        if (!shared || p[0] !== shared[0] || p[1] !== shared[1]) yield p;
      }
    }
  }
}

/**
 * The solver triangles of the cells at `p` (fixed-point units), two per cell:
 * `[id0, id3, id1]` and `[id0, id2, id3]`. Cell `(ix, iy)` spans
 * `[lower + i·δ, min(lower + (i+1)·δ, upper)]`; a point on a cell's side, give
 * or take the rounding, belongs to both cells.
 */
function* trianglesAt(bounds: Bounds2, slices: number, p: Vec2): Generator<[string, Sheet]> {
  const { lower, upper } = bounds;
  const delta = Math.min(upper[0] - lower[0], upper[1] - lower[1]) / slices;
  const cells = (axis: 0 | 1): [index: number, from: number, to: number][] => {
    const count = Math.ceil((upper[axis] - lower[axis]) / delta);
    const at = [-2, 2].map((rounding) => {
      const i = Math.floor(((p[axis] + rounding) / SCALE - lower[axis]) / delta);
      return Math.min(count - 1, Math.max(0, i));
    });
    return [...new Set(at)].map((i) => [
      i,
      lower[axis] + i * delta,
      Math.min(lower[axis] + (i + 1) * delta, upper[axis]),
    ]);
  };
  for (const [ix, x0, x1] of cells(0)) {
    for (const [iy, y0, y1] of cells(1)) {
      const coords = Float64Array.of(x0, y0, x1, y0, x0, y1, x1, y1);
      yield [`${ix},${iy},a`, { coords, indices: Uint32Array.of(0, 3, 1) }];
      yield [`${ix},${iy},b`, { coords, indices: Uint32Array.of(0, 2, 3) }];
    }
  }
}

/** The vertices of a one-triangle sheet, whatever their order. */
const corners = ({ coords, indices }: Sheet) =>
  Array.from(indices, (i) => `${toInt(coords[2 * i] ?? 0)},${toInt(coords[2 * i + 1] ?? 0)}`)
    .sort()
    .join(' ');

/**
 * Which polyclips leave a hole that Solstice does not cut (D10) on its own
 * grid of `slices`. Later triangles are pieces of the grid's, so a hole
 * inside one of them is also inside one of the grid's. The answer is exact if
 * no earlier polyclip changed that triangle; otherwise it depends on how
 * Solstice triangulated the pieces, and is reported as unchecked.
 */
export function solverD10(bounds: Bounds2, slices: number, clips: readonly Polyclip[]): SolverD10 {
  const out: SolverD10 = { uncut: [], unchecked: [] };
  clips.forEach((clip, i) => {
    const seen = new Set<string>();
    let unchecked = false;
    for (const p of loopPoints(clip.contour)) {
      if (seen.size * clip.contour.length > MAX_WORK) {
        unchecked = true;
        break;
      }
      for (const [key, triangle] of trianglesAt(bounds, slices, p)) {
        if (seen.has(key)) continue;
        seen.add(key);
        const left = clipSheet(triangle, clips.slice(0, i));
        if (left.indices.length === 0) continue; // no surface left there: nothing to cut
        const holed = clipSheet(left, [clip]).uncut.length > 0;
        if (corners(left) !== corners(triangle)) {
          // Solstice may have triangulated what is left another way.
          if (holed || clipSheet(triangle, [clip]).uncut.length > 0) unchecked = true;
        } else if (holed) {
          out.uncut.push(i);
          return;
        }
      }
    }
    if (unchecked) out.unchecked.push(i);
  });
  return out;
}
