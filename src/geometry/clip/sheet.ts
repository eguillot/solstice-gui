/**
 * Carved 2D sheets: the {X, Y} footprint of a quadric before it is lifted
 * onto the surface. Port of `ssol_punched_surface_setup` and helpers in
 * [SSOL] `ssol_shape.c`, with the clipping of [SCPR] `scpr_mesh_clip`
 * (Clipper2, even-odd fill rule).
 * spec: solstice-format.md#clip
 */
import {
  Clipper64,
  ClipType,
  FillRule,
  PolyTree64,
  type Path64,
  type PolyPath64,
} from 'clipper2-ts';
import { ShapeUtils, Vector2 } from 'three';
import type { Polyclip, Vec2 } from './polyclip';

/** Indexed 2D triangle mesh. Triangles are clockwise seen from +Z (Solstice front = +Z). */
export interface Sheet {
  /** xy pairs. */
  readonly coords: Float64Array;
  /** 3 indices per triangle. */
  readonly indices: Uint32Array;
}

export interface Bounds2 {
  lower: Vec2;
  upper: Vec2;
}

/**
 * Bounds of the `AND` contours (`SUB` ones are ignored), or `undefined` when
 * empty or degenerate — Solstice then fails with "infinite or null punched
 * surface" (e.g. a clip list made of `SUB` only). Port of
 * `carvings_compute_aabb` / `aabb_is_degenerated`.
 */
export function andBounds(clips: readonly Polyclip[]): Bounds2 | undefined {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of clips) {
    if (c.operation === 'SUB') continue;
    for (const [x, y] of c.contour) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return x0 >= x1 || y0 >= y1 ? undefined : { lower: [x0, y0], upper: [x1, y1] };
}

/**
 * Largest distance from the origin of an `AND` vertex; `Infinity` without
 * clips or `AND` contours. Port of `carvings_compute_radius` (hemisphere).
 */
export function andRadius(clips: readonly Polyclip[]): number {
  if (clips.length === 0) return Infinity;
  let r2 = -Infinity;
  for (const c of clips) {
    if (c.operation === 'SUB') continue;
    for (const [x, y] of c.contour) r2 = Math.max(r2, x * x + y * y);
  }
  return r2 >= 0 ? Math.sqrt(r2) : Infinity;
}

/**
 * Regular grid over `bounds`: square cells of side `min(size) / nslices`, the
 * last row/column clamped to the upper bound, two triangles per cell. Port of
 * `build_triangulated_plane` (same vertex order and triangles).
 */
export function triangulatedPlane(bounds: Bounds2, nslices: number): Sheet {
  const [lx, ly] = bounds.lower;
  const [ux, uy] = bounds.upper;
  const sizeMin = Math.min(ux - lx, uy - ly);
  if (Math.abs(sizeMin) <= 1e-6) throw new Error('degenerate clip bounds');
  const delta = sizeMin / nslices;
  const nx = Math.ceil((ux - lx) / delta);
  const ny = Math.ceil((uy - ly) / delta);
  const coords = new Float64Array((nx + 1) * (ny + 1) * 2);
  let k = 0;
  for (let ix = 0; ix <= nx; ix++) {
    const x = Math.min(lx + ix * delta, ux);
    for (let iy = 0; iy <= ny; iy++) {
      coords[k++] = x;
      coords[k++] = Math.min(ly + iy * delta, uy);
    }
  }
  const indices = new Uint32Array(nx * ny * 6);
  k = 0;
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      const id0 = ix * (ny + 1) + iy;
      const id1 = (ix + 1) * (ny + 1) + iy;
      const id2 = id0 + 1;
      const id3 = id1 + 1;
      indices.set([id0, id3, id1, id0, id2, id3], k);
      k += 6;
    }
  }
  return { coords, indices };
}

/** Fixed-point scale of Star-CliPpeR's default device (precision 6): 2^20. */
const SCALE = 2 ** 20;
/**
 * Largest coordinate the tool can clip: clipper2-ts works on JS numbers, safe
 * up to 2^53 once scaled, i.e. 2^33. Star-CliPpeR accepts up to 2^40 (D12).
 */
export const TOOL_CLIP_RANGE = 2 ** 33;

const llround = (v: number) => Math.sign(v) * Math.round(Math.abs(v)); // std::llround

function toInt(v: number): number {
  if (!(Math.abs(v) <= TOOL_CLIP_RANGE)) throw new Error(`clip coordinate ${v} out of range`);
  return llround(v * SCALE);
}

/**
 * Round trip through `float` that [SCPR] `register_paths` applies to the
 * vertices of a clipped polygon before triangulating it.
 */
const viaFloat = (v: number) => llround(Math.fround(v / SCALE) * SCALE);

const toPath = (pts: readonly Vec2[]): Path64 =>
  pts.map(([x, y]) => ({ x: toInt(x), y: toInt(y) }));

/** Builds an indexed sheet, merging identical fixed-point vertices like [SCPR]. */
class SheetBuilder {
  private readonly ids = new Map<string, number>();
  private readonly xy: number[] = [];
  private readonly tri: number[] = [];

  private vertex(x: number, y: number): number {
    const key = `${x},${y}`;
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.xy.length / 2;
      this.ids.set(key, id);
      this.xy.push(x, y);
    }
    return id;
  }

  /** Fixed-point triangle; stored clockwise seen from +Z. */
  triangle(
    a: readonly [number, number],
    b: readonly [number, number],
    c: readonly [number, number],
  ) {
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (cross === 0) return; // degenerate
    const [p, q] = cross > 0 ? [c, b] : [b, c];
    this.tri.push(this.vertex(a[0], a[1]), this.vertex(p[0], p[1]), this.vertex(q[0], q[1]));
  }

  build(): Sheet {
    return {
      coords: Float64Array.from(this.xy, (v) => v / SCALE),
      indices: Uint32Array.from(this.tri),
    };
  }
}

/**
 * Triangulate a polygon with holes (fixed-point) into `out`. Like [SCPR],
 * a 3-vertex path is kept as is; larger ones go through `float`.
 */
function addPolygon(out: SheetBuilder, outer: Path64, holes: Path64[]) {
  if (outer.length === 3 && holes.length === 0) {
    const [a, b, c] = outer.map((p) => [p.x, p.y] as const);
    if (a && b && c) out.triangle(a, b, c);
    return;
  }
  const v = (p: { x: number; y: number }) => new Vector2(viaFloat(p.x), viaFloat(p.y));
  const contour = outer.map(v);
  const holeVecs = holes.map((h) => h.map(v));
  const all = [...contour, ...holeVecs.flat()];
  for (const [i, j, k] of ShapeUtils.triangulateShape(contour, holeVecs)) {
    const a = all[i ?? -1];
    const b = all[j ?? -1];
    const c = all[k ?? -1];
    if (a && b && c) out.triangle([a.x, a.y], [b.x, b.y], [c.x, c.y]);
  }
}

/** Adds the regions of a clipped triangle; returns true when one has a hole. */
function addTree(out: SheetBuilder, node: PolyPath64): boolean {
  let holed = false;
  for (let i = 0; i < node.count; i++) {
    const outer = node.child(i);
    if (outer.count > 0) holed = true;
    const holes: Path64[] = [];
    for (let j = 0; j < outer.count; j++) {
      const hole = outer.child(j);
      if (hole.polygon) holes.push(hole.polygon);
      addTree(out, hole); // islands inside holes
    }
    if (outer.polygon) addPolygon(out, outer.polygon, holes);
  }
  return holed;
}

/** Clipped sheet, with the polyclips Solstice would not cut as the tool does. */
export interface ClippedSheet extends Sheet {
  /**
   * Indices of polyclips leaving a hole strictly inside one triangle of the
   * sheet. Star-CliPpeR covers such a hole twice instead of cutting it, so
   * the hole does not exist in Solstice (D10).
   */
  readonly uncut: readonly number[];
}

/**
 * Apply the polyclips in declaration order: each triangle of the sheet is
 * intersected with (`AND`) or cut by (`SUB`) the contour, with the even-odd
 * fill rule, so vertex winding does not matter. Triangles outside the
 * contour's bounds are dropped by `AND` and kept by `SUB`. Port of
 * `clip_triangulated_sheet` / `scpr_mesh_clip`.
 *
 * Deliberate divergence: a hole falling inside a single triangle is kept as a
 * hole and reported in `uncut` (Star-CliPpeR triangulates each output path
 * separately, so it covers the hole twice). See solstice-format.md#clip, D10.
 */
export function clipSheet(sheet: Sheet, clips: readonly Polyclip[]): ClippedSheet {
  let coords = Array.from(sheet.coords, toInt);
  let indices = Array.from(sheet.indices);
  const uncut: number[] = [];
  for (const [ci, clip] of clips.entries()) {
    const path = toPath(clip.contour);
    let [px0, py0, px1, py1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of path) {
      px0 = Math.min(px0, p.x);
      py0 = Math.min(py0, p.y);
      px1 = Math.max(px1, p.x);
      py1 = Math.max(py1, p.y);
    }
    if (px0 >= px1 || py0 >= py1) continue; // degenerate contour: no-op, like scpr_mesh_clip
    const out = new SheetBuilder();
    const type = clip.operation === 'AND' ? ClipType.Intersection : ClipType.Difference;
    for (let t = 0; t + 2 < indices.length; t += 3) {
      const tri = [0, 1, 2].map((k) => {
        const id = indices[t + k] ?? 0;
        return [coords[2 * id] ?? 0, coords[2 * id + 1] ?? 0] as const;
      });
      const [a, b, c] = tri;
      if (!a || !b || !c) continue;
      const tx0 = Math.min(a[0], b[0], c[0]);
      const tx1 = Math.max(a[0], b[0], c[0]);
      const ty0 = Math.min(a[1], b[1], c[1]);
      const ty1 = Math.max(a[1], b[1], c[1]);
      if (tx1 < px0 || tx0 > px1 || ty1 < py0 || ty0 > py1) {
        if (clip.operation === 'SUB') out.triangle(a, b, c);
        continue;
      }
      const clipper = new Clipper64();
      clipper.addSubject([tri.map(([x, y]) => ({ x, y }))]);
      clipper.addClip([path]);
      const tree = new PolyTree64();
      clipper.execute(type, FillRule.EvenOdd, tree);
      if (addTree(out, tree) && !uncut.includes(ci)) uncut.push(ci);
    }
    const built = out.build();
    coords = Array.from(built.coords, (v) => Math.round(v * SCALE));
    indices = Array.from(built.indices);
  }
  return {
    coords: Float64Array.from(coords, (v) => v / SCALE),
    indices: Uint32Array.from(indices),
    uncut,
  };
}

/** Total area of the sheet. */
export function sheetArea(sheet: Sheet): number {
  let s = 0;
  const c = sheet.coords;
  const ix = sheet.indices;
  for (let t = 0; t + 2 < ix.length; t += 3) {
    const [i, j, k] = [ix[t] ?? 0, ix[t + 1] ?? 0, ix[t + 2] ?? 0];
    const ax = c[2 * i] ?? 0;
    const ay = c[2 * i + 1] ?? 0;
    s += Math.abs(
      ((c[2 * j] ?? 0) - ax) * ((c[2 * k + 1] ?? 0) - ay) -
        ((c[2 * j + 1] ?? 0) - ay) * ((c[2 * k] ?? 0) - ax),
    );
  }
  return s / 2;
}
