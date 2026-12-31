/** Whether the browser can draw the 3D view: three.js needs WebGL 2. */
export function hasWebGL2(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext(); // browsers allow only a few at a time
  return !!gl;
}

/**
 * The code of the 3D view did not arrive. Trying again is no use: `lazy` keeps
 * the failure, and a new version of the app has other file names.
 */
export class ViewNotLoaded extends Error {}
