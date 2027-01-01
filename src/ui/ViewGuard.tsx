import { useState, type ReactNode } from 'react';
import { PaneGuard, PaneNote } from './PaneGuard';

/** Whether the browser can draw the 3D view: three.js needs WebGL 2. */
function hasWebGL2(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext(); // browsers allow only a few at a time
  return !!gl;
}

/** The 3D view, or why there is none: the rest of the editor never depends on it (issue #122). */
export function ViewGuard({ children }: { children: ReactNode }) {
  const [supported] = useState(hasWebGL2);
  if (supported) return <PaneGuard name="3D view">{children}</PaneGuard>;
  return (
    <PaneNote title={'No 3D view: this browser does not offer WebGL\u00a02.'}>
      <p>The rest of the editor works.</p>
      <p>
        To see the scene, turn on hardware (graphics) acceleration in the browser’s settings and
        reload the page, or try another browser.
      </p>
    </PaneNote>
  );
}
