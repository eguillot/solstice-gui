import type { Mesh } from './mesh';

/**
 * Parse an STL file (ASCII or binary) into an unindexed-looking indexed mesh
 * (3 fresh vertices per triangle), keeping the file's vertex order.
 * spec: solstice-format.md#stl — Solstice reads ASCII and treats clockwise
 * triangles as front-facing. TODO(verify): Q10 — binary support in Solstice.
 */
export function parseStl(data: ArrayBuffer): { mesh: Mesh; binary: boolean } {
  return isBinaryStl(data)
    ? { mesh: parseBinary(data), binary: true }
    : { mesh: parseAscii(new TextDecoder().decode(data)), binary: false };
}

function isBinaryStl(data: ArrayBuffer): boolean {
  if (data.byteLength < 84) return false;
  const count = new DataView(data).getUint32(80, true);
  // Exact size match is the reliable test (some binary files start with "solid").
  return 84 + count * 50 === data.byteLength;
}

function parseBinary(data: ArrayBuffer): Mesh {
  const view = new DataView(data);
  const count = view.getUint32(80, true);
  const positions = new Float32Array(count * 9);
  for (let t = 0; t < count; t++) {
    const base = 84 + t * 50 + 12; // skip the normal
    for (let k = 0; k < 9; k++) positions[t * 9 + k] = view.getFloat32(base + k * 4, true);
  }
  return { positions, indices: sequence(count * 3) };
}

function parseAscii(text: string): Mesh {
  const coords: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const words = line.trim().split(/\s+/);
    if (words[0] !== 'vertex') continue;
    const xyz = words.slice(1).map(Number);
    if (xyz.length !== 3 || !xyz.every(Number.isFinite)) {
      throw new Error(`Malformed ASCII STL: bad vertex line "${line.trim()}".`);
    }
    coords.push(...xyz);
  }
  if (coords.length === 0 || coords.length % 9 !== 0) {
    throw new Error('Malformed ASCII STL: expected 3 vertices per facet.');
  }
  return { positions: new Float32Array(coords), indices: sequence(coords.length / 3) };
}

function sequence(n: number): Uint32Array {
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = i;
  return out;
}
