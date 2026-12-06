/**
 * Indexed triangle mesh in a shape's local frame.
 *
 * Winding follows Solstice: a triangle is **front-facing when its vertices are
 * clockwise seen from the viewer** (spec: solstice-format.md#stl, Star-3DUT
 * `cw_out`). This is the opposite of the three.js/OpenGL convention: the
 * scene layer accounts for it.
 */
export interface Mesh {
  /** xyz triplets. */
  readonly positions: Float32Array;
  /** Vertex indices, 3 per triangle. */
  readonly indices: Uint32Array;
}

export function triangleCount(mesh: Mesh): number {
  return mesh.indices.length / 3;
}

export function vertexCount(mesh: Mesh): number {
  return mesh.positions.length / 3;
}

/** Axis-aligned bounding box `[min, max]`. */
export function boundingBox(
  mesh: Mesh,
): [min: [number, number, number], max: [number, number, number]] {
  let [x0, y0, z0] = [Infinity, Infinity, Infinity];
  let [x1, y1, z1] = [-Infinity, -Infinity, -Infinity];
  const p = mesh.positions;
  for (let i = 0; i + 2 < p.length; i += 3) {
    const x = p[i] ?? 0;
    const y = p[i + 1] ?? 0;
    const z = p[i + 2] ?? 0;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
    z1 = Math.max(z1, z);
  }
  return [
    [x0, y0, z0],
    [x1, y1, z1],
  ];
}
