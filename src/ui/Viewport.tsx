import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';

/**
 * Empty 3D view, ready for meshers (M1). World frame = Solstice frame:
 * right-handed, Z up (spec: solstice-format.md#coordinate-system-summary-for-the-viewer).
 */
export function Viewport() {
  return (
    <Canvas
      camera={{ position: [60, -80, 50], up: [0, 0, 1], fov: 45, near: 0.1, far: 20000 }}
      gl={{ preserveDrawingBuffer: true }}
    >
      <color attach="background" args={['#1d2026']} />
      <ambientLight intensity={0.6} />
      <directionalLight position={[50, -50, 100]} intensity={1.2} />
      {/* GridHelper lies in XZ; rotate it into the XY ground plane. */}
      <gridHelper args={[200, 40, '#5a6170', '#353a44']} rotation={[Math.PI / 2, 0, 0]} />
      <axesHelper args={[10]} />
      <OrbitControls makeDefault target={[0, 0, 0]} />
    </Canvas>
  );
}
