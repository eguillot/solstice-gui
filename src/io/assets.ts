/**
 * Files opened together with a scene (folder or multi-file selection), and
 * resolution of the relative paths found in it (`stl.path`, `normal_map.path`).
 *
 * spec: solstice-format.md#stl — Solstice passes the path verbatim to the
 * loader, so a relative path is resolved against the working directory of
 * the `solstice` process (OPEN_QUESTIONS Q5). A browser has no working
 * directory: the caller picks a *run folder* among the opened files, which
 * plays that role (default: the root of the selection, as if Solstice were
 * launched from the opened folder). There is no fallback (no file-name
 * guessing): a path Solstice would not find is reported as not found.
 */
export type AssetFiles = ReadonlyMap<string, Blob>;

export type Resolution =
  | { key: string }
  /**
   * `absolute`: an absolute path cannot be mapped to the opened files.
   * `missing`: no opened file at `runDir/ref`. `sameName` lists opened files
   * with the same file name, as a hint only (never used to resolve).
   */
  | { error: 'absolute' | 'missing'; sameName: string[] };

/** Normalise to forward slashes and resolve `.` / `..` segments. */
export function normalizePath(path: string): string {
  const absolute = path.startsWith('/');
  const out: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..' && out.length > 0 && out[out.length - 1] !== '..') out.pop();
    else out.push(part);
  }
  return (absolute ? '/' : '') + out.join('/');
}

export function dirname(path: string): string {
  const p = normalizePath(path);
  const i = p.lastIndexOf('/');
  return i < 0 ? '' : p.slice(0, i);
}

export function basename(path: string): string {
  const p = normalizePath(path);
  return p.slice(p.lastIndexOf('/') + 1);
}

export function isAbsolute(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path);
}

/** Every folder of the selection, `''` (the selection root) first. */
export function folders(keys: Iterable<string>): string[] {
  const set = new Set<string>(['']);
  for (const k of keys) {
    for (let d = dirname(k); d !== '' && !set.has(d); d = dirname(d)) set.add(d);
  }
  return [...set].sort();
}

/**
 * Default run folder: the deepest folder containing every opened file, i.e.
 * the folder the user opened (`webkitdirectory` keys start with its name),
 * or `''` for a flat multi-file selection.
 */
export function defaultRunDir(keys: Iterable<string>): string {
  let common: string[] | undefined;
  for (const k of keys) {
    const parts = dirname(k).split('/').filter(Boolean);
    if (!common) common = parts;
    else {
      let i = 0;
      while (i < common.length && i < parts.length && common[i] === parts[i]) i++;
      common = common.slice(0, i);
    }
  }
  return (common ?? []).join('/');
}

/** Resolve `ref` (as written in the YAML) as Solstice would if run from `runDir`. */
export function resolveAsset(files: AssetFiles, runDir: string, ref: string): Resolution {
  const name = basename(ref);
  const sameName = () => [...files.keys()].filter((k) => basename(k) === name).sort();
  if (isAbsolute(ref)) return { error: 'absolute', sameName: sameName() };
  const key = normalizePath(runDir ? `${runDir}/${ref}` : ref);
  return files.has(key) ? { key } : { error: 'missing', sameName: sameName() };
}
