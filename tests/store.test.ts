import { beforeEach, describe, expect, it } from 'vitest';
import { allDiagnostics, createAppStore, type AppStore, type InputFile } from '../src/app/store';

// spec: solstice-format.md#stl, OPEN_QUESTIONS Q5 — run folder standing for Solstice's CWD.

const yaml = (stl: string) =>
  `- sun: {dni: 1}\n- entity: {name: e, primary: 0, geometry: [{material: {virtual: ""}, stl: {path: ${stl}}}]}\n`;
const stl =
  'solid s\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid s\n';
const file = (path: string, text: string): InputFile => ({ path, blob: new Blob([text]) });

/** A project run from its root: both scenes reference `meshes/t.stl`. */
const PROJECT = [
  file('p/a.yaml', yaml('meshes/t.stl')),
  file('p/b.yaml', yaml('meshes/t.stl')),
  file('p/meshes/t.stl', stl),
];

let store: AppStore;
const state = () => store.getState();
const stlStatus = () => state().file?.stl.get('meshes/t.stl')?.status;

describe('run folder', () => {
  beforeEach(() => {
    store = createAppStore();
  });

  it("defaults to the YAML file's folder", async () => {
    await state().openFiles(PROJECT, 'p/a.yaml');
    expect(state().file?.runDir).toBe('p');
    expect(state().runDirPinned).toBe(false);
  });

  it('follows the YAML when switching scenes while not pinned', async () => {
    await state().openFiles([...PROJECT, file('p/sub/c.yaml', yaml('t.stl'))], 'p/a.yaml');
    await state().switchTo('p/sub/c.yaml');
    expect(state().file?.runDir).toBe('p/sub');
  });

  it('keeps a folder chosen with "Run from" when switching scenes', async () => {
    await state().openFiles(
      [
        ...PROJECT,
        file('p/sub/c.yaml', yaml('meshes/t.stl')),
        file('p/sub/d.yaml', yaml('meshes/t.stl')),
      ],
      'p/sub/c.yaml',
    );
    expect(stlStatus()).toBe('missing'); // p/sub/meshes/t.stl does not exist
    await state().setRunDir('p');
    expect(state().runDirPinned).toBe('user');
    expect(stlStatus()).not.toBe('missing');
    // Switch to a YAML whose own folder is not `p`, so only pinning keeps `p`.
    await state().switchTo('p/sub/d.yaml');
    expect(state().file?.runDir).toBe('p');
  });

  it('is unpinned again when new files are opened', async () => {
    await state().openFiles(PROJECT, 'p/a.yaml');
    await state().setRunDir('');
    await state().openFiles(PROJECT, 'p/b.yaml');
    expect(state().runDirPinned).toBe(false);
    expect(state().file?.runDir).toBe('p');
  });
});

describe('mesh diagnostics', () => {
  const warn = (message: string) => [{ severity: 'warning' as const, message }];
  beforeEach(async () => {
    store = createAppStore();
    await state().openFiles([file('x.yaml', '[]')]);
  });

  it('applies the reports of one render in a single store update (large fields)', async () => {
    let updates = 0;
    const off = store.subscribe(() => updates++);
    for (let i = 0; i < 1000; i++) state().reportMeshDiagnostics(`o${i}`, warn('D10'));
    expect(updates).toBe(0);
    await Promise.resolve();
    off();
    expect(updates).toBe(1);
    expect(state().file?.meshDiagnostics.size).toBe(1000);
  });
  it('drops the diagnostics of an object reported empty (unmounted), and skips no-op reports', async () => {
    state().reportMeshDiagnostics('o', warn('D10'));
    await Promise.resolve();
    const before = state().file;
    state().reportMeshDiagnostics('o', warn('D10'));
    await Promise.resolve();
    expect(state().file).toBe(before);
    state().reportMeshDiagnostics('o', []);
    await Promise.resolve();
    expect(state().file?.meshDiagnostics.has('o')).toBe(false);
  });
});

// spec: solstice-format.md#normal-map — read by Solstice for the material of an object.
describe('normal maps', () => {
  const mirror = (path: string) =>
    `{mirror: {reflectivity: 1, slope_error: 0, normal_map: {path: ${path}}}}`;
  const plane = 'plane: {clip: [{operation: AND, circle: {radius: 1}}]}';
  const scene = (path: string) =>
    `- sun: {dni: 1}\n- entity: {name: e, primary: 0, geometry: [{material: ${mirror(path)}, ${plane}}]}\n`;
  const messages = () => {
    const opened = state().file;
    return opened ? allDiagnostics(opened).map((d) => `${d.severity}: ${d.message}`) : [];
  };
  beforeEach(() => {
    store = createAppStore();
  });

  it('reports a missing, an invalid and a valid image', async () => {
    await state().openFiles([file('p/a.yaml', scene('n.ppm'))]);
    expect(messages()).toEqual([expect.stringMatching(/^warning: PPM not found: "n.ppm"/)]);
    await state().addAssets([file('n.ppm', 'P5')]);
    expect(messages()).toEqual([expect.stringMatching(/^error: PPM "n.ppm": not a PPM image/)]);
    await state().addAssets([file('n.ppm', 'P3 1 1 100 1 2 3')]);
    expect(messages()).toEqual([expect.stringMatching(/^warning: PPM "n.ppm": the maximum/)]);
    await state().addAssets([file('n.ppm', 'P3 1 1 255 1 2 3')]);
    expect(messages()).toEqual([]);
  });

  it('reads both sides, and not the image of an unused material', async () => {
    const sides = `{front: ${mirror('f.ppm')}, back: ${mirror('b.ppm')}}`;
    await state().openFiles([
      file(
        'a.yaml',
        `- sun: {dni: 1}\n- material: &unused ${mirror('u.ppm')}\n` +
          `- entity: {name: e, primary: 0, geometry: [{material: ${sides}, ${plane}}]}\n`,
      ),
    ]);
    expect([...(state().file?.images.keys() ?? [])]).toEqual(['f.ppm', 'b.ppm']);
  });
});

describe('addAssets', () => {
  it('adds files next to the scene, keeping the text, the history and the selection', async () => {
    store = createAppStore();
    await state().openFiles([file('p/a.yaml', yaml('meshes/t.stl'))]);
    state().replaceText(yaml('meshes/t.stl') + '# more\n', { label: 'edit' });
    state().select('1/entity');
    expect(stlStatus()).toBe('missing');
    await state().addAssets([file('meshes/t.stl', stl)]);
    expect(stlStatus()).toBe('ok');
    expect(state().file?.yaml.text).toContain('# more');
    expect(state().history.undo).toHaveLength(1);
    expect(state().selection).toBe('1/entity');
    expect(state().edited.has('p/a.yaml')).toBe(true);
  });
});
