import { describe, expect, it } from 'vitest';
import {
  basename,
  defaultRunDir,
  dirname,
  filePaths,
  folders,
  normalizePath,
  relativePath,
  resolveAsset,
} from '../src/io/assets';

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
  it('lists every folder of the selection', () => {
    expect(folders(['plant/yaml/s.yaml', 'plant/meshes/t.stl'])).toEqual([
      '',
      'plant',
      'plant/meshes',
      'plant/yaml',
    ]);
  });
});

// spec: solstice-format.md#stl, OPEN_QUESTIONS Q5 — relative to the run folder (CWD)
describe('defaultRunDir', () => {
  it("is the YAML file's folder", () => {
    expect(defaultRunDir('plant/yaml/scene.yaml')).toBe('plant/yaml');
    expect(defaultRunDir('scene.yaml')).toBe('');
  });
});

describe('resolveAsset', () => {
  it('resolves relative to the run folder, not the YAML folder', () => {
    const f = files('plant/yaml/scene.yaml', 'plant/meshes/t.stl');
    expect(resolveAsset(f, 'plant', 'meshes/t.stl')).toEqual({ key: 'plant/meshes/t.stl' });
    // The same reference from the YAML's folder would miss, as with Solstice.
    expect(resolveAsset(f, 'plant/yaml', 'meshes/t.stl')).toEqual({
      error: 'missing',
      sameName: ['plant/meshes/t.stl'],
    });
  });
  it('handles ./ and ../', () => {
    const f = files('plant/yaml/scene.yaml', 'plant/meshes/t.stl');
    expect(resolveAsset(f, 'plant/yaml', '../meshes/./t.stl')).toEqual({
      key: 'plant/meshes/t.stl',
    });
  });
  it('never guesses by file name', () => {
    const f = files('scene.yaml', 't.stl');
    expect(resolveAsset(f, '', 'assets/t.stl')).toEqual({ error: 'missing', sameName: ['t.stl'] });
  });
  it('reports absolute paths as unresolvable', () => {
    const f = files('scene.yaml', 't.stl');
    expect(resolveAsset(f, '', '/home/me/plant/t.stl')).toEqual({
      error: 'absolute',
      sameName: ['t.stl'],
    });
    expect(resolveAsset(f, '', 'C:\\plant\\t.stl')).toMatchObject({ error: 'absolute' });
  });
  it('reports missing files', () => {
    expect(resolveAsset(files('scene.yaml'), '', 't.stl')).toEqual({
      error: 'missing',
      sameName: [],
    });
  });
});

describe('filePaths', () => {
  it('writes the paths as Solstice reads them from the run folder', () => {
    const opened = files('p/a.yaml', 'p/meshes/t.stl', 'p/U.STL', 'other/v.stl', 'p/n.ppm');
    expect(filePaths(opened, 'p', 'stl')).toEqual(['../other/v.stl', 'U.STL', 'meshes/t.stl']);
    for (const runDir of ['', 'p', 'p/meshes', 'other/deep']) {
      for (const key of opened.keys())
        expect(resolveAsset(opened, runDir, relativePath(runDir, key))).toEqual({ key });
    }
  });
});
