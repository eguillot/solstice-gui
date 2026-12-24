import { BufferAttribute, BufferGeometry } from 'three';
import type { Mesh } from '../geometry/mesh';
import { meshCuboid } from '../geometry/shapes/cuboid';
import { meshCylinder } from '../geometry/shapes/cylinder';
import {
  cutSheet,
  meshQuadric,
  type CutSheet,
  type QuadricSurface,
} from '../geometry/shapes/quadric';
import { meshSphere } from '../geometry/shapes/sphere';
import type { SceneObject } from '../model/scene';
import type { Diagnostic } from '../yaml/types';

/** Display cap on the solver's grid: cells, not slices (elongated bounds multiply cells). */
export const MAX_DISPLAY_CELLS = 100_000;

export interface MeshResult {
  mesh?: Mesh;
  /** Found while meshing; prefixed with the object label. */
  diagnostics: Diagnostic[];
}

/**
 * Meshes by parameters: template instances and aliased shapes share
 * one mesh instead of re-clipping it. Keys hold only mesh inputs, so an entry
 * is never stale; the cache is least-recently-used, bounded by its total
 * vertex count, so the current scene's meshes stay while older ones go.
 */
/**
 * Shared by every editor on the page on purpose (ADR 0006 allows it): a memo
 * of a pure function, keyed only by mesh inputs, holding no editor state.
 */
interface CachedMesh {
  mesh?: Mesh;
  slices: number;
  drawn: number;
  uncut: readonly number[];
  unchecked: readonly number[];
  error?: string;
}
const meshCache = new Map<string, CachedMesh>();
const MAX_CACHED_VERTICES = 4_000_000;
let cachedVertices = 0;

const verticesOf = (m?: Mesh) => (m ? m.positions.length / 3 : 0);

/**
 * The last cut sheets, most recently used last: the mirrors of a field often
 * differ only by their focal length, and cutting is nearly all the cost.
 */
const sheetCache = new Map<string, CutSheet>();
const MAX_CACHED_SHEETS = 16;

const cachedSheet: typeof cutSheet = (plan, clips) => {
  const key = JSON.stringify([plan, clips]);
  const sheet = sheetCache.get(key) ?? cutSheet(plan, clips);
  sheetCache.delete(key);
  sheetCache.set(key, sheet);
  const oldest = sheetCache.keys().next().value;
  if (sheetCache.size > MAX_CACHED_SHEETS && oldest !== undefined) sheetCache.delete(oldest);
  return sheet;
};

/** Empty the mesh and sheet caches (tests). */
export function clearMeshCache(): void {
  meshCache.clear();
  sheetCache.clear();
  cachedVertices = 0;
}

/** The mesh of `key`, made once. An exception of `make` is kept as its error. */
function remember(key: string, make: () => CachedMesh): CachedMesh {
  let entry = meshCache.get(key);
  if (entry) {
    meshCache.delete(key); // most recently used last
    meshCache.set(key, entry);
    return entry;
  }
  try {
    entry = make();
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    entry = { slices: 0, drawn: 0, uncut: [], unchecked: [], error };
  }
  while (meshCache.size > 0 && cachedVertices + verticesOf(entry.mesh) > MAX_CACHED_VERTICES) {
    const [oldest, old] = meshCache.entries().next().value ?? [];
    if (oldest === undefined) break;
    meshCache.delete(oldest);
    cachedVertices -= verticesOf(old?.mesh);
  }
  meshCache.set(key, entry);
  cachedVertices += verticesOf(entry.mesh);
  return entry;
}

function cachedQuadric(object: SceneObject, surface: QuadricSurface): MeshResult {
  const { params } = object;
  if (!params) return { diagnostics: [] };
  // `range` points diagnostics at the source; it is not a mesh input.
  const clips = (object.clips ?? []).map(({ operation, contour }) => ({ operation, contour }));
  const slices = typeof params.slices === 'number' ? params.slices : undefined;
  const key = JSON.stringify([surface, slices, clips]);
  const entry = remember(key, () => {
    const r = meshQuadric(
      slices === undefined ? { surface, clips } : { surface, clips, slices },
      MAX_DISPLAY_CELLS,
      cachedSheet,
    );
    return {
      mesh: r.mesh,
      slices: r.slices,
      drawn: r.drawnSlices,
      uncut: r.uncut,
      unchecked: r.unchecked,
    };
  });
  const diagnostics: Diagnostic[] = [];
  const at = (i: number) => {
    const range = object.clips?.[i]?.range;
    return range ? { range } : {};
  };
  if (entry.error) {
    // Expected cases are reported by the schema; anything else must not be silent.
    diagnostics.push({
      severity: 'warning',
      message: `${object.label}: not drawn (${entry.error}).`,
      spec: 'clip',
    });
  }
  const capped = entry.drawn < entry.slices;
  // `uncut` is on the solver's grid (checked apart when capped).
  for (const i of entry.uncut) {
    diagnostics.push({
      severity: 'warning',
      message:
        `${object.label}: clip[${i}] leaves a hole inside a single grid triangle; ` +
        'Solstice does not cut it (D10). Raise `slices`.',
      spec: 'clip',
      ...at(i),
    });
  }
  for (const i of entry.unchecked) {
    diagnostics.push({
      severity: 'info',
      message:
        `${object.label}: clip[${i}] may leave a hole inside a single solver grid triangle; ` +
        'whether Solstice cuts it (D10) cannot be checked at display resolution.',
      spec: 'clip',
      ...at(i),
    });
  }
  if (capped) {
    diagnostics.push({
      severity: 'info',
      message:
        `${object.label}: drawn with ${entry.drawn} slices instead of ${entry.slices} ` +
        `(display limit: ${MAX_DISPLAY_CELLS.toLocaleString('en')} cells).`,
      spec: 'quadrics-common-rules',
    });
  }
  return entry.mesh ? { mesh: entry.mesh, diagnostics } : { diagnostics };
}

/** A cuboid, cylinder or sphere: every parameter is a mesh input. */
function cachedSolid(object: SceneObject, make: () => Mesh): MeshResult {
  const entry = remember(JSON.stringify(object.params), () => ({
    mesh: make(),
    slices: 0,
    drawn: 0,
    uncut: [],
    unchecked: [],
  }));
  if (entry.error !== undefined) throw new Error(entry.error);
  return entry.mesh ? { mesh: entry.mesh, diagnostics: [] } : none;
}

const none: MeshResult = { diagnostics: [] };

/** Mesh of a supported object (none when unsupported, invalid or STL), with meshing diagnostics. */
export function meshOf(object: SceneObject): MeshResult {
  const params = object.params;
  if (!params) return none;
  const n = (k: string) => Number(params[k]);
  switch (params.shape) {
    case 'cuboid':
      return cachedSolid(object, () => meshCuboid(params.size as [number, number, number]));
    case 'cylinder':
      return cachedSolid(object, () =>
        meshCylinder({
          radius: n('radius'),
          height: n('height'),
          slices: n('slices'),
          stacks: n('stacks'),
        }),
      );
    case 'sphere':
      return cachedSolid(object, () =>
        meshSphere({ radius: n('radius'), slices: n('slices'), stacks: n('stacks') }),
      );
    case 'stl':
      return none; // loaded asynchronously, see app/store.ts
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
        : none;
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

/** The three.js geometry of each mesh and its number of users: identical objects share one. */
const geometries = new WeakMap<Mesh, { geometry: BufferGeometry; users: number }>();

function sharedEntry(mesh: Mesh) {
  let entry = geometries.get(mesh);
  if (!entry) {
    entry = { geometry: toBufferGeometry(mesh), users: 0 };
    geometries.set(mesh, entry);
  }
  return entry;
}

/** The geometry of `mesh`, built once. Held with `holdGeometry` while drawn. */
export const sharedGeometry = (mesh: Mesh): BufferGeometry => sharedEntry(mesh).geometry;

/**
 * Count one more user of the geometry of `mesh`; the returned function
 * releases it. The last release frees its GPU buffers, which three.js
 * uploads again if the geometry is drawn later.
 */
export function holdGeometry(mesh: Mesh): () => void {
  const entry = sharedEntry(mesh);
  entry.users++;
  return () => {
    entry.users--;
    if (entry.users === 0) entry.geometry.dispose();
  };
}
