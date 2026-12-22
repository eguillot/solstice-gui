import { useEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry } from 'three';
import { useAppStore } from '../app/storeContext';
import { RAY_COLORS, rayLines } from './rays';

function Lines({ positions, color }: { positions: Float32Array; color: string }) {
  const geometry = useMemo(
    () => new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3)),
    [positions],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color={color} />
    </lineSegments>
  );
}

/**
 * Sunlight, normal, reflected ray and target of every oriented pivot, one
 * draw call per kind however many heliostats. `size`: the scene's diagonal.
 */
export function PivotRays({ size }: { size: number }) {
  const aims = useAppStore((s) => s.file?.pivots.aims);
  const lines = useMemo(() => rayLines(aims ?? [], size), [aims, size]);
  if (!aims?.length) return null;
  return (
    <>
      <Lines positions={lines.sunlight} color={RAY_COLORS.sunlight} />
      <Lines positions={lines.reflected} color={RAY_COLORS.reflected} />
      <Lines positions={lines.normal} color={RAY_COLORS.normal} />
      <Lines positions={lines.target} color={RAY_COLORS.target} />
    </>
  );
}
