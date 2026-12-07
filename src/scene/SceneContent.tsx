import { useEffect, useMemo } from 'react';
import { BackSide, FrontSide, Matrix4, type BufferGeometry } from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { useAppStore } from '../app/store';
import { toMatrix4Array, type Mat34 } from '../geometry/transform';
import type { SceneEntity, SceneObject } from '../model/scene';
import { meshOf, toBufferGeometry } from './buffers';
import { BACK_TINT, LOOKS, SELECTED } from './materials';

const toMatrix = (m: Mat34) => new Matrix4().fromArray(toMatrix4Array(m));

/** True when `id` is the selection or lies under it in the tree. */
function isSelected(id: string, selection: string | null): boolean {
  return selection !== null && (id === selection || id.startsWith(`${selection}/`));
}

function ObjectMesh({ object, showBack }: { object: SceneObject; showBack: boolean }) {
  const select = useAppStore((s) => s.select);
  const selected = useAppStore((s) => isSelected(object.id, s.selection));
  const stl = useAppStore((s) =>
    object.params?.shape === 'stl' ? s.file?.stl.get(String(object.params.path)) : undefined,
  );

  const report = useAppStore((s) => s.reportMeshDiagnostics);
  const { params, clips } = object;
  // Depends on the shape only: when M3 rebuilds the model on each edit, the
  // geometry should be rebuilt for the edited objects only (stable params).
  const built = useMemo(() => {
    if (!params) return { diagnostics: [] };
    if (params.shape === 'stl')
      return { mesh: stl?.status === 'ok' ? stl.mesh : undefined, diagnostics: [] };
    return meshOf({ ...object, params, ...(clips ? { clips } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `object` identity is not a mesh input
  }, [params, clips, stl]);
  const geometry: BufferGeometry | undefined = useMemo(
    () => (built.mesh ? toBufferGeometry(built.mesh) : undefined),
    [built],
  );
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => {
    report(object.id, built.diagnostics);
    return () => report(object.id, []); // removed or re-meshed: drop its diagnostics
  }, [report, object.id, built]);

  const matrix = useMemo(() => toMatrix(object.transform), [object.transform]);
  if (!geometry) return null;

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    select(object.id);
  };
  // Solstice front side = clockwise triangles = three.js BackSide.
  const sides = [
    { side: BackSide, look: LOOKS[object.front], tint: undefined },
    { side: FrontSide, look: LOOKS[object.back], tint: showBack ? BACK_TINT : undefined },
  ] as const;

  return (
    <group matrix={matrix} matrixAutoUpdate={false} userData={{ nodeId: object.id }}>
      {sides.map(({ side, look, tint }) => (
        <mesh key={side} geometry={geometry} onClick={onClick}>
          <meshStandardMaterial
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

function EntityGroup({ entity, showBack }: { entity: SceneEntity; showBack: boolean }) {
  const matrix = useMemo(() => toMatrix(entity.transform), [entity.transform]);
  return (
    <group matrix={matrix} matrixAutoUpdate={false} userData={{ nodeId: entity.id }}>
      {entity.objects.map((o) => (
        <ObjectMesh key={o.id} object={o} showBack={showBack} />
      ))}
      {entity.children.map((c) => (
        <EntityGroup key={c.id} entity={c} showBack={showBack} />
      ))}
    </group>
  );
}

export function SceneContent({ showBack }: { showBack: boolean }) {
  const roots = useAppStore((s) => s.file?.scene.roots);
  if (!roots) return null;
  return (
    <>
      {roots.map((e) => (
        <EntityGroup key={e.id} entity={e} showBack={showBack} />
      ))}
    </>
  );
}
