/** Whether the browser can draw the 3D view: three.js needs WebGL 2. */
export function hasWebGL2(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext(); // browsers allow only a few at a time
  return !!gl;
}
