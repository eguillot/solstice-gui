import {
  BatchedMesh,
  BufferAttribute,
  Color,
  DoubleSide,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type BufferGeometry,
  type Object3D,
} from 'three';
import type { Mesh } from '../geometry/mesh';
import { toMatrix4Array, type Mat34 } from '../geometry/transform';
import type { MaterialKind, SceneObject } from '../model/scene';
import { holderIn } from '../model/holder';
import { toBufferGeometry } from './buffers';
import { SCENE_COLORS, SURFACES, type SceneColors } from './colors';

/** An object to draw, in the world frame. */
export interface BatchItem {
  id: string;
  mesh: Mesh;
  world: Mat34;
  front: MaterialKind;
  back: MaterialKind;
  /** State of the heliostat it is part of, when that one is off. */
  off?: Off | undefined;
}

export type Off = keyof SceneColors['off'];

/**
 * Whether an object can be drawn with others. Transparent sides need their own
 * place in the drawing order, and wireframes a mode of their own.
 */
export const isBatchable = ({ front, back }: Pick<SceneObject, 'front' | 'back'>): boolean =>
  [SURFACES[front], SURFACES[back]].every((s) => s.opacity >= 1 && !s.wireframe);

/** What is selected: a node, or several heliostats. */
export type Selected = string | null | ReadonlySet<string>;

/** True when `id` is selected or lies in the tree under what is. */
export function isSelected(id: string, selection: Selected): boolean {
  if (selection === null) return false;
  if (typeof selection !== 'string') return holderIn(selection, id) !== undefined;
  return id === selection || id.startsWith(`${selection}/`);
}

/** Vertices of a batch, unless one mesh alone has more: keeps its buffers at a size any GPU takes. */
export const MAX_BATCH_VERTICES = 5_000_000;

/** Vertices that merging may add, for all the repeats of the same meshes: 28 bytes each. */
export const MAX_REPEATED_VERTICES = 1_000_000;

/** Vertices of the flat-shaded geometry: three per triangle. */
const flatVertices = (mesh: Mesh) => mesh.indices.length;

/** Objects drawn in one call: all of the same mesh when `repeated`, else each with its own copy. */
export interface BatchGroup {
  repeated: boolean;
  items: BatchItem[];
}

/** A number for each mesh, to name its group. */
const meshNumbers = new WeakMap<Mesh, number>();
let lastMeshNumber = 0;
function meshNumber(mesh: Mesh): number {
  let number = meshNumbers.get(mesh);
  if (number === undefined) meshNumbers.set(mesh, (number = ++lastMeshNumber));
  return number;
}

/** The meshes too costly to copy for each object: the costliest, until the others fit `limit`. */
function heavyMeshes(items: readonly BatchItem[], limit: number): Set<string> {
  const added = new Map<string, number>();
  const seen = new Set<string>();
  let total = 0;
  for (const item of items) {
    const key = groupKey(item);
    if (seen.has(key)) {
      added.set(key, (added.get(key) ?? 0) + flatVertices(item.mesh));
      total += flatVertices(item.mesh);
    } else seen.add(key);
  }
  const heavy = new Set<string>();
  if (total <= limit) return heavy;
  for (const [key, vertices] of [...added].sort(([, a], [, b]) => b - a)) {
    if (total <= limit) break;
    heavy.add(key);
    total -= vertices;
  }
  return heavy;
}
const lookOf = ({ front, back }: BatchItem) => `${front}|${back}`;
const groupKey = (item: BatchItem) => `${lookOf(item)}|mesh ${meshNumber(item.mesh)}`;

/**
 * The items in the groups drawn together: same front and back materials, and
 * at most `maxVertices`. A mesh repeated so much that its copies would take too
 * much memory has a group of its own. Keeps their order.
 */
export function groupItems(
  items: readonly BatchItem[],
  maxVertices = MAX_BATCH_VERTICES,
  maxRepeated = MAX_REPEATED_VERTICES,
): Map<string, BatchGroup> {
  const groups = new Map<string, BatchGroup>();
  const open = new Map<string, { part: number; vertices: number }>();
  const heavy = heavyMeshes(items, maxRepeated);
  for (const item of items) {
    let key = groupKey(item);
    const repeated = heavy.has(key);
    if (!repeated) {
      const look = lookOf(item);
      const added = flatVertices(item.mesh);
      let state = open.get(look);
      if (!state || (state.vertices > 0 && state.vertices + added > maxVertices)) {
        state = { part: (state?.part ?? -1) + 1, vertices: 0 };
        open.set(look, state);
      }
      state.vertices += added;
      key = `${look}|${state.part}`;
    }
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { repeated, items: [item] });
  }
  return groups;
}

/**
 * One material for both sides of a surface. Solstice's front side is made of
 * clockwise triangles, which WebGL calls back-facing: the material's own
 * parameters are the front's, and `gl_FrontFacing` picks the back's.
 * spec: solstice-format.md#front-side-and-winding-for-the-viewer
 * The colour of an instance says what to mix in (`flagsOf`): white for nothing, without
 * red when selected, without green in standby, without blue when disabled.
 * In a `MergedBatch` each vertex tells its object (`objectIndex`), where
 * three.js counts the draws of a call: hence one draw for all of them.
 */
function twoSidedMaterial(front: MaterialKind, back: MaterialKind) {
  const uniforms = {
    backColor: { value: new Color() },
    backMetalness: { value: 0 },
    backRoughness: { value: 0 },
    selectedColor: { value: new Color() },
    selectedMix: { value: 0 },
    standbyColor: { value: new Color() },
    disabledColor: { value: new Color() },
    offMix: { value: 0 },
  };
  const material = new MeshStandardMaterial({ side: DoubleSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <batching_pars_vertex>',
      `#include <batching_pars_vertex>
      #ifdef USE_BATCHING
        attribute float objectIndex;
        #define getIndirectIndex( draw ) objectIndex
      #endif`,
    );
    const after = (chunk: string, code: string) => {
      shader.fragmentShader = shader.fragmentShader.replace(chunk, `${chunk}\n${code}`);
    };
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `if ( gl_FrontFacing ) diffuseColor.rgb = backColor;
      vec3 flags = 1.0 - vColor.rgb;
      float selected = flags.r;
      diffuseColor.rgb = mix( diffuseColor.rgb, standbyColor, offMix * flags.g );
      diffuseColor.rgb = mix( diffuseColor.rgb, disabledColor, offMix * flags.b );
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
      'uniform vec3 backColor;\nuniform float backMetalness;\nuniform float backRoughness;\nuniform vec3 selectedColor;\nuniform float selectedMix;\nuniform vec3 standbyColor;\nuniform vec3 disabledColor;\nuniform float offMix;',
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
    uniforms.standbyColor.value.set(colors.off.standby);
    uniforms.disabledColor.value.set(colors.off.disabled);
    uniforms.offMix.value = colors.offMix;
    material.emissive.set(colors.selected);
    material.emissiveIntensity = colors.selectedGlow;
  };
  return { material, paint };
}

const flags = new Color();
/** The colour of an instance, as the shader of `twoSidedMaterial` reads it. */
const flagsOf = ({ off }: BatchItem, picked: boolean) =>
  flags.setRGB(picked ? 0 : 1, off === 'standby' ? 0 : 1, off === 'disabled' ? 0 : 1);
const matrix = new Matrix4();

/** Objects of the same front and back materials, drawn in one call. */
interface Batch {
  readonly object: MergedMesh | InstancedMesh;
  readonly paint: (colors: SceneColors, tintBack: boolean) => void;
  /**
   * Draws `items` by changing only what is new. False, with nothing changed,
   * when they do not fit, or fill little of the buffers (another scene): the
   * batch is then to be built again.
   */
  update(items: readonly BatchItem[]): boolean;
  select(selection: Selected): void;
  /** The object of an instance of three.js. */
  idAt(instance: number): string | undefined;
  dispose(): void;
}

const sameWorld = (a: Mat34, b: Mat34) => a === b || a.every((v, k) => v === b[k]);

/** What three.js reads to draw a `BatchedMesh` (r187). Private: see ADR 0009. */
interface DrawList {
  _multiDrawStarts: Int32Array;
  _multiDrawCounts: Int32Array;
  _multiDrawCount: number;
}

/**
 * A `BatchedMesh` that draws ranges of its buffers holding many objects each,
 * instead of one range per object. Some GPUs, those of phones first, take one
 * draw for each range.
 */
export class MergedMesh extends BatchedMesh {
  drawRanges(ranges: readonly (readonly [start: number, count: number])[]): void {
    const list = this as unknown as DrawList;
    list._multiDrawStarts = Int32Array.from(ranges, ([start]) => start);
    list._multiDrawCounts = Int32Array.from(ranges, ([, count]) => count);
    list._multiDrawCount = ranges.length;
  }
  /** three.js would list one range per object here. */
  override onBeforeRender(): void {}
}

/** Room in the buffers of a `MergedBatch`, for the mesh of one object. */
interface Slot {
  geometry: number;
  start: number;
  /** What it can hold. */
  vertices: number;
}
/** An object in its slot. */
interface Placed {
  slot: Slot;
  instance: number;
  item: BatchItem;
  picked: boolean;
}

/** Each object has its own copy of its mesh, side by side in the buffers. */
class MergedBatch implements Batch {
  readonly object: MergedMesh;
  readonly paint: Batch['paint'];
  /** In the order of the file. */
  private placed: readonly Placed[] = [];
  /** Slots of objects no longer drawn. */
  private unused: readonly Slot[] = [];
  private readonly byInstance = new Map<number, Placed>();
  private freeVertices: number;
  private readonly capacity: number;

  constructor(items: readonly BatchItem[]) {
    const [first] = items;
    if (!first) throw new Error('empty batch');
    // Spare room, for objects changed or added later: a few, or the largest one again.
    let [used, largest] = [0, 0];
    for (const { mesh } of items) {
      used += flatVertices(mesh);
      largest = Math.max(largest, flatVertices(mesh));
    }
    this.capacity = used + Math.max(largest, Math.ceil(used / 8));
    this.freeVertices = this.capacity;
    const { material, paint } = twoSidedMaterial(first.front, first.back);
    this.paint = paint;
    this.object = new MergedMesh(items.length, this.capacity, 0, material);
    this.update(items);
    // three.js sends new buffers whole, but keeps the ranges noted so far: the
    // first edit would send everything again.
    for (const attribute of Object.values(this.object.geometry.attributes))
      if ('clearUpdateRanges' in attribute) attribute.clearUpdateRanges();
  }

  update(items: readonly BatchItem[]): boolean {
    let vertices = 0;
    for (const { mesh } of items) vertices += flatVertices(mesh);
    if (vertices * 4 < this.capacity) return false;

    // An object keeps the slot of its rank, or takes one with the same mesh.
    const next = items.map((item, i) => {
      const before = this.placed[i];
      return before?.item.mesh === item.mesh ? before : undefined;
    });
    const kept = new Set(next);
    const left = new Map<Mesh, Placed[]>();
    for (const before of this.placed) {
      if (kept.has(before)) continue;
      const same = left.get(before.item.mesh);
      if (same) same.push(before);
      else left.set(before.item.mesh, [before]);
    }
    items.forEach((item, i) => (next[i] ??= left.get(item.mesh)?.pop()));
    const gone = [...left.values()].flat();

    // The others: a slot no longer used and large enough, else free room.
    const unused = [...this.unused, ...gone.map((p) => p.slot)].sort(
      (a, b) => a.vertices - b.vertices,
    );
    const added = items.flatMap((item, i) => (next[i] ? [] : [{ item, i }]));
    if (unused.length > 0)
      added.sort((a, b) => flatVertices(b.item.mesh) - flatVertices(a.item.mesh));
    let free = this.freeVertices;
    const plan = added.map(({ item, i }) => {
      const size = flatVertices(item.mesh);
      const k = unused.findIndex((slot) => slot.vertices >= size);
      if (k < 0) free -= size;
      return { item, i, reused: k < 0 ? undefined : unused.splice(k, 1)[0] };
    });
    if (free < 0) return false;

    for (const { instance } of gone) {
      this.object.deleteInstance(instance);
      this.byInstance.delete(instance);
    }
    if (items.length > this.object.maxInstanceCount)
      this.object.setInstanceCount(Math.ceil(items.length * 1.25));
    this.unused = unused;
    const geometries = new Map<Mesh, BufferGeometry>();
    for (const { item, i, reused } of plan) {
      const placed = this.write(item, reused, geometries);
      next[i] = placed;
      this.byInstance.set(placed.instance, placed);
    }
    for (const geometry of geometries.values()) geometry.dispose();

    let moved = plan.length > 0 || gone.length > 0;
    this.placed = next.flatMap((placed, i) => {
      const item = items[i];
      if (!placed || !item) return [];
      if (!sameWorld(placed.item.world, item.world)) {
        this.move(placed.instance, item.world);
        moved = true;
      }
      const repaint = placed.item.off !== item.off;
      placed.item = item;
      if (repaint) this.object.setColorAt(placed.instance, flagsOf(item, placed.picked));
      return [placed];
    });
    if (plan.length > 0 || gone.length > 0) this.object.drawRanges(this.ranges());
    if (moved) {
      // Measured again when needed: three.js keeps the ones of the first positions.
      this.object.boundingBox = null;
      this.object.boundingSphere = null;
    }
    return true;
  }

  private move(instance: number, world: Mat34): void {
    this.object.setMatrixAt(instance, matrix.fromArray(toMatrix4Array(world)));
  }

  /** Copies the mesh of `item` to a slot, each vertex with the number of its object. */
  private write(
    item: BatchItem,
    reused: Slot | undefined,
    geometries: Map<Mesh, BufferGeometry>,
  ): Placed {
    const { mesh, world } = item;
    const size = flatVertices(mesh);
    let geometry = geometries.get(mesh);
    if (!geometry) {
      geometry = toBufferGeometry(mesh);
      geometry.setAttribute('objectIndex', new BufferAttribute(new Float32Array(size), 1));
      geometries.set(mesh, geometry);
    }
    // The vertices need the number of the instance, so it comes first; it gets
    // its geometry below.
    const instance = this.object.addInstance(0);
    (geometry.getAttribute('objectIndex').array as Float32Array).fill(instance);
    let slot = reused;
    if (slot) {
      this.object.setGeometryAt(slot.geometry, geometry); // copies it
    } else {
      const start = this.capacity - this.freeVertices;
      slot = { geometry: this.object.addGeometry(geometry), start, vertices: size };
      this.freeVertices -= size;
    }
    this.object.setGeometryIdAt(instance, slot.geometry);
    this.object.setColorAt(instance, flagsOf(item, false));
    this.move(instance, world);
    return { slot, instance, item, picked: false };
  }

  /** The parts of the buffers to draw: all, but the slots no longer used. */
  private ranges(): [number, number][] {
    const slots = this.placed.map((p) => p.slot).sort((a, b) => a.start - b.start);
    const ranges: [number, number][] = [];
    for (const { start, vertices } of slots) {
      const last = ranges.at(-1);
      // What a smaller mesh leaves of its slot is filled with empty triangles.
      if (last && last[0] + last[1] === start) last[1] += vertices;
      else ranges.push([start, vertices]);
    }
    return ranges;
  }

  select(selection: Selected): void {
    for (const placed of this.placed) {
      const picked = isSelected(placed.item.id, selection);
      if (picked === placed.picked) continue;
      placed.picked = picked;
      this.object.setColorAt(placed.instance, flagsOf(placed.item, picked));
    }
  }

  idAt(instance: number): string | undefined {
    return this.byInstance.get(instance)?.item.id;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.dispose();
    this.object.material.dispose();
  }
}

/** Many objects of the same mesh, stored once. */
class RepeatedBatch implements Batch {
  readonly object: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  readonly paint: Batch['paint'];
  private items: readonly BatchItem[] = [];
  private readonly capacity: number;

  constructor(items: readonly BatchItem[]) {
    const [first] = items;
    if (!first) throw new Error('empty batch');
    this.capacity = Math.ceil(items.length * 1.25);
    const { material, paint } = twoSidedMaterial(first.front, first.back);
    this.paint = paint;
    this.object = new InstancedMesh(toBufferGeometry(first.mesh), material, this.capacity);
    this.update(items);
    this.select(null);
  }

  update(items: readonly BatchItem[]): boolean {
    if (items.length > this.capacity) return false;
    items.forEach(({ world }, i) => {
      this.object.setMatrixAt(i, matrix.fromArray(toMatrix4Array(world)));
    });
    this.items = items;
    this.object.count = items.length;
    this.object.instanceMatrix.needsUpdate = true;
    this.object.boundingBox = null;
    this.object.boundingSphere = null;
    return true;
  }

  select(selection: Selected): void {
    this.items.forEach((item, i) =>
      this.object.setColorAt(i, flagsOf(item, isSelected(item.id, selection))),
    );
    if (this.object.instanceColor) this.object.instanceColor.needsUpdate = true;
  }

  idAt(instance: number): string | undefined {
    return this.items[instance]?.id;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.dispose();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

/**
 * The opaque objects of the scene, drawn in one call per pair of materials
 * instead of two per object (ADR 0009). Plain three.js, added to `parent`.
 */
export class ObjectBatches {
  private readonly batches = new Map<string, Batch>();
  private selection: Selected = null;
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
      if (!batch?.update(group.items)) {
        batch?.dispose();
        batch = group.repeated ? new RepeatedBatch(group.items) : new MergedBatch(group.items);
        batch.paint(this.colors, this.tint);
        this.parent.add(batch.object);
        this.batches.set(key, batch);
      }
      batch.select(this.selection);
    }
  }

  select(selection: Selected): void {
    this.selection = selection;
    for (const batch of this.batches.values()) batch.select(selection);
  }

  /** The colours of a theme; `tintBack` shows back sides in one colour (makes inverted meshes obvious). */
  paint(colors: SceneColors, tintBack: boolean): void {
    this.colors = colors;
    this.tint = tintBack;
    for (const batch of this.batches.values()) batch.paint(colors, tintBack);
  }

  /** The id of a clicked instance: `object`, and `batchId` or `instanceId`, of a three.js intersection. */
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
