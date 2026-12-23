import type { InputFile } from '../app/store';

/** Files opened together, and how to read them again from the disk when the browser allows it. */
export interface FileSource {
  files: InputFile[];
  read?: () => Promise<InputFile[]>;
}

/*
 * The part of the File System Access API that TypeScript does not declare:
 * Chrome and Edge only (ADR 0008).
 */
type PermissionMode = { mode: 'read' | 'readwrite' };
declare global {
  interface FileSystemHandle {
    requestPermission?(options: PermissionMode): Promise<PermissionState>;
  }
  interface DataTransferItem {
    getAsFileSystemHandle?(): Promise<FileSystemHandle | null>;
  }
  interface Window {
    showDirectoryPicker?(options: PermissionMode): Promise<FileSystemDirectoryHandle>;
  }
}

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** Stands for a file that cannot be read: reported if the scene uses it, else ignored. */
const unreadable = (error: unknown): Blob =>
  Object.assign(new Blob([]), { arrayBuffer: () => Promise.reject(error as Error) });

/** Every file under `handle`, by path, with the handle that writes it. */
async function readHandle(handle: FileSystemHandle, folder = ''): Promise<InputFile[]> {
  const path = join(folder, handle.name);
  if (handle.kind === 'file') {
    const file = handle as FileSystemFileHandle;
    return [{ path, blob: await file.getFile().catch(unreadable), handle: file }];
  }
  const inside: Promise<InputFile[]>[] = [];
  for await (const child of (handle as FileSystemDirectoryHandle).values())
    // A folder that cannot be listed counts as empty; the one opened is an error.
    inside.push(readHandle(child, path).catch(() => []));
  return (await Promise.all(inside)).flat();
}

async function fromHandles(handles: readonly FileSystemHandle[]): Promise<FileSource> {
  const read = async () => (await Promise.all(handles.map((h) => readHandle(h)))).flat();
  return { files: await read(), read };
}

/** Whether `pickFolder` works here: Chrome and Edge, on a page served over HTTPS or locally. */
export const canPickFolder = (): boolean => typeof window.showDirectoryPicker === 'function';

/**
 * Ask for a folder that can be written later; null when the user gives up.
 * In a page embedded from another site the browser refuses: `fallback` runs.
 */
export async function pickFolder(fallback: () => void): Promise<FileSource | null> {
  try {
    const folder = await window.showDirectoryPicker?.({ mode: 'read' });
    return folder ? await fromHandles([folder]) : null;
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'SecurityError') fallback();
    if (name === 'SecurityError' || name === 'AbortError') return null;
    throw e;
  }
}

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
  const path = join(folder, entry.name);
  if (entry.isDirectory) {
    for (const child of await childrenOf(entry as FileSystemDirectoryEntry))
      await walk(child, path, out);
  } else out.push({ path, blob: await fileOf(entry as FileSystemFileEntry).catch(unreadable) });
}

/**
 * The files dropped, folders included, by the same paths as "Open folder…"
 * gives (`plant/meshes/t.stl`). Call it in the drop event itself: the browser
 * empties `data` when the event ends.
 */
export function droppedFiles(data: DataTransfer): Promise<FileSource> {
  const items = Array.from(data.items).filter((item) => item.kind === 'file');
  const handles = items.map((item) => item.getAsFileSystemHandle?.().catch(() => null));
  const entries = items.map((item) => item.webkitGetAsEntry());
  const files = Array.from(data.files, (f) => ({ path: f.name, blob: f }));
  return (async () => {
    const got = (await Promise.all(handles)).filter((h) => h !== null && h !== undefined);
    if (got.length > 0 && got.length === items.length) return fromHandles(got);
    if (entries.length === 0 || entries.some((e) => e === null)) return { files };
    const out: InputFile[] = [];
    for (const entry of entries) if (entry) await walk(entry, '', out);
    return { files: out };
  })();
}

/** Ask, once per folder or file, for the right to write it. Needs a click or a key press. */
export async function allowWriting(handle: FileSystemFileHandle): Promise<void> {
  const state = await handle.requestPermission?.({ mode: 'readwrite' });
  if (state !== undefined && state !== 'granted')
    throw new Error(`the browser was not allowed to write ${handle.name}`);
}

/** Replace the file's contents: the browser writes a copy, put in its place at the end. */
export async function writeText(handle: FileSystemFileHandle, text: string): Promise<void> {
  const out = await handle.createWritable();
  try {
    await out.write(new TextEncoder().encode(text));
  } catch (e) {
    await out.abort().catch(() => undefined); // the file keeps its old contents
    throw e;
  }
  await out.close();
}
