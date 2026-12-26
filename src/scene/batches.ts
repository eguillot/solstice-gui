import {
  BatchedMesh,
  Color,
  DoubleSide,
  Matrix4,
  MeshStandardMaterial,
  type Object3D,
} from 'three';
import type { Mesh } from '../geometry/mesh';
import { toMatrix4Array, type Mat34 } from '../geometry/transform';
import type { MaterialKind, SceneObject } from '../model/scene';
import { toBufferGeometry } from './buffers';
import { SCENE_COLORS, SURFACES, type SceneColors } from './colors';

/** An object to draw, in the world frame. */
export interface BatchItem {
  id: string;
  mesh: Mesh;
  world: Mat34;
  front: MaterialKind;
  back: MaterialKind;
}

/**
 * Whether an object can be drawn with others. Transparent sides need their own
 * place in the drawing order, and wireframes a mode of their own.
 */
export const isBatchable = ({ front, back }: Pick<SceneObject, 'front' | 'back'>): boolean =>
  [SURFACES[front], SURFACES[back]].every((s) => s.opacity >= 1 && !s.wireframe);

/** True when `id` is the selection or lies under it in the tree. */
export function isSelected(id: string, selection: string | null): boolean {
  return selection !== null && (id === selection || id.startsWith(`${selection}/`));
}

/** Vertices of a batch, unless one mesh alone has more: keeps its buffers at a size any GPU takes. */
export const MAX_BATCH_VERTICES = 5_000_000;

/** Vertices of the flat-shaded geometry: three per triangle. */
const flatVertices = (mesh: Mesh) => mesh.indices.length;

/**
 * The items in the groups drawn together: same front and back materials, and
 * at most `maxVertices` counting each mesh once. Keeps their order.
 */
export function groupItems(
  items: readonly BatchItem[],
  maxVertices = MAX_BATCH_VERTICES,
): Map<string, BatchItem[]> {
  const groups = new Map<string, BatchItem[]>();
  const open = new Map<string, { part: number; vertices: number; meshes: Set<Mesh> }>();
  for (const item of items) {
    const look = `${item.front}|${item.back}`;
    let state = open.get(look);
    const added = state?.meshes.has(item.mesh) ? 0 : flatVertices(item.mesh);
    if (!state || (added > 0 && state.vertices > 0 && state.vertices + added > maxVertices)) {
      state = { part: (state?.part ?? -1) + 1, vertices: 0, meshes: new Set() };
      open.set(look, state);
    }
    if (!state.meshes.has(item.mesh)) {
      state.meshes.add(item.mesh);
      state.vertices += flatVertices(item.mesh);
    }
    const key = `${look}|${state.part}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/**
 * One material for both sides of a surface. Solstice's front side is made of
 * clockwise triangles, which WebGL calls back-facing: the material's own
 * parameters are the front's, and `gl_FrontFacing` picks the back's.
 * spec: solstice-format.md#front-side-and-winding-for-the-viewer
 * The colour of an instance is its selection: white, or black when selected.
 */
function twoSidedMaterial(front: MaterialKind, back: MaterialKind) {
  const uniforms = {
    backColor: { value: new Color() },
    backMetalness: { value: 0 },
    backRoughness: { value: 0 },
    selectedColor: { value: new Color() },
    selectedMix: { value: 0 },
  };
  const material = new MeshStandardMaterial({ side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const after = (chunk: string, code: string) => {
      shader.fragmentShader = shader.fragmentShader.replace(chunk, `${chunk}\n${code}`);
    };
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `if ( gl_FrontFacing ) diffuseColor.rgb = backColor;
      float selected = 1.0 - vColor.r;
      diffuseColor.rgb = mix( diffuseColor.rgb, selectedColor, selectedMix * selected );
      totalEmissiveRadiance *= selected;`,
    );
    after(
      '#include <roughnessmap_fragment>',
      'if ( gl_FrontFacing ) roughnessFactor = backRoughness;',
    );
    after(
      '#include <metalnessmap_fragment>',
      'if ( gl_FrontFacing ) metalnessFactor = backMetalness;',
    );
    after(
      '#include <color_pars_fragment>',
      'uniform vec3 backColor;\nuniform float backMetalness;\nuniform float backRoughness;\nuniform vec3 selectedColor;\nuniform float selectedMix;',
    );
  };
  /** Only values change: neither the shader nor the buffers are built again. */
  const paint = (colors: SceneColors, tintBack: boolean) => {
    const [ahead, behind] = [colors.looks[front], colors.looks[back]];
    material.color.set(ahead.color);
    material.metalness = ahead.metalness;
    material.roughness = ahead.roughness;
    uniforms.backColor.value.set(tintBack ? colors.backTint : behind.color);
    uniforms.backMetalness.value = behind.metalness;
    uniforms.backRoughness.value = behind.roughness;
    uniforms.selectedColor.value.set(colors.selected);
    uniforms.selectedMix.value = colors.selectedMix;
    material.emissive.set(colors.selected);
    material.emissiveIntensity = colors.selectedGlow;
  };
  return { material, paint };
}

const IDLE = new Color(1, 1, 1);
const PICKED = new Color(0, 0, 0);
const matrix = new Matrix4();

/** Room for a mesh in the buffers of a batch: `vertices` is what it can hold. */
interface Slot {
  geometry: number;
  vertices: number;
}

/** Objects of the same front and back materials, drawn in one call. */
class Batch {
  readonly object: BatchedMesh;
  readonly paint: (colors: SceneColors, tintBack: boolean) => void;
  /** Object, mesh, place and mark of each instance, whose id is its rank in the file. */
  private items: readonly BatchItem[] = [];
  private readonly picked: boolean[] = [];
  /** Where each mesh is. One no longer drawn stays until its room is needed. */
  private readonly slots = new Map<Mesh, Slot>();
  private freeVertices: number;
  private readonly capacity: number;

  constructor(items: readonly BatchItem[]) {
    const [first] = items;
    if (!first) throw new Error('empty batch');
    const sizes = [...new Set(items.map((i) => i.mesh))].map(flatVertices);
    // Spare room, for objects changed or added later: a few, or the largest one again.
    const used = sizes.reduce((sum, n) => sum + n, 0);
    const largest = sizes.reduce((max, n) => Math.max(max, n), 0);
    this.capacity = used + Math.max(largest, Math.ceil(used / 8));
    this.freeVertices = this.capacity;
    const { material, paint } = twoSidedMaterial(first.front, first.back);
    this.paint = paint;
    this.object = new BatchedMesh(items.length, this.capacity, 0, material);
    // The file's order, as when each object was drawn alone.
    this.object.sortObjects = false;
    this.update(items);
    // three.js sends new buffers whole, but keeps the ranges noted so far: the
    // first edit would send everything again.
    for (const attribute of Object.values(this.object.geometry.attributes))
      if ('clearUpdateRanges' in attribute) attribute.clearUpdateRanges();
  }

  /**
   * Draws `items` by changing only the buffers of the meshes that are new and
   * the matrices of the objects that moved. False, with nothing changed, when
   * the new meshes do not fit, or fill little of the buffers (another scene):
   * the batch is then to be built again.
   */
  update(items: readonly BatchItem[]): boolean {
    const meshes = new Set(items.map((i) => i.mesh));
    let vertices = 0;
    for (const mesh of meshes) vertices += flatVertices(mesh);
    if (vertices * 4 < this.capacity || !this.store(meshes)) return false;
    this.resize(items.length);
    let changed = items.length !== this.items.length;
    items.forEach(({ mesh, world }, i) => {
      const before = this.items[i];
      if (mesh !== before?.mesh) {
        this.object.setGeometryIdAt(i, this.slots.get(mesh)?.geometry ?? 0);
        changed = true;
      }
      if (!before || world.some((v, k) => v !== before.world[k])) {
        this.object.setMatrixAt(i, matrix.fromArray(toMatrix4Array(world)));
        changed = true;
      }
    });
    this.items = items;
    if (changed) {
      // Measured again when needed: three.js keeps the ones of the first positions.
      this.object.boundingBox = null;
      this.object.boundingSphere = null;
    }
    return true;
  }

  /** Give a slot to each of `meshes`: one no longer used and large enough, else free room. */
  private store(meshes: ReadonlySet<Mesh>): boolean {
    const added = [...meshes]
      .filter((mesh) => !this.slots.has(mesh))
      .sort((a, b) => flatVertices(b) - flatVertices(a));
    if (added.length === 0) return true;
    const unused = [...this.slots]
      .filter(([mesh]) => !meshes.has(mesh))
      .sort(([, a], [, b]) => a.vertices - b.vertices);
    let free = this.freeVertices;
    const plan = added.map((mesh) => {
      const size = flatVertices(mesh);
      const i = unused.findIndex(([, slot]) => slot.vertices >= size);
      if (i < 0) free -= size;
      return { mesh, reused: i < 0 ? undefined : unused.splice(i, 1)[0] };
    });
    if (free < 0) return false;
    this.freeVertices = free;
    for (const { mesh, reused } of plan) {
      const geometry = toBufferGeometry(mesh);
      if (reused) {
        const [old, slot] = reused;
        this.object.setGeometryAt(slot.geometry, geometry); // copies it
        this.slots.delete(old);
        this.slots.set(mesh, slot);
      } else {
        const id = this.object.addGeometry(geometry);
        this.slots.set(mesh, { geometry: id, vertices: flatVertices(mesh) });
      }
      geometry.dispose();
    }
    return true;
  }

  /** As many instances as objects. three.js gives the ids in order, the last ones freed first. */
  private resize(count: number): void {
    while (this.picked.length > count) {
      this.picked.pop();
      this.object.deleteInstance(this.picked.length);
    }
    if (count > this.object.maxInstanceCount) this.object.setInstanceCount(Math.ceil(count * 1.25));
    while (this.picked.length < count) {
      this.object.setColorAt(this.object.addInstance(0), IDLE);
      this.picked.push(false);
    }
  }

  select(selection: string | null): void {
    this.items.forEach(({ id }, i) => {
      const picked = isSelected(id, selection);
      if (picked === this.picked[i]) return;
      this.picked[i] = picked;
      this.object.setColorAt(i, picked ? PICKED : IDLE);
    });
  }

  idAt(instance: number): string | undefined {
    return this.items[instance]?.id;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.dispose();
    this.object.material.dispose();
  }
}

/**
 * The opaque objects of the scene, drawn in one call per pair of materials
 * instead of two per object (ADR 0009). Plain three.js, added to `parent`.
 */
export class ObjectBatches {
  private readonly batches = new Map<string, Batch>();
  private selection: string | null = null;
  private colors = SCENE_COLORS.dark;
  private tint = false;

  constructor(private readonly parent: Object3D) {}

  /** Draws `items`, changing only what is new since the last ones. */
  update(items: readonly BatchItem[]): void {
    const groups = groupItems(items);
    for (const [key, batch] of this.batches) {
      if (groups.has(key)) continue;
      batch.dispose();
      this.batches.delete(key);
    }
    for (const [key, group] of groups) {
      let batch = this.batches.get(key);
      if (!batch?.update(group)) {
        batch?.dispose();
        batch = new Batch(group);
        batch.paint(this.colors, this.tint);
        this.parent.add(batch.object);
        this.batches.set(key, batch);
      }
      batch.select(this.selection);
    }
  }

  select(selection: string | null): void {
    this.selection = selection;
    for (const batch of this.batches.values()) batch.select(selection);
  }

  /** The colours of a theme; `tintBack` shows back sides in one colour (makes inverted meshes obvious). */
  paint(colors: SceneColors, tintBack: boolean): void {
    this.colors = colors;
    this.tint = tintBack;
    for (const batch of this.batches.values()) batch.paint(colors, tintBack);
  }

  /** The id of a clicked instance: `object` and `batchId` of a three.js intersection. */
  idAt(object: Object3D, instance: number | undefined): string | undefined {
    if (instance === undefined) return undefined;
    for (const batch of this.batches.values())
      if (batch.object === object) return batch.idAt(instance);
    return undefined;
  }

  dispose(): void {
    for (const batch of this.batches.values()) batch.dispose();
    this.batches.clear();
  }
}
