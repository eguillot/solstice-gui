import type { Mesh } from '../mesh';

export interface CylinderParams {
  radius: number;
  height: number;
  slices: number;
  stacks: number;
}

/**
 * Capped cylinder centred at the origin, axis Z, `z ∈ [-h/2, h/2]`.
 * spec: solstice-format.md#cylinder
 * Port of Star-3DUT `s3dut_create_cylinder` (cw_out = 1): `slices·(stacks+1)`
 * contour vertices (slice-major, θ from 0), then bottom and top poles;
 * `2·slices·stacks` side triangles then `slices` bottom and `slices` top fans.
 */
export function meshCylinder({ radius, height, slices, stacks }: CylinderParams): Mesh {
  const zBottom = -height / 2;
  const zTop = height / 2;
  const nverts = slices * (stacks + 1) + 2;
  const positions = new Float32Array(nverts * 3);
  let i = 0;
  const stepZ = height / stacks;
  for (let it = 0; it < slices; it++) {
    const theta = (it * 2 * Math.PI) / slices;
    const x = Math.cos(theta) * radius;
    const y = Math.sin(theta) * radius;
    for (let is = 0; is <= stacks; is++) {
      positions[i++] = x;
      positions[i++] = y;
      positions[i++] = is === stacks ? zTop : zBottom + is * stepZ;
    }
  }
  positions.set([0, 0, zBottom, 0, 0, zTop], i);

  const indices = new Uint32Array((2 * slices * stacks + 2 * slices) * 3);
  let k = 0;
  const ring = stacks + 1;
  for (let s = 0; s < slices; s++) {
    const s0 = s * ring;
    const s1 = ((s + 1) % slices) * ring;
    for (let t = 0; t < stacks; t++) {
      indices.set([s0 + t, s0 + t + 1, s1 + t], k);
      indices.set([s1 + t, s0 + t + 1, s1 + t + 1], k + 3);
      k += 6;
    }
  }
  const bottom = slices * ring;
  const top = bottom + 1;
  for (let s = 0; s < slices; s++) {
    indices.set([bottom, s * ring, ((s + 1) % slices) * ring], k);
    k += 3;
  }
  for (let s = 0; s < slices; s++) {
    indices.set([top, ((s + 1) % slices) * ring + stacks, s * ring + stacks], k);
    k += 3;
  }
  return { positions, indices };
}
