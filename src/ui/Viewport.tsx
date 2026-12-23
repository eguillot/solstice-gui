import { Bounds, Grid, OrbitControls, useBounds } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Box3, DoubleSide, Vector3, type Group } from 'three';
import { sunDirection } from '../geometry/sun';
import { useAppStore } from '../app/storeContext';
import { needsFraming } from '../scene/framing';
import { PivotRays } from '../scene/PivotRays';
import { RAY_COLORS, RAY_LABELS } from '../scene/rays';
import { SceneContent } from '../scene/SceneContent';
import { SunControl } from './SunControl';

/**
 * Frames the camera on a scene when it is loaded. Later, when an edit or an
 * STL that arrives changes its extent, unless the user has moved the camera
 * since: an edit never takes their view away.
 */
function AutoFit({
  movedRef,
  content,
}: {
  movedRef: RefObject<boolean>;
  content: RefObject<Group | null>;
}) {
  const bounds = useBounds();
  const invalidate = useThree((s) => s.invalidate);
  const yaml = useAppStore((s) => s.file?.yaml);
  const stl = useAppStore((s) => s.file?.stl);
  const editCount = useAppStore((s) => s.editCount);
  const seen = useRef<{ yaml: unknown; editCount: number } | null>(null);
  const framed = useRef<Box3 | null>(null);

  useEffect(() => {
    // A new text without an edit is a load (see `editCount`).
    if (!seen.current || (seen.current.yaml !== yaml && seen.current.editCount === editCount)) {
      movedRef.current = false;
      framed.current = null;
    }
    seen.current = { yaml, editCount };
    if (movedRef.current) return;
    const id = requestAnimationFrame(() => {
      const box = new Box3();
      if (content.current) box.setFromObject(content.current);
      if (!needsFraming(framed.current, box)) return;
      framed.current = box;
      bounds.refresh(box.clone()).fit();
      invalidate(); // the framing is animated from the next frame on
    });
    return () => cancelAnimationFrame(id);
  }, [bounds, invalidate, movedRef, content, yaml, stl, editCount]);
  return null;
}

/** Centre and diagonal of the drawn scene, measured when it is loaded or an STL arrives. */
function useSceneFrame(content: RefObject<Group | null>) {
  const yaml = useAppStore((s) => s.file?.yaml);
  const stl = useAppStore((s) => s.file?.stl);
  const [frame, setFrame] = useState<{ centre: Vector3; diagonal: number } | null>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const box = content.current ? new Box3().setFromObject(content.current) : new Box3();
      setFrame({
        centre: box.isEmpty() ? new Vector3() : box.getCenter(new Vector3()),
        diagonal: box.getSize(new Vector3()).length(), // 0 when empty
      });
    });
    return () => cancelAnimationFrame(id);
  }, [content, yaml, stl]);
  return frame;
}

/**
 * The sun direction (spec: solstice-format.md#sun): an arrow along the
 * direction of propagation, ending at the scene's centre, as long as half
 * the scene's diagonal (at least 10, the axes' length). Outside the
 * camera framing, like the axes, and so are the pivots' rays.
 */
function SunDrawing({
  content,
  showRays,
}: {
  content: RefObject<Group | null>;
  showRays: boolean;
}) {
  const sun = useAppStore((s) => s.sun);
  const frame = useSceneFrame(content);
  if (!sun || !frame) return null;
  const d = new Vector3(...sunDirection(sun));
  const { centre, diagonal } = frame;
  const length = Math.max(10, diagonal / 2);
  const origin = centre.clone().addScaledVector(d, -length);
  return (
    <>
      <arrowHelper
        key={`${sun.azimuth},${sun.elevation},${length}`}
        args={[d, origin, length, RAY_COLORS.sunlight, length * 0.15, length * 0.07]}
      />
      {showRays && <PivotRays size={diagonal || 10} />}
    </>
  );
}

/**
 * 3D view. World frame = Solstice frame: right-handed, Z up
 * (spec: solstice-format.md#coordinate-system-summary-for-the-viewer).
 */
export function Viewport({
  compact = false,
  hidden = false,
}: {
  compact?: boolean;
  /** The view is not shown (Text focus): pause the render loop to save battery. */
  hidden?: boolean;
}) {
  const select = useAppStore((s) => s.select);
  const [showBack, setShowBack] = useState(false);
  const [showAnchors, setShowAnchors] = useState(true);
  const [showRays, setShowRays] = useState(true);
  const hasRays = useAppStore((s) => !!s.file?.pivots.aims.length);
  const movedRef = useRef(false);
  const content = useRef<Group>(null);
  return (
    <div className="sg-viewport__inner">
      <Canvas
        // Drawn when something changes, not 60 times a second: a large field is costly.
        frameloop={hidden ? 'never' : 'demand'}
        camera={{ position: [60, -80, 50], up: [0, 0, 1], fov: 45, near: 0.1, far: 50000 }}
        gl={{ preserveDrawingBuffer: true }}
        onPointerMissed={() => select(null)}
      >
        <color attach="background" args={['#1d2026']} />
        <hemisphereLight args={['#dfe8f5', '#3a3530', 1.1]} position={[0, 0, 1]} />
        <directionalLight position={[60, -40, 120]} intensity={1.6} />
        {/* drei's Grid lies in XZ; rotate it into the XY ground plane (Z up). */}
        <Grid
          rotation={[Math.PI / 2, 0, 0]}
          infiniteGrid
          cellSize={1}
          sectionSize={10}
          cellColor="#2c313a"
          sectionColor="#4a5160"
          fadeDistance={1500}
          fadeStrength={1.5}
          side={DoubleSide}
        />
        <axesHelper args={[10]} />
        <SunDrawing content={content} showRays={showRays} />
        <Bounds margin={1.3}>
          <group ref={content}>
            <SceneContent showBack={showBack} showAnchors={showAnchors} />
          </group>
          <AutoFit movedRef={movedRef} content={content} />
        </Bounds>
        <OrbitControls
          makeDefault
          onStart={() => {
            movedRef.current = true;
          }}
        />
      </Canvas>
      {/* Collapsed to a button on a compact layout, so it does not cover the scene. */}
      <details className="sg-viewport__overlay" open={!compact} key={String(compact)}>
        <summary aria-label="View options" title="View options">
          ⚙
        </summary>
        <label>
          <input
            type="checkbox"
            checked={showBack}
            onChange={(e) => setShowBack(e.target.checked)}
          />{' '}
          Tint back faces
        </label>
        <label>
          <input
            type="checkbox"
            checked={showAnchors}
            onChange={(e) => setShowAnchors(e.target.checked)}
          />{' '}
          Anchors
        </label>
        <label title="Sunlight reflected by each pivot at its ref_point">
          <input
            type="checkbox"
            checked={showRays}
            onChange={(e) => setShowRays(e.target.checked)}
          />{' '}
          Pivot rays
        </label>
        {showRays && hasRays && (
          <ul className="sg-rays" aria-label="Pivot rays legend">
            {(Object.keys(RAY_LABELS) as (keyof typeof RAY_LABELS)[]).map((kind) => (
              <li key={kind}>
                <span style={{ background: RAY_COLORS[kind] }} aria-hidden /> {RAY_LABELS[kind]}
              </li>
            ))}
          </ul>
        )}
        <SunControl />
      </details>
    </div>
  );
}
