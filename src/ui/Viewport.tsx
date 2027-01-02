import { Bounds, Grid, useBounds } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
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
import { pickedOf } from '../app/store';
import { useAppStore, useAppStoreApi } from '../app/storeContext';
import { boxOf, boxToFrame, needsFraming, START } from '../scene/framing';
import { Navigation, type NavigationMode } from '../scene/Navigation';
import type { Move } from '../scene/flyControls';
import { addsTo } from '../scene/pick';
import { PivotRays } from '../scene/PivotRays';
import { useSceneColors, type SceneColors } from '../scene/colors';
import { RAY_LABELS } from '../scene/rays';
import { SceneContent } from '../scene/SceneContent';
import type { ShapeTool } from '../scene/ShapeSelect';
import { FlyPad } from './FlyPad';
import { SunControl } from './SunControl';
import { PaneNote } from './PaneGuard';

/**
 * Frames the camera on a scene when it is loaded. Later, when an edit or an
 * STL that arrives changes its extent, unless the user has moved the camera
 * since: an edit never takes their view away. Always from the same direction,
 * whatever the camera was left on by the previous scene. `homeCount` goes up
 * when the user asks for this first view again.
 */
function AutoFit({
  movedRef,
  homeCount,
  content,
}: {
  movedRef: RefObject<boolean>;
  homeCount: number;
  content: RefObject<Group | null>;
}) {
  const bounds = useBounds();
  const invalidate = useThree((s) => s.invalidate);
  const camera = useThree((s) => s.camera);
  const yaml = useAppStore((s) => s.file?.yaml);
  const stl = useAppStore((s) => s.file?.stl);
  const loadCount = useAppStore((s) => s.loadCount);
  const start = useRef<string | null>(null);
  const framed = useRef<Box3 | null>(null);

  useEffect(() => {
    // Another file is shown (not an edit, nor files read again), or home.
    const now = `${loadCount} ${homeCount}`;
    if (start.current !== now) {
      start.current = now;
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
  }, [bounds, camera, invalidate, movedRef, content, yaml, stl, loadCount, homeCount]);
  return null;
}

/** Box of the drawn scene, measured when it is loaded, edited or an STL arrives. */
function useSceneBox(content: RefObject<Group | null>) {
  const yaml = useAppStore((s) => s.file?.yaml);
  const stl = useAppStore((s) => s.file?.stl);
  const [box, setBox] = useState<Box3 | null>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => setBox(boxOf(content.current)));
    return () => cancelAnimationFrame(id);
  }, [content, yaml, stl]);
  return box;
}

/**
 * The sun direction (spec: solstice-format.md#sun): an arrow along the
 * direction of propagation, ending at the scene's centre, as long as half
 * the scene's diagonal (at least 10, the axes' length). Outside the
 * camera framing, like the axes, and so are the pivots' rays.
 */
function SunDrawing({ box, showRays }: { box: Box3 | null; showRays: boolean }) {
  const sun = useAppStore((s) => s.sun);
  const { rays } = useSceneColors();
  if (!sun || !box) return null;
  const d = new Vector3(...sunDirection(sun));
  const centre = box.isEmpty() ? new Vector3() : box.getCenter(new Vector3());
  const diagonal = box.getSize(new Vector3()).length(); // 0 when empty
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
 * Says when the browser takes back the graphics memory of the view (a phone
 * short of it, a driver that restarts), and when it gives it again: three.js
 * then sends everything anew, at the next image.
 */
function ContextWatch({ onLost }: { onLost: (lost: boolean) => void }) {
  const canvas = useThree((s) => s.gl.domElement);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const lost = () => onLost(true);
    const restored = () => {
      onLost(false);
      invalidate();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
  }, [canvas, invalidate, onLost]);
  return null;
}

/** What depends on the scene's extent, measured once for both: the sun and the controls. */
function SunAndNavigation({
  content,
  showRays,
  mode,
  ...navigation
}: {
  content: RefObject<Group | null>;
  showRays: boolean;
  mode: NavigationMode;
  pushRef: RefObject<((move: Move) => void) | null>;
  drawing: boolean;
  onMove: () => void;
}) {
  const box = useSceneBox(content);
  return (
    <>
      <SunDrawing box={box} showRays={showRays} />
      <Navigation mode={mode} content={content} box={box} {...navigation} />
    </>
  );
}

const SHAPE_PATHS = {
  rectangle: 'M2 3.5h12v9H2z',
  lasso: 'M8 2.5c3.6 0 6 1.7 6 4s-2.4 4-6 4-6-1.7-6-4 2.4-4 6-4M4.5 9.8c-1 1.6.2 2.9 2 3.7',
  several: 'M2 2h7v7H2zM7 12v2h7V7h-2',
};
function ShapeIcon({ shape }: { shape: keyof typeof SHAPE_PATHS }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
      <path
        d={SHAPE_PATHS[shape]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={shape === 'several' ? undefined : '2.2 1.4'}
      />
    </svg>
  );
}

/** While several heliostats are being selected: what a drag does, and how many there are. */
function SelectBar({ tool, onTool }: { tool: ShapeTool; onTool: (tool: ShapeTool) => void }) {
  const count = useAppStore((s) => pickedOf(s).length);
  const select = useAppStore((s) => s.select);
  const camera = 'The camera: right button, wheel, or two fingers';
  return (
    <div className="sg-select-bar" role="group" aria-label="Select several heliostats">
      {(['rectangle', 'lasso'] as const).map((shape) => (
        <button
          key={shape}
          aria-label={shape === 'lasso' ? 'Lasso' : 'Rectangle'}
          title={`Drag: a ${shape} around the heliostats. A click adds one or takes it out. ${camera}`}
          aria-pressed={tool.shape === shape}
          onClick={() => onTool({ ...tool, shape })}
        >
          <ShapeIcon shape={shape} />
        </button>
      ))}
      <button
        aria-label="Add"
        title="The shape adds to the selection (Shift: takes out)"
        aria-pressed={!tool.removes}
        onClick={() => onTool({ ...tool, removes: false })}
      >
        +
      </button>
      <button
        aria-label="Take out"
        title="The shape takes out of the selection (Shift: adds)"
        aria-pressed={tool.removes}
        onClick={() => onTool({ ...tool, removes: true })}
      >
        −
      </button>
      <span role="status">{count} selected</span>
      <button disabled={count === 0} onClick={() => select(null)}>
        Clear
      </button>
    </div>
  );
}

/** The choices of the menu: the joystick is on top of the fly mode. */
type NavigationChoice = NavigationMode | 'joystick';

const NAVIGATION_NAMES: Record<NavigationChoice, string> = {
  fly: 'Fly',
  joystick: 'Fly + joystick',
  orbit: 'Orbit',
};
const isNavigationChoice = (value: string): value is NavigationChoice => value in NAVIGATION_NAMES;

const NAVIGATION_HINTS: Record<NavigationChoice, string> = {
  fly:
    'Fly: move through the scene. Drag: look around; wheel: forward, back; right drag: slide. ' +
    'After a click in the view, W A S D or arrows: move; E / Q: up, down; Shift: faster ' +
    '(on an AZERTY keyboard: Z Q S D, E / A). Touch: one finger looks around, two slide, a pinch moves forward or back',
  joystick:
    'Fly with the joystick on the view: it moves forward, back and sideways, its buttons up and down. ' +
    'Drag beside it to look around. The keys, the wheel and the other gestures of Fly work too',
  orbit:
    'Orbit: turn around a point. Drag: turn; wheel: closer, farther; right drag: slide. ' +
    'Touch: one finger turns, two slide, a pinch goes closer or farther',
};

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
  bar,
}: {
  compact?: boolean;
  /** The view is not shown (Text focus): pause the render loop to save battery. */
  hidden?: boolean;
  /** Where the controls go instead of over the view; null while it is being made. */
  bar?: HTMLElement | null | undefined;
}) {
  const store = useAppStoreApi();
  const picking = useAppStore((s) => s.picking);
  const setPicking = useAppStore((s) => s.setPicking);
  const [tool, setTool] = useState<ShapeTool>({ shape: 'rectangle', removes: false });
  const outline = useRef<SVGPolygonElement>(null);
  const colors = useSceneColors();
  const [showBack, setShowBack] = useState(false);
  const [showAnchors, setShowAnchors] = useState(true);
  const [showRays, setShowRays] = useState(true);
  const followTyping = useAppStore((s) => s.followTyping);
  const setFollowTyping = useAppStore((s) => s.setFollowTyping);
  const heliostats = useAppStore((s) => s.file?.field?.list);
  const off = (['standby', 'disabled'] as const).filter((state) =>
    heliostats?.some((h) => h.state?.state === state),
  );
  const hasRays = useAppStore((s) => !!s.file?.pivots.aims.length);
  const [navigation, setNavigation] = useState<NavigationChoice>(() =>
    // No keys on a touch screen.
    window.matchMedia('(pointer: coarse)').matches ? 'joystick' : 'fly',
  );
  const pushRef = useRef<((move: Move) => void) | null>(null);
  const [homeCount, setHomeCount] = useState(0);
  const movedRef = useRef(false);
  const onMove = useCallback(() => {
    movedRef.current = true;
  }, []);
  const content = useRef<Group>(null);
  /** Of the options opened from the bar. */
  const [showOptions, setShowOptions] = useState(false);
  const [lost, setLost] = useState(false);
  /** Another number, another canvas, with a context of its own. */
  const [attempt, setAttempt] = useState(0);
  const navigate = (
    <>
      <button
        aria-label="Home view"
        title="Home view: the whole scene, as at first"
        onClick={() => setHomeCount((n) => n + 1)}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden>
          <path
            d="M1.5 8 8 2l6.5 6M3.5 6.5V14h3.3v-4h2.4v4h3.3V6.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <select
        aria-label="Navigation"
        title={NAVIGATION_HINTS[navigation]}
        value={navigation}
        onChange={(e) => {
          if (isNavigationChoice(e.target.value)) setNavigation(e.target.value);
        }}
      >
        {Object.entries(NAVIGATION_NAMES).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      {(heliostats?.length ?? 0) > 1 && (
        <button
          aria-label="Select several heliostats"
          title="Select several heliostats: one by one, in a rectangle or in a lasso. Ctrl, Cmd or Shift + click adds one at any time"
          aria-pressed={picking}
          onClick={() => setPicking(!picking)}
        >
          <ShapeIcon shape="several" />
        </button>
      )}
    </>
  );
  const options = (
    <>
      <label>
        <input type="checkbox" checked={showBack} onChange={(e) => setShowBack(e.target.checked)} />{' '}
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
        <input type="checkbox" checked={showRays} onChange={(e) => setShowRays(e.target.checked)} />{' '}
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
      {off.length > 0 && (
        <ul className="sg-rays" aria-label="Heliostat states legend">
          {off.map((state) => (
            <li key={state}>
              <span style={{ background: colors.off[state] }} aria-hidden /> {state}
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
    </>
  );
  return (
    <div className={`sg-viewport__inner${picking ? ' sg-viewport__inner--picking' : ''}`}>
      <Canvas
        key={attempt}
        // Drawn when something changes, not 60 times a second: a large field is costly.
        frameloop={hidden ? 'never' : 'demand'}
        camera={{ position: START.toArray(), up: [0, 0, 1], fov: 45, near: 0.1, far: 50000 }}
        gl={{ preserveDrawingBuffer: true }}
        onPointerMissed={(e) => {
          const { picking, select } = store.getState();
          if (!picking && !addsTo(e)) select(null);
        }}
        onCreated={({ gl }) => gl.domElement.setAttribute('aria-label', '3D view')}
      >
        <ContextWatch onLost={setLost} />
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
        <Bounds margin={1.3}>
          <group ref={content}>
            <SceneContent
              showBack={showBack}
              showAnchors={showAnchors}
              tool={picking ? tool : undefined}
              outline={outline}
            />
          </group>
          <AutoFit movedRef={movedRef} homeCount={homeCount} content={content} />
        </Bounds>
        <SunAndNavigation
          content={content}
          showRays={showRays}
          mode={navigation === 'orbit' ? 'orbit' : 'fly'}
          pushRef={pushRef}
          drawing={picking}
          onMove={onMove}
        />
      </Canvas>
      <svg className="sg-viewport__shape" aria-hidden>
        <polygon ref={outline} className={tool.removes ? 'sg-shape--removes' : undefined} />
      </svg>
      {navigation === 'joystick' && <FlyPad onPush={(move) => pushRef.current?.(move)} />}
      {bar === undefined ? (
        <>
          <div className="sg-viewport__nav">
            {navigate}
            {picking && <SelectBar tool={tool} onTool={setTool} />}
          </div>
          {/* Collapsed to a button on a compact layout, so it does not cover the scene. */}
          <details className="sg-viewport__overlay" open={!compact} key={String(compact)}>
            <summary aria-label="View options" title="View options">
              ⚙
            </summary>
            {options}
          </details>
        </>
      ) : (
        <>
          {bar &&
            createPortal(
              <>
                {navigate}
                <button
                  aria-label="View options"
                  title="View options"
                  aria-expanded={showOptions}
                  onClick={() => setShowOptions(!showOptions)}
                >
                  ⚙
                </button>
              </>,
              bar,
            )}
          {picking && (
            <div className="sg-viewport__nav">
              <SelectBar tool={tool} onTool={setTool} />
            </div>
          )}
          {showOptions && (
            <div className="sg-viewport__overlay sg-viewport__overlay--up">{options}</div>
          )}
        </>
      )}
      {lost && (
        <PaneNote title="The 3D view has stopped: the browser took back its graphics memory.">
          <p>It should come back by itself. The rest of the editor works.</p>
          <button
            type="button"
            onClick={() => {
              setLost(false);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        </PaneNote>
      )}
    </div>
  );
}
