import { Box3, Matrix4, Vector3, type Camera } from 'three';
import type { Mesh } from '../geometry/mesh';
import { toMatrix4Array, type Mat34 } from '../geometry/transform';
import { holderIn } from '../model/holder';

/** In pixels, from the top left corner of the view. */
export interface Point {
  x: number;
  y: number;
}

/** The corners of the rectangle between two points. */
export const rectangle = (a: Point, b: Point): Point[] => [
  a,
  { x: b.x, y: a.y },
  b,
  { x: a.x, y: b.y },
];

/** Whether a point is in a shape, closed from its last corner to its first (even-odd rule). */
export function isInside({ x, y }: Point, shape: readonly Point[]): boolean {
  let inside = false;
  let a = shape.at(-1);
  for (const b of shape) {
    if (a && a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x))
      inside = !inside;
    a = b;
  }
  return inside;
}

const boxes = new WeakMap<Mesh, Box3>();
function boxOfMesh(mesh: Mesh): Box3 {
  let box = boxes.get(mesh);
  if (!box) {
    box = new Box3().setFromArray(mesh.positions);
    boxes.set(mesh, box);
  }
  return box;
}

/** The middle of what is drawn of each heliostat, in the world frame. */
export function middles(
  items: readonly { id: string; mesh: Mesh; world: Mat34 }[],
  heliostats: ReadonlySet<string>,
): Map<string, Vector3> {
  const found = new Map<string, Box3>();
  const matrix = new Matrix4();
  const box = new Box3();
  for (const { id, mesh, world } of items) {
    const heliostat = holderIn(heliostats, id);
    if (heliostat === undefined) continue;
    box.copy(boxOfMesh(mesh)).applyMatrix4(matrix.fromArray(toMatrix4Array(world)));
    const all = found.get(heliostat);
    if (all) all.union(box);
    else found.set(heliostat, box.clone());
  }
  return new Map([...found].map(([id, b]) => [id, b.getCenter(new Vector3())]));
}

/** Those of `places` seen in a shape drawn on a view of `width` × `height`, hidden ones included. */
export function seenIn(
  places: ReadonlyMap<string, Vector3>,
  shape: readonly Point[],
  camera: Camera,
  { width, height }: { width: number; height: number },
): string[] {
  const p = new Vector3();
  return [...places].flatMap(([id, place]) => {
    p.copy(place).applyMatrix4(camera.matrixWorldInverse);
    if (p.z >= 0) return []; // behind the camera
    p.applyMatrix4(camera.projectionMatrix);
    const at = { x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height };
    return isInside(at, shape) ? [id] : [];
  });
}
