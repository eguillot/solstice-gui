import { describe, expect, it } from 'vitest';
import { Object3D } from 'three';
import { clickTarget, endsDrag } from '../src/scene/pick';

const hit = (userData: Record<string, unknown>) => {
  const object = new Object3D();
  object.userData = userData;
  return { object };
};

describe('clickTarget (spec: solstice-format.md#anchors — markers drawn on top)', () => {
  it('selects an anchor behind the clicked surface', () => {
    const hits = [hit({ nodeId: 'r/geometry/0' }), hit({ nodeId: 'e/anchors/0', anchor: true })];
    expect(clickTarget(hits, 'r/geometry/0')).toBe('e/anchors/0');
  });
  it('takes the nearest anchor when several lie along the ray', () => {
    const hits = [
      hit({ nodeId: 'x' }),
      hit({ nodeId: 'a/anchors/1', anchor: true }),
      hit({ nodeId: 'b/anchors/0', anchor: true }),
    ];
    expect(clickTarget(hits, 'x')).toBe('a/anchors/1');
  });
  it('keeps the surface when no anchor is hit', () => {
    expect(clickTarget([hit({ nodeId: 'x' }), hit({})], 'x')).toBe('x');
  });
});

it('tells a drag of the view from a click, even one that shakes', () => {
  expect(endsDrag({ delta: 0 })).toBe(false);
  expect(endsDrag({ delta: 5 })).toBe(false);
  expect(endsDrag({ delta: 6 })).toBe(true);
});
