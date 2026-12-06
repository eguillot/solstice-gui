import type { Mesh } from '../mesh';

export interface SphereParams {
  radius: number;
  slices: number;
  stacks: number;
}

/**
 * UV sphere centred at the origin. spec: solstice-format.md#sphere
 * Port of Star-3DUT `s3dut_create_sphere` (untruncated, cw_out = 1):
 * `slices·(stacks−1)` ring vertices (θ from −π, φ from the south pole up),
 * then south and north poles; `2·slices·(stacks−2)` quads-as-triangles then
 * per slice one south and one north fan triangle.
 */
export function meshSphere({ radius, slices, stacks }: SphereParams): Mesh {
  const nrings = stacks - 1;
  const stepPhi = Math.PI / stacks;
  const positions = new Float32Array((slices * nrings + 2) * 3);
  let i = 0;
  for (let it = 0; it < slices; it++) {
    const theta = -Math.PI + (it * 2 * Math.PI) / slices;
    for (let ip = 0; ip < nrings; ip++) {
      const phi = -Math.PI / 2 + (ip + 1) * stepPhi;
      positions[i++] = radius * Math.cos(theta) * Math.cos(phi);
      positions[i++] = radius * Math.sin(theta) * Math.cos(phi);
      positions[i++] = radius * Math.sin(phi);
    }
  }
  positions.set([0, 0, -radius, 0, 0, radius], i);

  const indices = new Uint32Array((2 * slices * (nrings - 1) + 2 * slices) * 3);
  let k = 0;
  for (let t = 0; t < slices; t++) {
    const t0 = t * nrings;
    const t1 = ((t + 1) % slices) * nrings;
    for (let p = 0; p < nrings - 1; p++) {
      indices.set([t0 + p, t0 + p + 1, t1 + p], k);
      indices.set([t1 + p, t0 + p + 1, t1 + p + 1], k + 3);
      k += 6;
    }
  }
  const south = slices * nrings;
  const north = south + 1;
  for (let t = 0; t < slices; t++) {
    const t0 = t * nrings;
    const t1 = ((t + 1) % slices) * nrings;
    indices.set([south, t0, t1], k);
    indices.set([north, t1 + nrings - 1, t0 + nrings - 1], k + 3);
    k += 6;
  }
  return { positions, indices };
}
