import { describe, expect, it } from 'vitest';
import { basename, dirname, normalizePath, resolveAsset } from '../src/io/assets';

const files = (...keys: string[]) => new Map(keys.map((k) => [k, new Blob([k])]));

describe('path helpers', () => {
  it('normalises separators and dot segments', () => {
    expect(normalizePath('a\\b/./c/../d.stl')).toBe('a/b/d.stl');
    expect(normalizePath('../x/y.stl')).toBe('../x/y.stl');
    expect(normalizePath('/abs/./p.stl')).toBe('/abs/p.stl');
  });
  it('splits dirname and basename', () => {
    expect(dirname('plant/scene.yaml')).toBe('plant');
    expect(dirname('scene.yaml')).toBe('');
    expect(basename('plant/assets/t.stl')).toBe('t.stl');
  });
});

// spec: solstice-format.md#stl, OPEN_QUESTIONS Q5
describe('resolveAsset', () => {
  it('resolves relative to the YAML folder', () => {
    const f = files('plant/scene.yaml', 'plant/assets/t.stl');
    expect(resolveAsset(f, 'plant/scene.yaml', 'assets/t.stl')).toEqual({
      key: 'plant/assets/t.stl',
      how: 'path',
    });
  });
  it('handles ./ and ../', () => {
    const f = files('plant/yaml/scene.yaml', 'plant/meshes/t.stl');
    expect(resolveAsset(f, 'plant/yaml/scene.yaml', '../meshes/./t.stl').key).toBe(
      'plant/meshes/t.stl',
    );
  });
  it('falls back to a unique file name (flat multi-file selection, absolute paths)', () => {
    const f = files('scene.yaml', 't.stl');
    expect(resolveAsset(f, 'scene.yaml', 'assets/t.stl')).toEqual({ key: 't.stl', how: 'name' });
    expect(resolveAsset(f, 'scene.yaml', '/home/me/plant/t.stl')).toEqual({
      key: 't.stl',
      how: 'name',
    });
    expect(resolveAsset(f, 'scene.yaml', 'C:\\plant\\t.stl')).toEqual({
      key: 't.stl',
      how: 'name',
    });
  });
  it('does not guess between several files with the same name', () => {
    expect(resolveAsset(files('a/t.stl', 'b/t.stl'), 'scene.yaml', 'c/t.stl')).toEqual({});
  });
  it('reports missing files', () => {
    expect(resolveAsset(files('scene.yaml'), 'scene.yaml', 't.stl')).toEqual({});
  });
});
