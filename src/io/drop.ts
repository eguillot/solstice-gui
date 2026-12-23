import type { InputFile } from '../app/store';

const fileOf = (entry: FileSystemFileEntry) =>
  new Promise<File>((resolve, reject) => entry.file(resolve, reject));

/** Every entry of a folder: `readEntries` gives them in batches, then an empty one. */
async function childrenOf(entry: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = entry.createReader();
  const out: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) return out;
    out.push(...batch);
  }
}

async function walk(entry: FileSystemEntry, folder: string, out: InputFile[]): Promise<void> {
  const path = folder ? `${folder}/${entry.name}` : entry.name;
  if (entry.isDirectory) {
    for (const child of await childrenOf(entry as FileSystemDirectoryEntry))
      await walk(child, path, out);
  } else out.push({ path, blob: await fileOf(entry as FileSystemFileEntry) });
}

/**
 * The files dropped, folders included, by the same paths as "Open folder…"
 * gives (`plant/meshes/t.stl`). Call it in the drop event itself: the browser
 * empties `data` when the event ends.
 */
export function droppedFiles(data: DataTransfer): Promise<InputFile[]> {
  const entries = Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry());
  const files = Array.from(data.files, (f) => ({ path: f.name, blob: f }));
  if (entries.length === 0 || entries.some((e) => e === null)) return Promise.resolve(files);
  return (async () => {
    const out: InputFile[] = [];
    for (const entry of entries) if (entry) await walk(entry, '', out);
    return out;
  })();
}
