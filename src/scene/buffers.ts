import { BufferAttribute, BufferGeometry } from 'three';
import type { Mesh } from '../geometry/mesh';
import { meshCuboid } from '../geometry/shapes/cuboid';
import { meshCylinder } from '../geometry/shapes/cylinder';
import { meshSphere } from '../geometry/shapes/sphere';
import type { SceneObject } from '../model/scene';

/** Mesh of a supported object, or undefined (unsupported, invalid or STL). */
export function meshOf(params: NonNullable<SceneObject['params']>): Mesh | undefined {
  const n = (k: string) => Number(params[k]);
  switch (params.shape) {
    case 'cuboid':
      return meshCuboid(params.size as [number, number, number]);
    case 'cylinder':
      return meshCylinder({
        radius: n('radius'),
        height: n('height'),
        slices: n('slices'),
        stacks: n('stacks'),
      });
    case 'sphere':
      return meshSphere({ radius: n('radius'), slices: n('slices'), stacks: n('stacks') });
    case 'stl':
      return undefined; // loaded asynchronously, see app/store.ts
  }
}

/**
 * three.js geometry with flat normals. Normals follow the three.js (CCW)
 * rule, so they point to Solstice's **back** side; see SceneContent.
 */
export function toBufferGeometry(mesh: Mesh): BufferGeometry {
  const indexed = new BufferGeometry();
  indexed.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  indexed.setIndex(new BufferAttribute(mesh.indices, 1));
  const flat = indexed.toNonIndexed();
  indexed.dispose();
  flat.computeVertexNormals();
  flat.computeBoundingSphere();
  return flat;
}
