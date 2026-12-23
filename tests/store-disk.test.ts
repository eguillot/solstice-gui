import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppStore, type AppStore, type InputFile } from '../src/app/store';

// ADR 0008: writing the open scene to its file, reading the folder again.

const SCENE = '\uFEFF# plant\r\n- sun: {dni: 1000}\r\n';
const EDITED = SCENE.replace('1000', '900');
const STL =
  '- sun: {dni: 1}\n- entity: {name: e, primary: 0, geometry: [{material: {virtual: ""}, stl: {path: t.stl}}]}\n';
const facet = 'facet\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendfacet\n';

/** The disk: contents by path. */
let disk: Map<string, Uint8Array<ArrayBuffer>>;
let permission: PermissionState;
let store: AppStore;
const state = () => store.getState();
const put = (path: string, text: string) => disk.set(path, new TextEncoder().encode(text));
const onDisk = (path: string) =>
  new TextDecoder('utf-8', { ignoreBOM: true }).decode(disk.get(path));

function handleOf(path: string): FileSystemFileHandle {
  const handle = {
    kind: 'file',
    name: path.slice(path.lastIndexOf('/') + 1),
    requestPermission: () => Promise.resolve(permission),
    getFile: () => {
      const bytes = disk.get(path);
      return bytes ? Promise.resolve(new Blob([bytes])) : Promise.reject(new Error('not found'));
    },
    createWritable: () => {
      let written: Uint8Array<ArrayBuffer> | undefined;
      return Promise.resolve({
        write: (data: Uint8Array<ArrayBuffer>) => {
          written = data;
          return Promise.resolve();
        },
        close: () => {
          if (written) disk.set(path, written);
          return Promise.resolve();
        },
      });
    },
  };
  return handle as unknown as FileSystemFileHandle;
}
const read = (): Promise<InputFile[]> =>
  Promise.resolve(
    [...disk].map(([path, bytes]) => ({ path, blob: new Blob([bytes]), handle: handleOf(path) })),
  );
const open = async () => state().openFiles(await read(), undefined, undefined, read);
const edit = (text: string) => state().replaceText(text, { label: 'edit' });
const text = () => state().file?.yaml.text;

beforeEach(async () => {
  disk = new Map();
  permission = 'granted';
  store = createAppStore();
  put('p/a.yaml', SCENE);
  await open();
});

describe('save', () => {
  it('writes the edited text, byte for byte elsewhere, and clears the edited mark', async () => {
    expect(state().writable.has('p/a.yaml')).toBe(true);
    edit(EDITED);
    expect(await state().save()).toBe('saved');
    expect(onDisk('p/a.yaml')).toBe(EDITED);
    expect(state().edited.size).toBe(0);
    state().undo(); // past the save: differs from the disk again
    expect(state().edited.has('p/a.yaml')).toBe(true);
    expect(await state().save()).toBe('saved');
    expect(onDisk('p/a.yaml')).toBe(SCENE);
  });

  it('does not overwrite a file changed on the disk, unless told to', async () => {
    edit(EDITED);
    put('p/a.yaml', '# theirs\n');
    expect(await state().save()).toBe('changed');
    expect(onDisk('p/a.yaml')).toBe('# theirs\n');
    expect(state().edited.has('p/a.yaml')).toBe(true);
    expect(await state().save(true)).toBe('saved');
    expect(onDisk('p/a.yaml')).toBe(EDITED);
  });

  it('writes nothing without the permission', async () => {
    edit(EDITED);
    permission = 'denied';
    await expect(state().save()).rejects.toThrow('not allowed to write a.yaml');
    expect(onDisk('p/a.yaml')).toBe(SCENE);
    expect(state().edited.has('p/a.yaml')).toBe(true);
  });

  it('refuses a file that is not UTF-8, which it would damage', async () => {
    const latin1 = Uint8Array.from('# caf\u00e9\n- sun: {dni: 1}\n', (c) => c.charCodeAt(0));
    disk.set('p/a.yaml', latin1);
    await open();
    edit((text() ?? '').replace('dni: 1', 'dni: 2'));
    await expect(state().save()).rejects.toThrow('not valid UTF-8');
    expect(disk.get('p/a.yaml')).toBe(latin1);
    // Changed by another program, still not UTF-8: refused too, even to overwrite (review #79).
    const theirs = Uint8Array.from([...latin1, 0x23, 0x0a]);
    disk.set('p/a.yaml', theirs);
    await expect(state().save()).rejects.toThrow('not valid UTF-8');
    await expect(state().save(true)).rejects.toThrow('not valid UTF-8');
    expect(disk.get('p/a.yaml')).toBe(theirs);
    // Converted by another program, then reloaded: it can be saved again.
    put('p/a.yaml', '# caf\u00e9\n- sun: {dni: 1}\n');
    expect(await state().reload(true)).toBe('done');
    edit((text() ?? '').replace('dni: 1', 'dni: 2'));
    expect(await state().save()).toBe('saved');
    expect(onDisk('p/a.yaml')).toBe('# caf\u00e9\n- sun: {dni: 2}\n');
  });

  it('keeps the edits typed while it writes marked as unsaved', async () => {
    edit(EDITED);
    const saving = state().save();
    edit(EDITED + '# more\n');
    await saving;
    expect(onDisk('p/a.yaml')).toBe(EDITED);
    expect(state().edited.has('p/a.yaml')).toBe(true);
  });

  it('cannot write files that were not opened from a folder', async () => {
    await state().openFiles([{ path: 'a.yaml', blob: new Blob([SCENE]) }]);
    expect(state().writable.size).toBe(0);
    expect(state().canReload).toBe(false);
    await expect(state().save()).rejects.toThrow('not opened from a folder');
  });
});

describe('reload', () => {
  it('takes the text of the disk as an edit that can be undone', async () => {
    put('p/a.yaml', '# theirs\n');
    expect(await state().reload()).toBe('done');
    expect(text()).toBe('# theirs\n');
    expect(state().edited.size).toBe(0);
    state().undo();
    expect(text()).toBe(SCENE);
    expect(state().edited.has('p/a.yaml')).toBe(true);
  });

  it('keeps unsaved edits when the file did not change', async () => {
    edit(EDITED);
    expect(await state().reload()).toBe('done');
    expect(text()).toBe(EDITED);
    expect(state().edited.has('p/a.yaml')).toBe(true);
  });

  it('leaves unsaved edits alone when the file changed too, unless told to', async () => {
    edit(EDITED);
    put('p/a.yaml', '# theirs\n');
    expect(await state().reload()).toBe('changed');
    expect(text()).toBe(EDITED);
    expect(await state().save()).toBe('changed'); // still protected
    expect(await state().reload(true)).toBe('done');
    expect(text()).toBe('# theirs\n');
    state().undo();
    expect(text()).toBe(EDITED);
  });

  it('finds a new STL, and reads a changed one again', async () => {
    put('p/a.yaml', STL);
    await open();
    const stl = () => state().file?.stl.get('t.stl');
    expect(stl()?.status).toBe('missing');
    put('p/t.stl', facet);
    await state().reload();
    expect(stl()).toMatchObject({ status: 'ok', mesh: { indices: { length: 3 } } });
    put('p/t.stl', facet + facet);
    await state().reload();
    expect(stl()).toMatchObject({ status: 'ok', mesh: { indices: { length: 6 } } });
  });

  it('reads the other scenes again, except those with unsaved edits', async () => {
    put('p/b.yaml', '# b\n');
    put('p/c.yaml', '# c\n');
    await open();
    await state().switchTo('p/b.yaml');
    edit('# my b\n');
    await state().switchTo('p/c.yaml');
    await state().switchTo('p/a.yaml');
    put('p/b.yaml', '# their b\n');
    put('p/c.yaml', '# their c\n');
    expect(await state().reload()).toBe('done');
    await state().switchTo('p/c.yaml');
    expect(text()).toBe('# their c\n');
    await state().switchTo('p/b.yaml');
    expect(text()).toBe('# my b\n');
    expect(await state().save()).toBe('changed');
  });

  it('keeps the scene when its file is gone, and stops offering to save it', async () => {
    disk.delete('p/a.yaml');
    expect(await state().reload()).toBe('done');
    expect(text()).toBe(SCENE);
    expect(state().writable.has('p/a.yaml')).toBe(false);
  });

  it('drops its result when other files were opened meanwhile', async () => {
    let answer: (files: InputFile[]) => void = () => undefined;
    const slow = vi.fn(() => new Promise<InputFile[]>((ok) => (answer = ok)));
    await state().openFiles(await read(), undefined, undefined, slow);
    const reloading = state().reload();
    await state().openFiles([{ path: 'x.yaml', blob: new Blob(['# x\n']) }]);
    put('p/a.yaml', '# theirs\n');
    answer(await read());
    await reloading;
    expect(state().file?.path).toBe('x.yaml');
    expect(state().candidates).toEqual(['x.yaml']);
  });

  // Review #79: the edits could no longer be reached.
  it('keeps another scene with unsaved edits when its file is gone', async () => {
    put('p/b.yaml', '# b\n');
    await open();
    await state().switchTo('p/b.yaml');
    edit('# my b\n');
    await state().switchTo('p/a.yaml');
    disk.delete('p/b.yaml');
    await state().reload();
    expect(state().candidates).toEqual(['p/a.yaml', 'p/b.yaml']);
    await state().switchTo('p/b.yaml');
    expect(text()).toBe('# my b\n');
    expect(state().writable.has('p/b.yaml')).toBe(false);
  });

  it('does not count as a load, unlike opening or switching', async () => {
    const before = state().loadCount;
    await state().reload();
    await state().addAssets([{ path: 't.stl', blob: new Blob([facet]) }]);
    edit(EDITED);
    expect(state().loadCount).toBe(before);
    await open();
    expect(state().loadCount).toBe(before + 1);
  });

  it('reads a refused file again on a reload, not on each edit', async () => {
    put('p/a.yaml', STL);
    put('p/t.stl', 'vertex x\n');
    await open();
    const refused = state().file?.stl.get('t.stl');
    expect(refused?.status).toBe('error');
    edit(STL + '# more\n');
    expect(state().file?.stl.get('t.stl')).toBe(refused);
    put('p/t.stl', facet);
    await state().reload();
    expect(state().file?.stl.get('t.stl')?.status).toBe('ok');
  });
});
