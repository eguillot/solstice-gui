import { Bounds, Grid, OrbitControls, useBounds } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Box3, DoubleSide, Vector3, type Group } from 'three';
import { sunDirection } from '../geometry/sun';
import { useAppStore } from '../app/storeContext';
import { SceneContent } from '../scene/SceneContent';
import { SunControl } from './SunControl';

/**
 * Re-frames the camera when a scene is loaded, and again when an STL arrives
 * unless the user has moved the camera since.
 */
function AutoFit({ movedRef }: { movedRef: RefObject<boolean> }) {
  const bounds = useBounds();
  const yaml = useAppStore((s) => s.file?.yaml);
  const stl = useAppStore((s) => s.file?.stl);
  useEffect(() => {
    movedRef.current = false;
  }, [movedRef, yaml]);

  useEffect(() => {
    if (movedRef.current) return;
    const id = requestAnimationFrame(() => bounds.refresh().fit());
    return () => cancelAnimationFrame(id);
  }, [bounds, movedRef, yaml, stl]);
  return null;
}

/**
 * The sun direction (spec: solstice-format.md#sun): an arrow along the
 * direction of propagation, ending at the scene's centre, as long as half
 * the scene's diagonal (at least 10, the axes' length). Outside the
 * camera framing, like the axes.
 */
function SunArrow({ content }: { content: RefObject<Group | null> }) {
  const sun = useAppStore((s) => s.sun);
  const yaml = useAppStore((s) => s.file?.yaml);
  const stl = useAppStore((s) => s.file?.stl);
  const [frame, setFrame] = useState<{ centre: Vector3; length: number } | null>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const box = content.current ? new Box3().setFromObject(content.current) : new Box3();
      setFrame(
        box.isEmpty()
          ? { centre: new Vector3(), length: 10 }
          : {
              centre: box.getCenter(new Vector3()),
              length: Math.max(10, box.getSize(new Vector3()).length() / 2),
            },
      );
    });
    return () => cancelAnimationFrame(id);
  }, [content, yaml, stl]);
  if (!sun || !frame) return null;
  const d = new Vector3(...sunDirection(sun));
  const { centre, length } = frame;
  const origin = centre.clone().addScaledVector(d, -length);
  return (
    <arrowHelper
      key={`${sun.azimuth},${sun.elevation},${length}`}
      args={[d, origin, length, '#f5c542', length * 0.15, length * 0.07]}
    />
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
  const movedRef = useRef(false);
  const content = useRef<Group>(null);
  return (
    <div className="sg-viewport__inner">
      <Canvas
        frameloop={hidden ? 'never' : 'always'}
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
        <SunArrow content={content} />
        <Bounds margin={1.3}>
          <group ref={content}>
            <SceneContent showBack={showBack} showAnchors={showAnchors} />
          </group>
          <AutoFit movedRef={movedRef} />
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
        <SunControl />
      </details>
    </div>
  );
}
