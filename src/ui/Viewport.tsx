import { Bounds, Grid, OrbitControls, useBounds } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  DoubleSide,
  Vector3,
  type AxesHelper,
  type Box3,
  type DirectionalLight,
  type Group,
  type Material,
  type Mesh,
} from 'three';
import { isFollowTyping } from '../app/follow';
import { sunDirection } from '../geometry/sun';
import { useAppStore } from '../app/storeContext';
import { boxOf, boxToFrame, needsFraming, START } from '../scene/framing';
import { PivotRays } from '../scene/PivotRays';
import { useSceneColors, type SceneColors } from '../scene/colors';
import { RAY_LABELS } from '../scene/rays';
import { SceneContent } from '../scene/SceneContent';
import { SunControl } from './SunControl';

/**
 * Frames the camera on a scene when it is loaded. Later, when an edit or an
 * STL that arrives changes its extent, unless the user has moved the camera
 * since: an edit never takes their view away. Always from the same direction,
 * whatever the camera was left on by the previous scene.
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
  const camera = useThree((s) => s.camera);
  const yaml = useAppStore((s) => s.file?.yaml);
  const stl = useAppStore((s) => s.file?.stl);
  const loadCount = useAppStore((s) => s.loadCount);
  const loaded = useRef<number | null>(null);
  const framed = useRef<Box3 | null>(null);

  useEffect(() => {
    // Another file is shown: not an edit, nor files read again.
    if (loaded.current !== loadCount) {
      loaded.current = loadCount;
      movedRef.current = false;
      framed.current = null;
    }
    // STL files read again are away for a moment: wait for them.
    if (framed.current && [...(stl?.values() ?? [])].some((e) => e.status === 'loading')) return;
    if (movedRef.current) return;
    const id = requestAnimationFrame(() => {
      const box = boxOf(content.current);
      if (!needsFraming(framed.current, box)) return;
      framed.current = box;
      const target = boxToFrame(box);
      bounds.refresh(target);
      // fit() keeps the direction from the box's centre to the camera, which
      // may be below it: give it the usual one, then animate from where it is.
      const from = camera.position.clone();
      camera.position.copy(START).add(target.getCenter(new Vector3()));
      bounds.fit();
      camera.position.copy(from);
      invalidate(); // the framing is animated from the next frame on
    });
    return () => cancelAnimationFrame(id);
  }, [bounds, camera, invalidate, movedRef, content, yaml, stl, loadCount]);
  return null;
}

/** Centre and diagonal of the drawn scene, measured when it is loaded or an STL arrives. */
function useSceneFrame(content: RefObject<Group | null>) {
  const yaml = useAppStore((s) => s.file?.yaml);
  const stl = useAppStore((s) => s.file?.stl);
  const [frame, setFrame] = useState<{ centre: Vector3; diagonal: number } | null>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const box = boxOf(content.current);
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
  const { rays } = useSceneColors();
  if (!sun || !frame) return null;
  const d = new Vector3(...sunDirection(sun));
  const { centre, diagonal } = frame;
  const length = Math.max(10, diagonal / 2);
  const origin = centre.clone().addScaledVector(d, -length);
  return (
    <>
      <arrowHelper
        key={`${sun.azimuth},${sun.elevation},${length},${rays.sunlight}`}
        args={[d, origin, length, rays.sunlight, length * 0.15, length * 0.07]}
      />
      {showRays && <PivotRays size={diagonal || 10} />}
    </>
  );
}

/**
 * Light from the camera's side: whatever a surface faces, it stands out from
 * the background when looked at. The other two leave some orientations dark.
 */
function CameraLight({ intensity }: { intensity: number }) {
  const light = useRef<DirectionalLight>(null);
  // The light shines from its position toward the origin, whatever the distance.
  useFrame(({ camera }) => {
    if (light.current) camera.getWorldDirection(light.current.position).negate();
  });
  return <directionalLight ref={light} intensity={intensity} />;
}

/**
 * Draws the grid as if a little farther than it is: a ground at z = 0, in the
 * same plane, then always hides it instead of flickering against it.
 */
function behindGround(grid: Mesh | null) {
  if (!grid) return;
  const material = grid.material as Material;
  material.polygonOffset = true;
  material.polygonOffsetFactor = 1;
  material.polygonOffsetUnits = 16;
}

/**
 * The axes lie on such a ground too, but show on it: drawn 1 % closer to the
 * camera, at the same place on screen (a polygon offset does not apply to lines).
 */
function beforeGround(axes: AxesHelper | null) {
  if (!axes) return;
  (axes.material as Material).onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      gl_Position = projectionMatrix * vec4(0.99 * mvPosition.xyz, 1.0);`,
    );
  };
}

/** The X, Y and Z axes, in three.js's colours or the theme's. */
function Axes({ colors }: { colors: SceneColors['axes'] }) {
  // Its colours are in its buffer: another theme makes another one.
  return (
    <axesHelper
      key={String(colors)}
      ref={(axes) => {
        beforeGround(axes);
        if (axes && colors) axes.setColors(...colors);
      }}
      args={[10]}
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
  const colors = useSceneColors();
  const [showBack, setShowBack] = useState(false);
  const [showAnchors, setShowAnchors] = useState(true);
  const [showRays, setShowRays] = useState(true);
  const followTyping = useAppStore((s) => s.followTyping);
  const setFollowTyping = useAppStore((s) => s.setFollowTyping);
  const hasRays = useAppStore((s) => !!s.file?.pivots.aims.length);
  const movedRef = useRef(false);
  const content = useRef<Group>(null);
  return (
    <div className="sg-viewport__inner">
      <Canvas
        // Drawn when something changes, not 60 times a second: a large field is costly.
        frameloop={hidden ? 'never' : 'demand'}
        camera={{ position: START.toArray(), up: [0, 0, 1], fov: 45, near: 0.1, far: 50000 }}
        gl={{ preserveDrawingBuffer: true }}
        onPointerMissed={() => select(null)}
      >
        <color attach="background" args={[colors.background]} />
        <hemisphereLight
          color={colors.lights.sky}
          groundColor={colors.lights.ground}
          intensity={1.1}
          position={[0, 0, 1]}
        />
        <directionalLight position={[60, -40, 120]} intensity={colors.lights.sun} />
        <CameraLight intensity={colors.lights.camera} />
        {/* drei's Grid lies in XZ; rotate it into the XY ground plane (Z up). */}
        <Grid
          ref={behindGround}
          rotation={[Math.PI / 2, 0, 0]}
          infiniteGrid
          cellSize={1}
          sectionSize={10}
          cellColor={colors.grid.cell}
          sectionColor={colors.grid.section}
          fadeDistance={1500}
          fadeStrength={1.5}
          side={DoubleSide}
        />
        <Axes colors={colors.axes} />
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
                <span style={{ background: colors.rays[kind] }} aria-hidden /> {RAY_LABELS[kind]}
              </li>
            ))}
          </ul>
        )}
        <SunControl />
        <label
          className="sg-follow"
          title="When the tree, the 3D view and the diagnostics follow what you type. Automatic: after a pause if this computer is too slow for the scene"
        >
          Follow typing{' '}
          <select
            value={followTyping}
            onChange={(e) => {
              if (isFollowTyping(e.target.value)) setFollowTyping(e.target.value);
            }}
          >
            <option value="auto">Automatic</option>
            <option value="always">At once</option>
            <option value="pause">After a pause</option>
          </select>
        </label>
      </details>
    </div>
  );
}
