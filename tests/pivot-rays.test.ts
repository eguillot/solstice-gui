import { describe, expect, it } from 'vitest';
import { orientPivots } from '../src/model/pivots';
import { buildSceneModel } from '../src/model/scene';
import { rayLines } from '../src/scene/rays';
import { loadYaml } from '../src/yaml/load';
import { readExample } from './helpers';

// spec: solstice-format.md#pivots
const aims = (text: string, azimuth: number, elevation: number) =>
  orientPivots(buildSceneModel(loadYaml(text).doc), { azimuth, elevation }).aims;
const pivot = (body: string) => `- sun: {dni: 1}\n- entity: {name: h, ${body}}\n`;
const close = (a: ArrayLike<number>, b: readonly number[], digits = 6) => {
  expect(a.length).toBe(b.length);
  b.forEach((v, i) => expect(a[i], `component ${i}`).toBeCloseTo(v, digits));
};

describe('pivot rays', () => {
  it('ends each reflected ray of the example on its anchor', () => {
    const list = aims(readExample('heliostat-field.yaml'), 225, 35);
    expect(list).toHaveLength(2);
    const { reflected } = rayLines(list, 100);
    list.forEach((a, i) => {
      close(a.target ?? [], [0, 0, 42]);
      close(reflected.slice(i * 6 + 3, i * 6 + 6), [0, 0, 42], 4);
    });
  });

  it('starts at the turned ref_point, spacing included', () => {
    // Sun at the zenith, direction target +Y: the normal is (0, 1, 1)/√2, angleX = 45°.
    const body =
      'transform: {translation: [1, 2, 3]}, zx_pivot: {spacing: 2, ref_point: [0, 1, 0], target: {direction: [0, 1, 0]}}';
    const [a] = aims(pivot(body), 0, 90);
    const h = Math.SQRT1_2;
    close(a!.normal, [0, h, h]);
    close(a!.at, [1, 2 + 2 + h, 3 + h]);
    close(a!.reflected, [0, 1, 0]);
    expect(a!.target).toBeUndefined();
  });

  it('shows an x_pivot missing a target off its YZ plane', () => {
    const [a] = aims(pivot('x_pivot: {target: {position: [5, 10, 0]}}'), 0, 90);
    close(a!.reflected, [0, 1, 0]);
    const { reflected, target } = rayLines([a!], 10);
    close(reflected, [0, 0, 0, 0, Math.hypot(5, 10), 0], 5);
    expect(target).toHaveLength(18); // three segments
  });

  it('has none without a sun direction, nor for a pivot that cannot be oriented', () => {
    const text = pivot('x_pivot: {target: {direction: [1, 0, 0]}}');
    expect(aims(text, 0, 45)).toEqual([]);
    expect(orientPivots(buildSceneModel(loadYaml(text).doc), null).aims).toEqual([]);
  });
});
