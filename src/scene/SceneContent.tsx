import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import {
  BackSide,
  Color,
  FrontSide,
  Matrix4,
  MeshBasicMaterial,
  OctahedronGeometry,
  Vector3,
  type Group,
  type Material,
  type Mesh as ThreeMesh,
} from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { selectedOf } from '../app/store';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { useTheme } from '../app/theme';
import type { Mesh } from '../geometry/mesh';
import { toMatrix4Array, type Mat34 } from '../geometry/transform';
import type { SceneAnchor, SceneObject } from '../model/scene';
import { isBatchable, isSelected, ObjectBatches, type BatchItem, type Off } from './batches';
import { holdGeometry, meshOf, sharedGeometry, type MeshResult } from './buffers';
import { offStates } from './offStates';
import { addsTo, clickTarget, endsDrag } from './pick';
import { objectsOf, placeScene, type PlacedAnchors } from './placement';
import { ShapeSelect, type ShapeTool } from './ShapeSelect';
import { SCENE_COLORS, SURFACES, useSceneColors, type SceneColors } from './colors';

const toMatrix = (m: Mat34) => new Matrix4().fromArray(toMatrix4Array(m));

/**
 * Ref of an object's material: frees it when the object goes. The mesh's
 * `dispose={null}`, which keeps the shared geometry, also covers its children.
 */
const freeMaterial = (material: Material | null) => () => material?.dispose();

/** What a click on a node of the view does: nothing at the end of a drag. */
function useClick() {
  const store = useAppStoreApi();
  return (e: ThreeEvent<MouseEvent>, id: string) => {
    if (endsDrag(e)) return;
    e.stopPropagation();
    const { picking, toggle, select } = store.getState();
    if (picking || addsTo(e.nativeEvent)) toggle(id);
    else select(id);
  };
}

/** The opaque objects, in a few draw calls however many they are. */
function Batches({ items, showBack }: { items: readonly BatchItem[]; showBack: boolean }) {
  const click = useClick();
  const selection = useAppStore(selectedOf);
  const invalidate = useThree((s) => s.invalidate);
  const colors = useSceneColors();
  const group = useRef<Group>(null);
  const batches = useRef<ObjectBatches | null>(null);
  // The batches are not React's: each effect below applies one input to them.
  useLayoutEffect(() => {
    if (!group.current) return undefined;
    const made = new ObjectBatches(group.current);
    batches.current = made;
    return () => {
      made.dispose();
      batches.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    batches.current?.update(items);
    invalidate();
  }, [items, invalidate]);
  useLayoutEffect(() => {
    batches.current?.select(selection);
    invalidate();
  }, [selection, invalidate]);
  useLayoutEffect(() => {
    batches.current?.paint(colors, showBack);
    invalidate();
  }, [colors, showBack, invalidate]);

  return (
    <group
      ref={group}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        const id = batches.current?.idAt(e.object, e.batchId ?? e.instanceId);
        if (id !== undefined) click(e, clickTarget(e.intersections, id));
      }}
    />
  );
}

/** The colour of a side, as the batches' shader mixes it when selected. */
const shown = (color: string, off: Off | undefined, selected: boolean, colors: SceneColors) =>
  new Color(color)
    .lerp(new Color(colors.off[off ?? 'disabled']), off ? colors.offMix : 0)
    .lerp(new Color(colors.selected), selected ? colors.selectedMix : 0);

interface ObjectMeshProps {
  object: SceneObject;
  mesh: Mesh;
  world: Mat34;
  off?: Off | undefined;
  showBack: boolean;
}

/** An object with a transparent or wireframe side, drawn alone. */
function ObjectMesh({ object, mesh, world, off, showBack }: ObjectMeshProps) {
  const click = useClick();
  const selected = useAppStore((s) => isSelected(object.id, selectedOf(s)));
  const colors = useSceneColors();
  const geometry = useMemo(() => sharedGeometry(mesh), [mesh]);
  useEffect(() => holdGeometry(mesh), [mesh]);
  const matrix = useMemo(() => toMatrix(world), [world]);

  const onClick = (e: ThreeEvent<MouseEvent>) => click(e, clickTarget(e.intersections, object.id));
  // Solstice front side = clockwise triangles = three.js BackSide.
  const sides = [
    { side: BackSide, kind: object.front, tint: undefined },
    { side: FrontSide, kind: object.back, tint: showBack ? colors.backTint : undefined },
  ] as const;

  return (
    <group matrix={matrix} matrixAutoUpdate={false}>
      {sides
        .map(({ side, kind, tint }) => ({ side, tint, ...colors.looks[kind], ...SURFACES[kind] }))
        .map((look) => (
          <mesh key={look.side} geometry={geometry} onClick={onClick} dispose={null}>
            <meshStandardMaterial
              ref={freeMaterial}
              side={look.side}
              color={shown(look.tint ?? look.color, off, selected, colors)}
              metalness={look.metalness}
              roughness={look.roughness}
              transparent={look.opacity < 1}
              opacity={look.opacity}
              depthWrite={look.opacity >= 1}
              wireframe={look.wireframe ?? false}
              emissive={selected ? colors.selected : '#000000'}
              emissiveIntensity={selected ? colors.selectedGlow : 0}
            />
          </mesh>
        ))}
    </group>
  );
}

/** Marker height as a fraction of the distance to the camera (about 10 px). */
const ANCHOR_SCREEN_SIZE = 0.012;
const worldPos = new Vector3();
/** Shared by every marker: a field of 1 000 heliostats has 1 000 anchors. */
const markerGeometry = new OctahedronGeometry(0.5);
const markers = ({ anchor, selected }: SceneColors) => {
  const look = (color: string) =>
    new MeshBasicMaterial({ color, depthTest: false, transparent: true });
  return { idle: look(anchor), selected: look(selected) };
};
const markerLooks = {
  dark: markers(SCENE_COLORS.dark),
  light: markers(SCENE_COLORS.light),
};

/** Anchor marker: an octahedron of constant screen size, selectable. */
function AnchorMarker({ anchor }: { anchor: SceneAnchor }) {
  const click = useClick();
  const selected = useAppStore((s) => isSelected(anchor.id, selectedOf(s)));
  const looks = markerLooks[useTheme()];
  const ref = useRef<ThreeMesh>(null);
  useFrame(({ camera }) => {
    const mesh = ref.current;
    if (!mesh) return;
    // Solstice transforms are rigid (no scale): world distance = marker scale.
    mesh.getWorldPosition(worldPos);
    mesh.scale.setScalar(worldPos.distanceTo(camera.position) * ANCHOR_SCREEN_SIZE);
  });
  return (
    <mesh
      ref={ref}
      geometry={markerGeometry}
      material={selected ? looks.selected : looks.idle}
      position={anchor.position}
      renderOrder={10}
      userData={{ nodeId: anchor.id, anchor: true }}
      onClick={(e: ThreeEvent<MouseEvent>) => click(e, anchor.id)}
      dispose={null} // shared geometry and materials: never disposed with one marker
    />
  );
}

/** The markers of an entity's anchors, in its frame. */
function AnchorGroup({ anchors, world }: PlacedAnchors) {
  const matrix = useMemo(() => toMatrix(world), [world]);
  return (
    <group matrix={matrix} matrixAutoUpdate={false}>
      {anchors.map((a) => (
        <AnchorMarker key={a.id} anchor={a} />
      ))}
    </group>
  );
}

/**
 * The mesh of every object, by id, from the cache of `meshOf`; what meshing
 * finds goes to the diagnostics.
 */
function useMeshes(objects: readonly SceneObject[]): ReadonlyMap<string, MeshResult> {
  const stl = useAppStore((s) => s.file?.stl);
  const report = useAppStore((s) => s.reportMeshDiagnostics);
  const built = useMemo(
    () =>
      new Map(
        objects.map((o): [string, MeshResult] => {
          if (o.params?.shape !== 'stl') return [o.id, meshOf(o)];
          const entry = stl?.get(String(o.params.path));
          return [
            o.id,
            { diagnostics: [], ...(entry?.status === 'ok' ? { mesh: entry.mesh } : {}) },
          ];
        }),
      ),
    [objects, stl],
  );
  useEffect(() => {
    const found = [...built].filter(([, { diagnostics }]) => diagnostics.length > 0);
    for (const [id, { diagnostics }] of found) report(id, diagnostics);
    // Removed or meshed again: drop them. The store applies both in one update.
    return () => {
      for (const [id] of found) report(id, []);
    };
  }, [built, report]);
  return built;
}

interface SceneContentProps {
  showBack: boolean;
  showAnchors: boolean;
  /** How to select several heliostats; absent when one is not at it. */
  tool?: ShapeTool | undefined;
  outline: RefObject<SVGPolygonElement | null>;
}

export function SceneContent({ showBack, showAnchors, tool, outline }: SceneContentProps) {
  const roots = useAppStore((s) => s.file?.scene.roots);
  const poses = useAppStore((s) => s.file?.pivots.poses);
  const placement = useMemo(
    () => placeScene(roots ?? [], poses ?? new Map<string, Mat34>()),
    [roots, poses],
  );
  // The sun turns the pivots: other places, same objects and meshes.
  const objects = useMemo(() => objectsOf(roots ?? []), [roots]);
  const meshes = useMeshes(objects);
  const field = useAppStore((s) => s.file?.field);
  const offOf = useMemo(() => offStates(field?.list ?? []), [field]);
  const { together, alone } = useMemo(() => {
    const together: BatchItem[] = [];
    const alone: Omit<ObjectMeshProps, 'showBack'>[] = [];
    for (const { object, world } of placement.objects) {
      const mesh = meshes.get(object.id)?.mesh;
      if (!mesh) continue;
      const { id, front, back } = object;
      const off = offOf(id);
      if (isBatchable(object)) together.push({ id, mesh, world, front, back, off });
      else alone.push({ object, mesh, world, off });
    }
    return { together, alone };
  }, [placement, meshes, offOf]);
  const items = useMemo(
    () => [
      ...together,
      ...alone.map(({ object, mesh, world }) => ({ id: object.id, mesh, world })),
    ],
    [together, alone],
  );
  return (
    <>
      {tool && <ShapeSelect items={items} tool={tool} outline={outline} />}
      <Batches items={together} showBack={showBack} />
      {alone.map((o) => (
        <ObjectMesh key={o.object.id} {...o} showBack={showBack} />
      ))}
      {showAnchors && placement.anchors.map((a) => <AnchorGroup key={a.id} {...a} />)}
    </>
  );
}
