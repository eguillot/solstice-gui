import { afterEach, describe, expect, it, vi } from 'vitest';
import { droppedFiles, pickFolder } from '../src/io/project';

type Tree = { [name: string]: string | Tree };

/** A dropped entry; a folder gives its children in batches of two, as browsers do by 100. */
function entry(name: string, content: string | Tree): unknown {
  if (typeof content === 'string')
    return {
      name,
      isDirectory: false,
      file: (ok: (f: File) => void) => ok(new File([content], name)),
    };
  return {
    name,
    isDirectory: true,
    createReader: () => {
      const left = Object.entries(content).map(([n, c]) => entry(n, c));
      return { readEntries: (ok: (e: unknown[]) => void) => ok(left.splice(0, 2)) };
    },
  };
}
const drop = (tree: Tree) =>
  ({
    files: [],
    items: Object.entries(tree).map(([n, c]) => ({
      kind: 'file',
      webkitGetAsEntry: () => entry(n, c),
    })),
  }) as unknown as DataTransfer;

describe('droppedFiles', () => {
  it('walks the folders, whatever the number of files, by path', async () => {
    const { files } = await droppedFiles(
      drop({
        plant: { 'a.yaml': 'A', 'b.yaml': 'B', 'c.yaml': 'C', meshes: { 't.stl': 'T' } },
        'x.ppm': 'X',
      }),
    );
    expect(files.map((f) => f.path)).toEqual([
      'plant/a.yaml',
      'plant/b.yaml',
      'plant/c.yaml',
      'plant/meshes/t.stl',
      'x.ppm',
    ]);
    expect(await files[3]?.blob.text()).toBe('T');
  });

  it('takes the plain files where a browser gives no entries', async () => {
    const file = new File(['A'], 'a.yaml');
    const data = { files: [file], items: [{ kind: 'file', webkitGetAsEntry: () => null }] };
    expect(await droppedFiles(data as unknown as DataTransfer)).toEqual({
      files: [{ path: 'a.yaml', blob: file }],
    });
  });
});

describe('pickFolder', () => {
  const pick = (showDirectoryPicker: () => Promise<unknown>) =>
    vi.stubGlobal('window', { showDirectoryPicker });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const fails = (name: string) => () => Promise.reject(new DOMException('no', name));

  it('gives nothing when the user gives up', async () => {
    const fallback = vi.fn();
    pick(fails('AbortError'));
    expect(await pickFolder(fallback)).toBeNull();
    expect(fallback).not.toHaveBeenCalled();
  });

  // Review #79: a page embedded from another site.
  it('falls back where the browser refuses the dialog', async () => {
    const fallback = vi.fn();
    pick(fails('SecurityError'));
    expect(await pickFolder(fallback)).toBeNull();
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  // Review #79: one bad file made the whole opening fail.
  it('opens a folder with a file and a folder that cannot be read', async () => {
    const dir = (name: string, children: unknown[], error?: Error) => ({
      kind: 'directory',
      name,
      async *values() {
        await Promise.resolve();
        if (error) throw error;
        yield* children;
      },
    });
    const good = {
      kind: 'file',
      name: 'a.yaml',
      getFile: () => Promise.resolve(new File(['A'], 'a.yaml')),
    };
    const bad = { kind: 'file', name: 'b.stl', getFile: () => Promise.reject(new Error('locked')) };
    pick(() => Promise.resolve(dir('p', [good, bad, dir('private', [], new Error('denied'))])));
    const source = await pickFolder(vi.fn());
    expect(source?.files.map((f) => f.path)).toEqual(['p/a.yaml', 'p/b.stl']);
    await expect(source?.files[1]?.blob.arrayBuffer()).rejects.toThrow('locked');

    pick(() => Promise.resolve(dir('p', [], new Error('gone'))));
    await expect(pickFolder(vi.fn())).rejects.toThrow('gone');
  });
});
