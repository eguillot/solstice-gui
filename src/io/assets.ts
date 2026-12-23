/**
 * Files opened together with a scene (folder or multi-file selection), and
 * resolution of the relative paths found in it (`stl.path`, `normal_map.path`).
 *
 * spec: solstice-format.md#stl — Solstice passes the path verbatim to the
 * loader, so a relative path is resolved against the working directory of
 * the `solstice` process (OPEN_QUESTIONS Q5). A browser has no working
 * directory: the caller picks a *run folder* among the opened files, which
 * plays that role (default: the YAML file's folder). There is no fallback (no file-name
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
 * Default run folder: the YAML file's folder, i.e. as if `solstice` were run
 * from there (OPEN_QUESTIONS Q5, decided by the maintainer).
 */
export function defaultRunDir(yamlPath: string): string {
  return dirname(yamlPath);
}

/** Resolve `ref` (as written in the YAML) as Solstice would if run from `runDir`. */
export function resolveAsset(files: AssetFiles, runDir: string, ref: string): Resolution {
  const name = basename(ref);
  const sameName = () => [...files.keys()].filter((k) => basename(k) === name).sort();
  if (isAbsolute(ref)) return { error: 'absolute', sameName: sameName() };
  const key = normalizePath(runDir ? `${runDir}/${ref}` : ref);
  return files.has(key) ? { key } : { error: 'missing', sameName: sameName() };
}

/** `key` as a path written in a scene run from `runDir` (`../` goes up), as `resolveAsset` reads it. */
export function relativePath(runDir: string, key: string): string {
  const from = runDir ? normalizePath(runDir).split('/') : [];
  const to = normalizePath(key).split('/');
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/** Paths, as written in a scene run from `runDir`, of the files with this extension. */
export function filePaths(files: AssetFiles, runDir: string, extension: string): string[] {
  return [...files.keys()]
    .filter((k) => k.toLowerCase().endsWith(`.${extension}`))
    .map((k) => relativePath(runDir, k))
    .sort();
}
