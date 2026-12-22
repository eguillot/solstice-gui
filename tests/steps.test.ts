import { describe, expect, it } from 'vitest';
import type { ParamSpec } from '../src/schema/params';
import { stepsOf, stepText } from '../src/schema/steps';

const real: ParamSpec = { type: 'real', spec: 'x' };

describe('stepsOf', () => {
  it('sizes the steps for the quantity', () => {
    expect(stepsOf({ ...real, unit: 'length' })).toEqual({ normal: 1, coarse: 10, fine: 0.1 });
    expect(stepsOf({ ...real, type: 'int' })).toEqual({ normal: 1, coarse: 10, fine: 1 });
    expect(stepsOf({ ...real, min: { value: 0 }, max: { value: 1 } })?.normal).toBe(0.01);
    expect(stepsOf({ ...real, type: 'string' })).toBeUndefined();
  });
});

describe('stepText', () => {
  it('leaves no binary noise', () => {
    expect(stepText(real, '0.1', 0.2)).toBe('0.3');
    expect(stepText(real, '1.005', 1)).toBe('2.005');
    expect(stepText(real, '3e-4', 0.001)).toBe('0.0013');
    expect(stepText(real, '0.1', -0.1)).toBe('0');
  });
  it('stops at a closed bound', () => {
    const slices: ParamSpec = { ...real, type: 'int', min: { value: 4 }, max: { value: 4096 } };
    expect(stepText(slices, '5', -10)).toBe('4');
    expect(stepText(slices, '4', -1)).toBeUndefined();
    expect(stepText(slices, '4090', 10)).toBe('4096');
    // An empty field without default starts from 0.
    expect(stepText(slices, '0', 1)).toBe('4');
  });
  it('never reaches an excluded bound', () => {
    const radius: ParamSpec = { ...real, min: { value: 0, open: true } };
    expect(stepText(radius, '1', -1)).toBeUndefined();
    expect(stepText(radius, '1', -0.1)).toBe('0.9');
  });
  it('ignores what is not a number', () => {
    expect(stepText(real, 'abc', 1)).toBeUndefined();
  });
});
