import { Raycaster, Vector2, Vector3, type Box3, type Camera, type Object3D } from 'three';

const raycaster = new Raycaster();

/** Distance from the camera to `content` at a point of the view (NDC), null for none. */
export function distanceAt(camera: Camera, content: Object3D, x: number, y: number): number | null {
  raycaster.setFromCamera(new Vector2(x, y), camera);
  return raycaster.intersectObject(content)[0]?.distance ?? null;
}

/**
 * Distance to the nearest object seen around the middle of the view; if there
 * is none, to the centre of the scene's box.
 */
export function distanceAround(camera: Camera, content: Object3D, box: Box3): number | null {
  // Few rays: each one looks at every object (4 ms for Odeillo's 20,666 mirrors).
  const seen = [-0.5, 0.5].flatMap((x) =>
    [-0.5, 0.5].map((y) => distanceAt(camera, content, x, y) ?? Infinity),
  );
  const nearest = Math.min(...seen);
  if (Number.isFinite(nearest)) return nearest;
  return box.isEmpty() ? null : camera.position.distanceTo(box.getCenter(new Vector3()));
}

/**
 * The point the camera looks at, always on its line of sight: level with the
 * scene's centre when it looks there, as in the home view, else on `content`.
 */
export function pointInSight(camera: Camera, content: Object3D | null, box: Box3 | null): Vector3 {
  const direction = camera.getWorldDirection(new Vector3());
  const at = (distance: number) => direction.multiplyScalar(distance).add(camera.position);
  if (!box || box.isEmpty()) return at(camera.position.length());
  const centre = box.getCenter(new Vector3()).sub(camera.position);
  if (centre.angleTo(direction) < 0.02) return at(centre.dot(direction));
  const seen = content && distanceAt(camera, content, 0, 0);
  return at(seen ?? box.min.distanceTo(box.max) / 3);
}
