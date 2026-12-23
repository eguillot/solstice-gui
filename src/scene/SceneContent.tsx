import { useEffect, useMemo, useRef } from 'react';
import {
  BackSide,
  FrontSide,
  Matrix4,
  MeshBasicMaterial,
  OctahedronGeometry,
  Vector3,
  type Material,
  type Mesh,
} from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useAppStore } from '../app/storeContext';
import { multiply, toMatrix4Array, type Mat34 } from '../geometry/transform';
import type { SceneAnchor, SceneEntity, SceneObject } from '../model/scene';
import { holdGeometry, meshOf, sharedGeometry } from './buffers';
import { clickTarget } from './pick';
import { ANCHOR_COLOR, BACK_TINT, LOOKS, SELECTED } from './materials';

const toMatrix = (m: Mat34) => new Matrix4().fromArray(toMatrix4Array(m));

/** True when `id` is the selection or lies under it in the tree. */
function isSelected(id: string, selection: string | null): boolean {
  return selection !== null && (id === selection || id.startsWith(`${selection}/`));
}

/**
 * Ref of an object's material: frees it when the object goes. The mesh's
 * `dispose={null}`, which keeps the shared geometry, also covers its children.
 */
const freeMaterial = (material: Material | null) => () => material?.dispose();

function ObjectMesh({ object, showBack }: { object: SceneObject; showBack: boolean }) {
  const select = useAppStore((s) => s.select);
  const selected = useAppStore((s) => isSelected(object.id, s.selection));
  const stl = useAppStore((s) =>
    object.params?.shape === 'stl' ? s.file?.stl.get(String(object.params.path)) : undefined,
  );

  const report = useAppStore((s) => s.reportMeshDiagnostics);
  const { params, clips } = object;
  // An edit rebuilds the model, so `params` is new each time; the mesh comes
  // from a cache keyed by its values, and the geometry follows the mesh.
  const built = useMemo(() => {
    if (!params) return { diagnostics: [] };
    if (params.shape === 'stl')
      return { mesh: stl?.status === 'ok' ? stl.mesh : undefined, diagnostics: [] };
    return meshOf({ ...object, params, ...(clips ? { clips } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `object` identity is not a mesh input
  }, [params, clips, stl]);
  const { mesh } = built;
  const geometry = useMemo(() => (mesh ? sharedGeometry(mesh) : undefined), [mesh]);
  useEffect(() => (mesh ? holdGeometry(mesh) : undefined), [mesh]);
  useEffect(() => {
    report(object.id, built.diagnostics);
    return () => report(object.id, []); // removed or re-meshed: drop its diagnostics
  }, [report, object.id, built]);

  const matrix = useMemo(() => toMatrix(object.transform), [object.transform]);
  if (!geometry) return null;

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    select(clickTarget(e.intersections, object.id));
  };
  // Solstice front side = clockwise triangles = three.js BackSide.
  const sides = [
    { side: BackSide, look: LOOKS[object.front], tint: undefined },
    { side: FrontSide, look: LOOKS[object.back], tint: showBack ? BACK_TINT : undefined },
  ] as const;

  return (
    <group matrix={matrix} matrixAutoUpdate={false} userData={{ nodeId: object.id }}>
      {sides.map(({ side, look, tint }) => (
        <mesh key={side} geometry={geometry} onClick={onClick} dispose={null}>
          <meshStandardMaterial
            ref={freeMaterial}
            side={side}
            color={tint ?? look.color}
            metalness={look.metalness}
            roughness={look.roughness}
            transparent={look.opacity < 1}
            opacity={look.opacity}
            depthWrite={look.opacity >= 1}
            wireframe={look.wireframe ?? false}
            emissive={selected ? SELECTED : '#000000'}
            emissiveIntensity={selected ? 0.55 : 0}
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
const markerLook = (color: string) =>
  new MeshBasicMaterial({ color, depthTest: false, transparent: true });
const markerMaterial = markerLook(ANCHOR_COLOR);
const markerSelected = markerLook(SELECTED);

/** Anchor marker: an octahedron of constant screen size, selectable. */
function AnchorMarker({ anchor }: { anchor: SceneAnchor }) {
  const select = useAppStore((s) => s.select);
  const selected = useAppStore((s) => isSelected(anchor.id, s.selection));
  const ref = useRef<Mesh>(null);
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
      material={selected ? markerSelected : markerMaterial}
      position={anchor.position}
      renderOrder={10}
      userData={{ nodeId: anchor.id, anchor: true }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        select(anchor.id);
      }}
      dispose={null} // shared geometry and materials: never disposed with one marker
    />
  );
}

interface GroupProps {
  entity: SceneEntity;
  showBack: boolean;
  showAnchors: boolean;
  /** Pivot transforms by entity id (spec: solstice-format.md#pivots). */
  poses: ReadonlyMap<string, Mat34>;
}

function EntityGroup({ entity, showBack, showAnchors, poses }: GroupProps) {
  const pose = poses.get(entity.id);
  // The pivot turns the entity's content after its own transform ([ANIM] compose_node_transform_R).
  const matrix = useMemo(
    () => toMatrix(pose ? multiply(entity.transform, pose) : entity.transform),
    [entity.transform, pose],
  );
  return (
    <group matrix={matrix} matrixAutoUpdate={false} userData={{ nodeId: entity.id }}>
      {entity.objects.map((o) => (
        <ObjectMesh key={o.id} object={o} showBack={showBack} />
      ))}
      {showAnchors && entity.anchors.map((a) => <AnchorMarker key={a.id} anchor={a} />)}
      {entity.children.map((c) => (
        <EntityGroup
          key={c.id}
          entity={c}
          showBack={showBack}
          showAnchors={showAnchors}
          poses={poses}
        />
      ))}
    </group>
  );
}

export function SceneContent({ showBack, showAnchors }: Omit<GroupProps, 'entity' | 'poses'>) {
  const roots = useAppStore((s) => s.file?.scene.roots);
  const poses = useAppStore((s) => s.file?.pivots.poses);
  if (!roots || !poses) return null;
  return (
    <>
      {roots.map((e) => (
        <EntityGroup
          key={e.id}
          entity={e}
          showBack={showBack}
          showAnchors={showAnchors}
          poses={poses}
        />
      ))}
    </>
  );
}
