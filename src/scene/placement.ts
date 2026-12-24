import { IDENTITY, multiply, type Mat34 } from '../geometry/transform';
import type { SceneAnchor, SceneEntity, SceneObject } from '../model/scene';

/** An object with its transform in the world frame. */
export interface PlacedObject {
  object: SceneObject;
  world: Mat34;
}

/** The anchors of an entity, in its frame. */
export interface PlacedAnchors {
  id: string;
  anchors: readonly SceneAnchor[];
  world: Mat34;
}

export interface Placement {
  objects: PlacedObject[];
  anchors: PlacedAnchors[];
}

/**
 * Every object and anchor of the scene in the world frame, in the file's
 * order: `world = parent · entity · pivot · object`. The pivot turns the
 * entity's content after its own transform ([ANIM] compose_node_transform_R).
 * spec: solstice-format.md#pivots
 */
export function placeScene(
  roots: readonly SceneEntity[],
  poses: ReadonlyMap<string, Mat34>,
): Placement {
  const placement: Placement = { objects: [], anchors: [] };
  const walk = (entity: SceneEntity, parent: Mat34) => {
    const pose = poses.get(entity.id);
    const own = multiply(parent, entity.transform);
    const world = pose ? multiply(own, pose) : own;
    for (const object of entity.objects)
      placement.objects.push({ object, world: multiply(world, object.transform) });
    if (entity.anchors.length > 0)
      placement.anchors.push({ id: entity.id, anchors: entity.anchors, world });
    for (const child of entity.children) walk(child, world);
  };
  for (const root of roots) walk(root, IDENTITY);
  return placement;
}

/** Every object of the scene, in the file's order: the ones `placeScene` places. */
export function objectsOf(roots: readonly SceneEntity[]): SceneObject[] {
  return roots.flatMap((e) => [...e.objects, ...objectsOf(e.children)]);
}
