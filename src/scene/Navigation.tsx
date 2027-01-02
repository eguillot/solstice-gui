import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { MOUSE, TOUCH, type Box3, type Group, type PerspectiveCamera } from 'three';
import { FlyControls, type Move } from './flyControls';
import { distanceAround, distanceAt, pointInSight } from './sight';

/** Two ways to move in the 3D view: through the scene, or around a point. */
export type NavigationMode = 'fly' | 'orbit';

interface Props {
  content: RefObject<Group | null>;
  /** The scene's box; empty when nothing is drawn. */
  box: Box3 | null;
  /** Set to what the joystick calls, in fly mode. */
  pushRef: RefObject<((move: Move) => void) | null>;
  /** A drag or one finger draws a shape (ShapeSelect.tsx): the other gestures move the camera. */
  drawing: boolean;
  /** The user moves the camera. */
  onMove: () => void;
}

function Fly({ content, box, pushRef, drawing, onMove }: Props) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera; // the Canvas's default one
  const element = useThree((s) => s.gl.domElement);
  const invalidate = useThree((s) => s.invalidate);
  const set = useThree((s) => s.set);
  const controls = useRef<FlyControls>(null);
  const latest = useRef({ box, onMove });
  useEffect(() => {
    latest.current = { box, onMove };
  });

  useEffect(() => {
    const fly = new FlyControls(camera, element, (x, y) => {
      if (!content.current) return null;
      const { box } = latest.current;
      return (
        distanceAt(camera, content.current, x, y) ??
        (box && distanceAround(camera, content.current, box))
      );
    });
    fly.addEventListener('start', () => latest.current.onMove());
    fly.addEventListener('change', () => invalidate());
    controls.current = fly;
    pushRef.current = (move) => fly.push(move);
    set({ controls: fly }); // so that Bounds lets the user interrupt a framing
    return () => {
      fly.dispose();
      controls.current = null;
      pushRef.current = null;
      set({ controls: null });
    };
  }, [camera, element, content, pushRef, invalidate, set]);

  useEffect(() => {
    if (controls.current && box) controls.current.size = diagonal(box);
  }, [box]);

  useEffect(() => {
    if (controls.current) controls.current.looks = !drawing;
  }, [drawing]);

  // Before anything that reads the camera in the same image, as OrbitControls.
  useFrame(() => {
    if (controls.current?.step(performance.now())) invalidate();
  }, -1);
  return null;
}

/** OrbitControls' own gestures, and the same without the drag and the single finger. */
const GESTURES = {
  mouseButtons: { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN },
  touches: { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN },
};
const WHILE_DRAWING = {
  mouseButtons: { MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN },
  touches: { TWO: TOUCH.DOLLY_PAN },
};

function Orbit({ content, box, drawing, onMove }: Omit<Props, 'pushRef'>) {
  const camera = useThree((s) => s.camera);
  // Around what the camera looks at: the view does not move when the mode changes.
  const [target] = useState(() => pointInSight(camera, content.current, box));
  return (
    <OrbitControls
      makeDefault
      target={target}
      onStart={onMove}
      {...(drawing ? WHILE_DRAWING : GESTURES)}
    />
  );
}

/** The diagonal of a box, or the size of the view of an empty scene. */
const diagonal = (box: Box3) => (box.isEmpty() ? 100 : box.min.distanceTo(box.max));

export function Navigation({ mode, ...props }: Props & { mode: NavigationMode }) {
  return mode === 'fly' ? <Fly {...props} /> : <Orbit {...props} />;
}
