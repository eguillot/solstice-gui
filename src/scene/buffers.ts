import { BufferAttribute, BufferGeometry } from 'three';
import type { Mesh } from '../geometry/mesh';
import { meshCuboid } from '../geometry/shapes/cuboid';
import { meshCylinder } from '../geometry/shapes/cylinder';
import { meshQuadric, type QuadricSurface } from '../geometry/shapes/quadric';
import { meshSphere } from '../geometry/shapes/sphere';
import { MAX_DISPLAY_SLICES, type SceneObject } from '../model/scene';

/**
 * Quadric meshes by parameters: template instances and aliased shapes share
 * one mesh instead of re-clipping it (bounded, oldest evicted first).
 */
const quadricCache = new Map<string, Mesh>();
const QUADRIC_CACHE_SIZE = 256;

function cachedQuadric(object: SceneObject, surface: QuadricSurface): Mesh | undefined {
  const { params } = object;
  if (!params) return undefined;
  const clips = object.clips ?? []; // `clip` is optional on hemisphere only
  const slices =
    typeof params.slices === 'number' ? Math.min(params.slices, MAX_DISPLAY_SLICES) : undefined;
  const key = JSON.stringify([surface, slices, clips]);
  let mesh = quadricCache.get(key);
  if (!mesh) {
    try {
      mesh = meshQuadric(slices === undefined ? { surface, clips } : { surface, clips, slices });
    } catch {
      return undefined; // reported by the schema (empty AND bounds, range)
    }
    if (quadricCache.size >= QUADRIC_CACHE_SIZE) {
      const oldest = quadricCache.keys().next().value;
      if (oldest !== undefined) quadricCache.delete(oldest);
    }
    quadricCache.set(key, mesh);
  }
  return mesh;
}

/** Mesh of a supported object, or undefined (unsupported, invalid or STL). */
export function meshOf(object: SceneObject): Mesh | undefined {
  const params = object.params;
  if (!params) return undefined;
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
    case 'plane':
      return cachedQuadric(object, { kind: 'plane' });
    case 'parabol':
      return cachedQuadric(object, { kind: 'parabol', focal: n('focal') });
    case 'parabolic-cylinder':
      return cachedQuadric(object, { kind: 'parabolic-cylinder', focal: n('focal') });
    case 'hemisphere':
      return cachedQuadric(object, { kind: 'hemisphere', radius: n('radius') });
    case 'hyperbol': {
      const [real, image] = params.focals as number[];
      return real !== undefined && image !== undefined
        ? cachedQuadric(object, { kind: 'hyperbol', real, image })
        : undefined;
    }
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
