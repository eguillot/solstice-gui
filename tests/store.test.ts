import { beforeEach, describe, expect, it } from 'vitest';
import { useAppStore, type InputFile } from '../src/app/store';

// spec: solstice-format.md#stl, OPEN_QUESTIONS Q5 — run folder standing for Solstice's CWD.

const yaml = (stl: string) =>
  `- sun: {dni: 1}\n- entity: {name: e, primary: 0, geometry: [{material: {virtual: {}}, stl: {path: ${stl}}}]}\n`;
const stl =
  'solid s\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid s\n';
const file = (path: string, text: string): InputFile => ({ path, blob: new Blob([text]) });

/** A project run from its root: both scenes reference `meshes/t.stl`. */
const PROJECT = [
  file('p/a.yaml', yaml('meshes/t.stl')),
  file('p/b.yaml', yaml('meshes/t.stl')),
  file('p/meshes/t.stl', stl),
];

const state = () => useAppStore.getState();
const stlStatus = () => state().file?.stl.get('meshes/t.stl')?.status;

describe('run folder', () => {
  beforeEach(async () => {
    await state().openFiles([file('x.yaml', '[]')]);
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
      [...PROJECT, file('p/sub/c.yaml', yaml('meshes/t.stl'))],
      'p/sub/c.yaml',
    );
    expect(stlStatus()).toBe('missing'); // p/sub/meshes/t.stl does not exist
    await state().setRunDir('p');
    expect(state().runDirPinned).toBe(true);
    expect(stlStatus()).not.toBe('missing');
    await state().switchTo('p/a.yaml');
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
