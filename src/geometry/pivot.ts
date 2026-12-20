/**
 * Pivot solving: the angles that turn a pivot so that a ray of the sun,
 * reflected at `ref_point` by the pivot's reference normal, follows its
 * target. Pure: directions and points in, angles and matrices out.
 * spec: solstice-format.md#pivots
 *
 * A transcription of [ANIM] `sanim_node.c` (solstice-anim 073ae90):
 * `pivot_solve_single_axis_*`, `pivot_solve_two_axis_*`,
 * `compute_single_axis_angle`, `compute_two_axis_angles` and
 * `get_ZXpivot_transform`, including their failure cases and the damped
 * fixed-point iteration of the point targets (at most 11 steps). Inputs are
 * in the pivot's frame before its own rotation (`node_get_transform(node, 0)`).
 */
import type { Mat34, Vec3 } from './transform';

/** `MIN_2D_PROJ` of [ANIM] `sanim_node.c` l.30. */
const MIN_2D_PROJ = 0.05;
/** Below this, `rotated_n` is a "tangent rays" failure ([ANIM]). */
const TANGENT = 1e-4;

/** Why Solstice cannot orient a pivot: [ANIM] returns `RES_BAD_ARG` for each. */
export type PivotFailure =
  /** The sun direction projects on the rotation plane with a length < 0.05. */
  | 'sun-along-axis'
  /** The target direction (or target point seen from `ref_point`) does. */
  | 'target-along-axis'
  /** The target is no farther from the rotation centre than `ref_point`. */
  | 'target-inside'
  /** Incoming and outgoing directions are opposite: no normal bisects them. */
  | 'tangent';

/** The target in the pivot's frame. */
export type LocalTarget =
  { type: 'sun' } | { type: 'direction'; direction: Vec3 } | { type: 'point'; point: Vec3 };

export interface PivotInput {
  kind: 'x_pivot' | 'zx_pivot';
  /** In the frame of the pivot's children. */
  refPoint: Vec3;
  /** `zx_pivot` only; 0 for `x_pivot`. */
  spacing: number;
}

export interface PivotAngles {
  /** Radians, about local +X. */
  angleX: number;
  /** Radians, about local +Z (`zx_pivot`); 0 for `x_pivot`. */
  angleZ: number;
}

export type PivotResult = { ok: true; angles: PivotAngles } | { ok: false; failure: PivotFailure };

type V2 = [number, number];
type V3 = [number, number, number];

const sign = (x: number) => (x < 0 ? -1 : 1); // RSys `sign`

/** RSys `d2_normalize`: the length, and `dst` untouched when it is 0. */
function normalize2(dst: V2, a: Readonly<V2>): number {
  const l = Math.hypot(a[0], a[1]);
  if (l === 0) return 0;
  dst[0] = a[0] / l;
  dst[1] = a[1] / l;
  return l;
}

/** RSys `d3_normalize`, likewise. */
function normalize3(dst: V3, a: Readonly<V3>): number {
  const l = Math.hypot(a[0], a[1], a[2]);
  if (l === 0) return 0;
  dst[0] = a[0] / l;
  dst[1] = a[1] / l;
  dst[2] = a[2] / l;
  return l;
}

const sub3 = (a: Readonly<V3>, b: Readonly<V3>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** [ANIM] `compute_single_axis_angle`, in the YZ plane. */
function singleAxisAngle(ref: V2, rotated: V2): number {
  const y = ref[0] * rotated[1] - ref[1] * rotated[0];
  const x = ref[0] * rotated[0] + ref[1] * rotated[1];
  return Math.atan2(y, x);
}

/** [ANIM] `compute_two_axis_angles`: reference normal +Y. */
function twoAxisAngles(n: Readonly<V3>): PivotAngles {
  if (Math.abs(n[2]) >= 1) return { angleX: 0.5 * sign(n[2]) * Math.PI, angleZ: 0 };
  return { angleX: Math.asin(n[2]), angleZ: Math.atan2(-n[0], n[1]) };
}

/** `x_pivot`: reference normal +Z, so (0, 1) in the YZ plane (`solstice_entity.c` l.238). */
const X_REF_NORMAL: V2 = [0, 1];

/**
 * The pivot's angles. `inDir`: unit direction the sunlight travels, in the
 * pivot's frame.
 */
export function solvePivot(pivot: PivotInput, inDir: Vec3, target: LocalTarget): PivotResult {
  return pivot.kind === 'x_pivot'
    ? solveSingleAxis(pivot, inDir, target)
    : solveTwoAxis(pivot, inDir, target);
}

function solveSingleAxis(pivot: PivotInput, inDir: Vec3, target: LocalTarget): PivotResult {
  const ok = (angleX: number): PivotResult => ({ ok: true, angles: { angleX, angleZ: 0 } });
  const inYZ: V2 = [0, 0];
  if (normalize2(inYZ, [inDir[1], inDir[2]]) < MIN_2D_PROJ) {
    return { ok: false, failure: 'sun-along-axis' };
  }
  if (target.type === 'sun') {
    // pivot_solve_single_axis_sun: rotated_n = -local_in.
    return ok(singleAxisAngle(X_REF_NORMAL, [-inYZ[0], -inYZ[1]]));
  }
  if (target.type === 'direction') {
    // pivot_solve_single_axis_dir
    // copy_and_normalise_pivot_data normalises the 3D direction first.
    const out3: V3 = [...target.direction];
    normalize3(out3, out3);
    const outYZ: V2 = [0, 0];
    if (normalize2(outYZ, [out3[1], out3[2]]) < MIN_2D_PROJ) {
      return { ok: false, failure: 'target-along-axis' };
    }
    const n: V2 = [0, 0];
    if (normalize2(n, [outYZ[0] - inYZ[0], outYZ[1] - inYZ[1]]) < TANGENT) {
      return { ok: false, failure: 'tangent' };
    }
    return ok(singleAxisAngle(X_REF_NORMAL, n));
  }
  // pivot_solve_single_axis_line
  const t: V2 = [target.point[1], target.point[2]];
  const ref0: V2 = [pivot.refPoint[1], pivot.refPoint[2]];
  let ref: V2 = [ref0[0], ref0[1]];
  const d1 = t[0] * t[0] + t[1] * t[1];
  const d2 = ref[0] * ref[0] + ref[1] * ref[1];
  if (d1 <= d2) return { ok: false, failure: 'target-inside' };
  let angle = 0;
  let prevSign = 0;
  let k = 0.9;
  let count = 0;
  const out: V2 = [0, 0];
  const n: V2 = [0, 0];
  for (;;) {
    if (normalize2(out, [t[0] - ref[0], t[1] - ref[1]]) < MIN_2D_PROJ) {
      return { ok: false, failure: 'target-along-axis' };
    }
    if (normalize2(n, [out[0] - inYZ[0], out[1] - inYZ[1]]) < TANGENT) {
      return { ok: false, failure: 'tangent' };
    }
    let previous = angle;
    angle = singleAxisAngle(X_REF_NORMAL, n);
    // Sic: an assignment in [ANIM], not `+=` as in the two-axis case.
    if (Math.abs(previous - angle) > Math.PI) previous = angle > 0 ? 2 * Math.PI : -2 * Math.PI;
    const delta = previous - angle;
    if (Math.abs(delta) < 1e-7 || ++count > 10) break;
    if (d2) {
      const s = sign(previous - angle);
      k = prevSign !== s ? k * 0.9 : k / 0.9;
      angle = previous + k * (angle - previous);
      prevSign = s;
    }
    const c = Math.cos(angle);
    const si = Math.sin(angle);
    // d22_rotation(angle)·ref_point (column-major [c, s, -s, c]).
    ref = [c * ref0[0] - si * ref0[1], si * ref0[0] + c * ref0[1]];
  }
  return ok(angle);
}

function solveTwoAxis(pivot: PivotInput, inDir: Vec3, target: LocalTarget): PivotResult {
  const ok = (angles: PivotAngles): PivotResult => ({ ok: true, angles });
  const local: V3 = [...inDir];
  normalize3(local, local);
  if (target.type === 'sun') return ok(twoAxisAngles([-local[0], -local[1], -local[2]]));
  if (target.type === 'direction') {
    const out: V3 = [...target.direction];
    normalize3(out, out);
    const n = sub3(out, local);
    if (normalize3(n, n) < TANGENT) return { ok: false, failure: 'tangent' };
    return ok(twoAxisAngles(n));
  }
  // pivot_solve_two_axis_point
  const t = target.point;
  let ref: V3 = [pivot.refPoint[0], pivot.refPoint[1] + pivot.spacing, pivot.refPoint[2]];
  const d1 = t[0] * t[0] + t[1] * t[1] + t[2] * t[2];
  const d2 = ref[0] * ref[0] + ref[1] * ref[1] + ref[2] * ref[2];
  if (d1 <= d2) return { ok: false, failure: 'target-inside' };
  let angleX = 0;
  let angleZ = 0;
  let prevSignX = 0;
  let prevSignZ = 0;
  let kX = 0.9;
  let kZ = 0.9;
  let count = 0;
  for (;;) {
    const out = sub3(t, ref);
    normalize3(out, out);
    const n = sub3(out, local);
    if (normalize3(n, n) < TANGENT) return { ok: false, failure: 'tangent' };
    let previousX = angleX;
    let previousZ = angleZ;
    ({ angleX, angleZ } = twoAxisAngles(n));
    // Sic: `=` for X and `+=` for Z in [ANIM].
    if (Math.abs(previousX - angleX) > Math.PI) {
      previousX = angleX > 0 ? 2 * Math.PI : -2 * Math.PI;
    }
    if (Math.abs(previousZ - angleZ) > Math.PI) {
      previousZ += angleZ > 0 ? 2 * Math.PI : -2 * Math.PI;
    }
    const delta = Math.max(Math.abs(previousX - angleX), Math.abs(previousZ - angleZ));
    if (delta < 1e-7 || ++count > 10) break;
    if (d2) {
      const sX = sign(previousX - angleX);
      const sZ = sign(previousZ - angleZ);
      kX = prevSignX !== sX ? kX * 0.9 : kX / 0.9;
      angleX = previousX + kX * (angleX - previousX);
      kZ = prevSignZ !== sZ ? kZ * 0.9 : kZ / 0.9;
      angleZ = previousZ + kZ * (angleZ - previousZ);
      prevSignX = sX;
      prevSignZ = sZ;
    }
    const m = pivotMatrix({ angleX, angleZ }, pivot.spacing);
    ref = applyPoint(m, pivot.refPoint);
  }
  return ok({ angleX, angleZ });
}

function applyPoint(m: Mat34, p: Vec3): V3 {
  return [
    m[0] * p[0] + m[3] * p[1] + m[6] * p[2] + m[9],
    m[1] * p[0] + m[4] * p[1] + m[7] * p[2] + m[10],
    m[2] * p[0] + m[5] * p[1] + m[8] * p[2] + m[11],
  ];
}

/**
 * The pivot's own transform, column-major: [ANIM] `get_ZXpivot_transform`,
 * `Rz(angleZ)·[Rx(angleX) | (0, spacing, 0)]`, with RSys
 * `d33_rotation_pitch` (Rx) and `d33_rotation_roll` (Rz). An `x_pivot` is
 * the case angleZ = 0, spacing = 0.
 */
export function pivotMatrix({ angleX, angleZ }: PivotAngles, spacing: number): Mat34 {
  const cx = Math.cos(angleX);
  const sx = Math.sin(angleX);
  const cz = Math.cos(angleZ);
  const sz = Math.sin(angleZ);
  // Rz·Rx, columns: Rz·(1,0,0), Rz·(0,cx,sx), Rz·(0,-sx,cx); T = Rz·(0,spacing,0).
  return [cz, sz, 0, -sz * cx, cz * cx, sx, sz * sx, -cz * sx, cx, -sz * spacing, cz * spacing, 0];
}
