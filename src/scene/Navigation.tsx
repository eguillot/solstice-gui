import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Box3, Group, PerspectiveCamera } from 'three';
import { FlyControls } from './flyControls';
import { pointInSight } from './sight';

/** Two ways to move in the 3D view: through the scene, or around a point. */
export type NavigationMode = 'fly' | 'orbit';

interface Props {
  content: RefObject<Group | null>;
  /** The scene's box; empty when nothing is drawn. */
  box: Box3 | null;
  /** The diagonal of the scene as last framed. */
  size: RefObject<number>;
  /** The user moves the camera. */
  onMove: () => void;
}

function Fly({ size, onMove }: Pick<Props, 'size' | 'onMove'>) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera; // the Canvas's default one
  const element = useThree((s) => s.gl.domElement);
  const invalidate = useThree((s) => s.invalidate);
  const set = useThree((s) => s.set);
  const controls = useRef<FlyControls>(null);
  const latest = useRef(onMove);
  useEffect(() => {
    latest.current = onMove;
  });

  useEffect(() => {
    const fly = new FlyControls(camera, element, () => size.current);
    fly.addEventListener('start', () => latest.current());
    fly.addEventListener('change', () => invalidate());
    controls.current = fly;
    set({ controls: fly }); // so that Bounds lets the user interrupt a framing
    return () => {
      fly.dispose();
      controls.current = null;
      set({ controls: null });
    };
  }, [camera, element, size, invalidate, set]);

  // Before anything that reads the camera in the same image, as OrbitControls.
  useFrame(() => {
    if (controls.current?.step(performance.now())) invalidate();
  }, -1);
  return null;
}

function Orbit({ content, box, onMove }: Omit<Props, 'size'>) {
  const camera = useThree((s) => s.camera);
  // Around what the camera looks at: the view does not move when the mode changes.
  const [target] = useState(() => pointInSight(camera, content.current, box));
  return <OrbitControls makeDefault target={target} onStart={onMove} />;
}

export function Navigation({ mode, ...props }: Props & { mode: NavigationMode }) {
  return mode === 'fly' ? <Fly {...props} /> : <Orbit {...props} />;
}
