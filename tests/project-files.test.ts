import { describe, expect, it } from 'vitest';
import { droppedFiles } from '../src/io/project';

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
