import { describe, expect, it } from 'vitest';
import { boundingBox, triangleCount, vertexCount } from '../../src/geometry/mesh';
import { meshCuboid } from '../../src/geometry/shapes/cuboid';
import { meshCylinder } from '../../src/geometry/shapes/cylinder';
import { meshSphere } from '../../src/geometry/shapes/sphere';
import { frontFacesOutward, isClosedConsistent, vertex } from './helpers';

// Reference: Star-3DUT (mesh generator used by Solstice), see verify-geometry skill.

describe('cuboid (spec: solstice-format.md#cuboid)', () => {
  const m = meshCuboid([2, 4, 6]);
  it('has 8 vertices and 12 triangles', () => {
    expect([vertexCount(m), triangleCount(m)]).toEqual([8, 12]);
  });
  it('is centred at the origin with the given size', () => {
    expect(boundingBox(m)).toEqual([
      [-1, -2, -3],
      [1, 2, 3],
    ]);
  });
  it('is closed and front-faces outward (clockwise from outside)', () => {
    expect(isClosedConsistent(m)).toBe(true);
    expect(frontFacesOutward(m)).toBe(true);
  });
});

describe('cylinder (spec: solstice-format.md#cylinder)', () => {
  const m = meshCylinder({ radius: 2, height: 10, slices: 16, stacks: 3 });
  it('has slices·(stacks+1)+2 vertices and 2·slices·(stacks+1) triangles', () => {
    expect(vertexCount(m)).toBe(16 * 4 + 2);
    expect(triangleCount(m)).toBe(2 * 16 * 3 + 2 * 16);
  });
  it('spans z ∈ [-h/2, h/2] (Q2, Star-3DUT)', () => {
    const [min, max] = boundingBox(m);
    expect(min[2]).toBeCloseTo(-5);
    expect(max[2]).toBeCloseTo(5);
  });
  it('puts every contour vertex on the radius, first one on +X', () => {
    for (let i = 0; i < 16 * 4; i++) {
      const [x, y] = vertex(m, i);
      expect(Math.hypot(x, y)).toBeCloseTo(2, 5);
    }
    expect(vertex(m, 0)).toEqual([2, 0, -5]);
  });
  it('is closed and front-faces outward', () => {
    expect(isClosedConsistent(m)).toBe(true);
    expect(frontFacesOutward(m)).toBe(true);
  });
  it('supports the minimum discretisation (4 slices, 1 stack)', () => {
    const min = meshCylinder({ radius: 1, height: 1, slices: 4, stacks: 1 });
    expect(triangleCount(min)).toBe(16);
    expect(isClosedConsistent(min)).toBe(true);
  });
});

describe('sphere (spec: solstice-format.md#sphere)', () => {
  const m = meshSphere({ radius: 3, slices: 16, stacks: 8 });
  it('has slices·(stacks−1)+2 vertices and 2·slices·(stacks−1) triangles', () => {
    expect(vertexCount(m)).toBe(16 * 7 + 2);
    expect(triangleCount(m)).toBe(2 * 16 * 7);
  });
  it('puts every vertex on the sphere', () => {
    for (let i = 0; i < vertexCount(m); i++) expect(Math.hypot(...vertex(m, i))).toBeCloseTo(3, 5);
  });
  it('is closed and front-faces outward', () => {
    expect(isClosedConsistent(m)).toBe(true);
    expect(frontFacesOutward(m)).toBe(true);
  });
  it('supports the minimum discretisation (4 slices, 2 stacks)', () => {
    const min = meshSphere({ radius: 1, slices: 4, stacks: 2 });
    expect([vertexCount(min), triangleCount(min)]).toEqual([6, 8]);
    expect(isClosedConsistent(min)).toBe(true);
    expect(frontFacesOutward(min)).toBe(true);
  });
});
