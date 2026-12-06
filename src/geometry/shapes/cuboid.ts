import type { Mesh } from '../mesh';

/**
 * Axis-aligned cuboid centred at the origin. spec: solstice-format.md#cuboid
 * Same vertices, triangles and winding as Star-3DUT `s3dut_create_cuboid`
 * (used by Solstice): 8 vertices, 12 triangles, clockwise seen from outside.
 */
export function meshCuboid(size: readonly [number, number, number]): Mesh {
  const [x, y, z] = [size[0] / 2, size[1] / 2, size[2] / 2];
  // prettier-ignore
  const positions = new Float32Array([
    -x, -y, -z,   x, -y, -z,   x, y, -z,   -x, y, -z,
    -x, -y,  z,   x, -y,  z,   x, y,  z,   -x, y,  z,
  ]);
  // prettier-ignore
  const indices = new Uint32Array([
    0, 2, 3,  0, 1, 2,  0, 3, 7,  0, 7, 4,  0, 4, 1,  4, 5, 1,
    5, 6, 1,  1, 6, 2,  2, 6, 7,  2, 7, 3,  7, 6, 4,  6, 5, 4,
  ]);
  return { positions, indices };
}
