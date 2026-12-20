import { solvePivot, pivotMatrix, type LocalTarget, type PivotFailure } from '../geometry/pivot';
import { sunDirection, type SunAngles } from '../geometry/sun';
import { applyToPoint, IDENTITY, multiply, type Mat34, type Vec3 } from '../geometry/transform';
import type { Diagnostic } from '../yaml/types';
import type { SceneEntity, SceneModel, ScenePivot } from './scene';

/**
 * Pivot orientation of a scene for a sun direction (spec:
 * solstice-format.md#pivots). Solstice solves every pivot, parents first
 * ([ANIM] `visit_tree`), once when it loads the scene with a sun at the
 * zenith (`solstice_entity.c` l.457, 497) and again for each `-D` direction
 * (`solstice.c` l.823); a pivot it cannot orient stops the run.
 */
export interface PivotPoses {
  /** Pivot transform by entity id, applied after the entity's own transform. */
  poses: ReadonlyMap<string, Mat34>;
  diagnostics: Diagnostic[];
}

/** `dummy_sun_dir` of `solstice_entity.c` l.457: the load-time solve. */
export const LOAD_SUN_DIRECTION: Vec3 = [0, 0, -1];

const NONE: PivotPoses = { poses: new Map(), diagnostics: [] };

const FAILURES: Record<PivotFailure, string> = {
  'sun-along-axis': 'the sunlight is (nearly) parallel to the rotation axis X',
  'target-along-axis': 'the target is (nearly) along the rotation axis X',
  'target-inside': 'the target is not farther than `ref_point` from the centre of rotation',
  tangent: 'the target is straight along the sunlight (no normal reflects it there)',
};

export function orientPivots(model: SceneModel, sun: SunAngles | null): PivotPoses {
  let count = 0;
  const walk = (e: SceneEntity) => {
    if (e.pivot) count++;
    e.children.forEach(walk);
  };
  model.roots.forEach(walk);
  if (count === 0) return NONE;
  const anchors = anchorPositions(model.roots);
  const diagnostics: Diagnostic[] = [];
  const report = (pivot: ScenePivot, failure: PivotFailure, when: string) => {
    const d: Diagnostic = {
      severity: 'error',
      message: `${pivot.label}: Solstice cannot orient it ${when}: ${FAILURES[failure]}`,
      spec: 'pivots',
    };
    if (pivot.range) d.range = pivot.range;
    diagnostics.push(d);
  };
  const atLoad = solveAll(model.roots, LOAD_SUN_DIRECTION, anchors);
  atLoad.failures.forEach(([p, f]) => report(p, f, 'when it loads the scene (sun at the zenith)'));
  if (!sun) {
    diagnostics.push({
      severity: 'info',
      message: `${count} pivot(s) shown in their rest orientation: set the sun direction to orient them.`,
      spec: 'pivots',
    });
    return { poses: new Map(), diagnostics };
  }
  const run = solveAll(model.roots, sunDirection(sun), anchors);
  const option = `-D${sun.azimuth},${sun.elevation}`;
  run.failures.forEach(([p, f]) => report(p, f, `for the sun direction ${option}`));
  return { poses: run.poses, diagnostics };
}

/**
 * World position of every anchor, pivots at rest: an anchor a pivot aims at
 * never moves with a pivot (the model reports that case and leaves the
 * target unresolved).
 */
function anchorPositions(roots: readonly SceneEntity[]): Map<string, Vec3> {
  const out = new Map<string, Vec3>();
  const walk = (e: SceneEntity, parent: Mat34) => {
    const world = multiply(parent, e.transform);
    e.anchors.forEach((a) => out.set(a.id, applyToPoint(world, a.position)));
    e.children.forEach((c) => walk(c, world));
  };
  roots.forEach((r) => walk(r, IDENTITY));
  return out;
}

/** `Rᵀ·v` for the rotation part of `m` (rigid: the inverse is the transpose). */
function toLocal(m: Mat34, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function solveAll(
  roots: readonly SceneEntity[],
  sunDir: Vec3,
  anchors: ReadonlyMap<string, Vec3>,
): { poses: Map<string, Mat34>; failures: [ScenePivot, PivotFailure][] } {
  const poses = new Map<string, Mat34>();
  const failures: [ScenePivot, PivotFailure][] = [];
  const walk = (e: SceneEntity, parent: Mat34) => {
    // node_get_transform(node, 0): ancestors with their pivots, the entity without its own.
    const world = multiply(parent, e.transform);
    let pose: Mat34 = IDENTITY;
    const spec = e.pivotSpec;
    if (spec) {
      const point = (p: Vec3): LocalTarget => ({
        type: 'point',
        point: toLocal(world, [p[0] - world[9], p[1] - world[10], p[2] - world[11]]),
      });
      const t = spec.target;
      let target: LocalTarget | undefined;
      if (t.type === 'sun') target = { type: 'sun' };
      else if (t.type === 'direction') {
        target = { type: 'direction', direction: toLocal(world, t.direction) };
      } else if (t.type === 'position') target = point(t.position);
      else {
        const p = anchors.get(t.anchorId);
        if (p) target = point(p);
      }
      if (target) {
        const r = solvePivot(spec, toLocal(world, sunDir), target);
        if (r.ok) {
          pose = pivotMatrix(r.angles, spec.spacing);
          poses.set(e.id, pose);
        } else failures.push([spec, r.failure]);
      }
    }
    const inner = multiply(world, pose);
    e.children.forEach((c) => walk(c, inner));
  };
  roots.forEach((r) => walk(r, IDENTITY));
  return { poses, failures };
}
