import type { Mesh } from '../../src/geometry/mesh';

type V = [number, number, number];

export function vertex(mesh: Mesh, i: number): V {
  const p = mesh.positions;
  return [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
}

export function triangles(mesh: Mesh): [V, V, V][] {
  const out: [V, V, V][] = [];
  for (let t = 0; t < mesh.indices.length; t += 3) {
    out.push([
      vertex(mesh, mesh.indices[t]!),
      vertex(mesh, mesh.indices[t + 1]!),
      vertex(mesh, mesh.indices[t + 2]!),
    ]);
  }
  return out;
}

/** Normal by the counter-clockwise (OpenGL) rule. */
export function ccwNormal([a, b, c]: [V, V, V]): V {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [
    u[1]! * v[2]! - u[2]! * v[1]!,
    u[2]! * v[0]! - u[0]! * v[2]!,
    u[0]! * v[1]! - u[1]! * v[0]!,
  ];
}

export function centroid([a, b, c]: [V, V, V]): V {
  return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
}

export const dot = (a: readonly number[], b: readonly number[]): number =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;

/** Every directed edge appears once and its reverse once: closed, consistently wound. */
export function isClosedConsistent(mesh: Mesh): boolean {
  const edges = new Map<string, number>();
  const idx = mesh.indices;
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const key = `${idx[t + k]}>${idx[t + ((k + 1) % 3)]}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  for (const [key, n] of edges) {
    const [a, b] = key.split('>');
    if (n !== 1 || edges.get(`${b}>${a}`) !== 1) return false;
  }
  return true;
}

/** Solstice front = clockwise seen from outside ⇔ CCW normal points inward. */
export function frontFacesOutward(mesh: Mesh): boolean {
  return triangles(mesh).every((t) => dot(ccwNormal(t), centroid(t)) < 0);
}
