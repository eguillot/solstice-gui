import { Box3, Vector3, type Object3D } from 'three';

/** Where the camera starts: the direction every scene is seen from until the user moves it. */
export const START = new Vector3(60, -80, 50);

/** Moves of a side of the scene's box that need no new framing, as a fraction of its diagonal. */
const SLACK = 0.05;

/**
 * Whether the scene outgrew (or left) the box the camera was framed on. The
 * slack covers the anchor markers, whose size follows the camera, and small
 * edits: the framing has a margin.
 */
export function needsFraming(framed: Box3 | null, box: Box3): boolean {
  if (!framed || framed.isEmpty() || box.isEmpty()) return !framed || !box.isEmpty();
  const slack = SLACK * framed.min.distanceTo(framed.max);
  return framed.min.distanceTo(box.min) > slack || framed.max.distanceTo(box.max) > slack;
}

/**
 * World box of the drawn scene (empty when there is none). The entity groups
 * set their own matrices, so their world matrices are only up to date once a
 * frame is drawn: none is while the view is hidden, hence the update here.
 */
export function boxOf(content: Object3D | null): Box3 {
  const box = new Box3();
  if (!content) return box;
  content.updateWorldMatrix(true, true);
  return box.setFromObject(content);
}

/** The box to frame: the scene's, or one around the origin seen from START when it is empty. */
export function boxToFrame(box: Box3): Box3 {
  if (!box.isEmpty()) return box.clone();
  const side = START.length();
  return new Box3().setFromCenterAndSize(new Vector3(), new Vector3(side, side, side));
}
